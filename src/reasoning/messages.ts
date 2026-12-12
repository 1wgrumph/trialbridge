import { z } from "zod";

export interface ClaudeContext {
  fetch: typeof fetch;
  apiKey?: string;
  budget: { claudeCalls: number };
}

const message = z.object({
  role: z.literal("assistant"),
  stop_reason: z.literal("end_turn"),
  content: z.tuple([z.object({ type: z.literal("text"), text: z.string().max(24_000) })]),
});

function format(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      // The API accepts the shape. Zod enforces these bounds after receipt.
      delete jsonSchema.minLength;
      delete jsonSchema.maxLength;
      delete jsonSchema.maxItems;
    },
  });
}

export async function structuredMessage<T>(
  context: ClaudeContext,
  instructions: string,
  input: object,
  schema: z.ZodType<T>,
  accept: (value: T) => boolean,
): Promise<T | undefined> {
  if (!context.apiKey) return;
  const outputFormat = { type: "json_schema", schema: format(schema) };
  const userContent = JSON.stringify(input);
  if (userContent.includes(context.apiKey)) return;

  for (let attempt = 0; attempt < 2 && context.budget.claudeCalls > 0; attempt++) {
    context.budget.claudeCalls--;
    try {
      const response = await context.fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "x-api-key": context.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-5-5",
          max_tokens: 2400,
          system: attempt === 0 ? instructions :
            instructions + "\nThe prior response failed validation. Rebuild the answer from the supplied inputs and verify each reference.",
          messages: [{ role: "user", content: userContent }],
          output_config: { format: outputFormat },
        }),
      });
      if (!response.ok) return;
      const envelope = message.safeParse(await response.json());
      if (!envelope.success) continue;
      const parsed = schema.safeParse(JSON.parse(envelope.data.content[0].text));
      if (parsed.success && accept(parsed.data)) return parsed.data;
    } catch (error) {
      // Only malformed JSON is repairable. Transport failures can have spent a call.
      if (!(error instanceof SyntaxError)) return;
    }
  }
}
