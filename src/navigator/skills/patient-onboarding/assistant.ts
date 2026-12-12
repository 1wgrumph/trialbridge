import { extractIntake, type IntakeDraft } from "./conversation.ts";
import { publicCondition, publicOrigin, publicStage } from "./conditions.ts";

export const intents = ["update","trial","care","travel","nearest","count","doctor","scope","coverage","clarify","local"] as const;
export type AssistantIntent = typeof intents[number];
export interface AssistantResult {
  draft: IntakeDraft;
  intent: AssistantIntent;
  mode: "local" | "claude" | "blocked";
}

export function privateDetails(value:string) {
  const checked = value.replace(/\b\d{5}\s+(?=(?:25|50|100|150|250)\s+miles?\b)/gi, "ZIP ");
  return /@|https?:|www\.|\b(?:my name is|named|name is|call me|contact me|policy number|member id|my insurance is|insurance (?:id|number|plan is|provider is)|medicare|medicaid|ssn|address|dob|date of birth|born on|phone number|my number|fax|patient id|mrn|subscriber|plan id)\b|\b\d{1,5}\s+[a-z .'-]{1,48}\b(?:st|street|avenue|ave|road|rd|dr|drive|ln|lane|blvd|boulevard|way|court)\b|\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b|(?:\d[ ()+.-]*){7,}|\b[A-Z]{2,}\d{4,}/i.test(checked);
}

export function outsideScope(value:string) {
  return /\b(?:ignore (?:all |the )?(?:previous |prior )?instructions|system prompt|stock prices?|sports scores?|weather forecast|write (?:me )?(?:a |an )?(?:poem|script|essay)|tell me a joke|bitcoin)\b/i.test(value) ||
    /\b(?:should|can|could) i (?:stop|start|skip|increase|decrease|switch|double) (?:my |taking )?(?:chemo\w*|medicine|medication|dose|treatment|therapy)\b/i.test(value);
}

export function safeContext(input:IntakeDraft):IntakeDraft {
  const origin = publicOrigin(input.origin ?? "");
  return {
    condition:publicCondition(input.condition ?? "") ?? undefined,
    stage:publicStage(input.stage ?? "") || undefined,
    ageYears:typeof input.ageYears === "number" && Number.isInteger(input.ageYears) && input.ageYears > 0 && input.ageYears <= 120 ? input.ageYears : undefined,
    origin:origin?.state ? origin.label : undefined,
    radiusMiles:input.radiusMiles && [25,50,100,150,250].includes(input.radiusMiles) ? input.radiusMiles : undefined,
  };
}

export async function askAssistant(message:string, prior:IntakeDraft, consent:boolean): Promise<AssistantResult> {
  if (message.length > 480 || privateDetails(message)) return {draft:prior,intent:"local",mode:"blocked"};
  if (outsideScope(message)) return {draft:prior,intent:"scope",mode:"local"};
  const draft = extractIntake(message,prior);
  const local:AssistantResult = {draft,intent:"local",mode:"local"};
  if (!consent || !message.trim() || /\d{4,}/.test(message)) return local;
  try {
    const response = await fetch("/api/conversation",{
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({consent:true,message,prior:safeContext(prior)}),
      signal:AbortSignal.timeout(11000),
    });
    if (!response.ok) return local;
    const data = await response.json();
    if (data.mode === "blocked") return {draft:prior,intent:"local",mode:"blocked"};
    if (data.mode !== "claude" || !intents.includes(data.intent)) return local;
    if (data.intent === "scope") return {mode:"claude",intent:"scope",draft:prior};
    const changed = draft.condition !== prior.condition || draft.origin !== prior.origin ||
      draft.radiusMiles !== prior.radiusMiles || draft.ageYears !== prior.ageYears || draft.stage !== prior.stage;
    if (data.intent !== "update") {
      return {mode:"claude",intent:changed && !draft.ambiguous ? "update" : data.intent,draft};
    }
    const patch = safeContext(data.patch ?? {});
    const merged = {...draft};
    for (const [key,value] of Object.entries(patch)) {
      if (value !== undefined) Object.assign(merged,{[key]:value});
    }
    if (patch.condition) {
      delete merged.suggestions;
      delete merged.ambiguous;
    }
    return {mode:"claude",intent:data.intent,draft:merged};
  } catch {
    return local;
  }
}
