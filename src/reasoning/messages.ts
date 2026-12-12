import { z } from "zod";

export const sonnetModel = "claude-sonnet-5-5";

export interface ClaudeContext {
  fetch: typeof fetch;
  apiKey?: string;
  budget: { claudeCalls: number };
  message?: {
    effort: "high" | "medium";
    repairBudget: { claudeCalls: number };
    prepare(input: object): boolean;
    isCurrent(): boolean;
    accepted(value: unknown): void;
  };
}

const message = z.object({
  role: z.literal("assistant"),
  stop_reason: z.literal("end_turn"),
  content: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string().max(24_000) }),
    z.object({ type: z.literal("thinking"), thinking: z.string(), signature: z.string() }),
    z.object({ type: z.literal("redacted_thinking"), data: z.string() }),
  ])),
});

function format(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      // The API accepts the shape. Zod enforces these bounds after receipt.
      delete jsonSchema.minLength;
      delete jsonSchema.maxLength;
      delete jsonSchema.maxItems;
      delete jsonSchema.minimum;
      delete jsonSchema.maximum;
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
  const options = context.message;
  if (!context.apiKey && !options) return;
  const userContent = JSON.stringify(input);
  if (context.apiKey && userContent.includes(context.apiKey)) return;
  if (options?.prepare(input) === false || !context.apiKey) return;
  const outputFormat = { type: "json_schema", schema: format(schema) };

  for (let attempt = 0; attempt < 2; attempt++) {
    const budget = attempt === 0 ? context.budget : options?.repairBudget ?? context.budget;
    if (budget.claudeCalls <= 0 || options?.isCurrent() === false) return;
    budget.claudeCalls--;
    let canRepair = false;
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
          model: sonnetModel,
          max_tokens: 2400,
          system: attempt === 0 ? instructions :
            instructions + "\nThe prior response failed validation. Rebuild the answer from the supplied inputs and verify each reference.",
          messages: [{ role: "user", content: userContent }],
          output_config: { format: outputFormat, ...(options && { effort: options.effort }) },
        }),
      });
      if (!response.ok) return;
      const envelope = message.safeParse(await response.json());
      if (!envelope.success) return;
      const texts = envelope.data.content.filter((block) => block.type === "text");
      if (texts.length !== 1 || options?.isCurrent() === false) return;
      canRepair = true;
      const parsed = schema.safeParse(JSON.parse(texts[0].text));
      if (parsed.success && accept(parsed.data)) {
        options?.accepted(parsed.data);
        return parsed.data;
      }
    } catch (error) {
      // Only malformed JSON is repairable. Transport failures can have spent a call.
      if (!canRepair || !(error instanceof SyntaxError)) return;
    }
  }
}
