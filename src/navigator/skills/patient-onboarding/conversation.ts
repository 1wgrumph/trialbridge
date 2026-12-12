import { conditionSuggestions, isSupportedZip, oncologyConditions, originOptions, publicCondition } from "./conditions.ts";

export interface IntakeDraft {
  condition?: string;
  origin?: string;
  ageYears?: number;
  stage?: string;
  radiusMiles?: number;
  suggestions?: string[];
  ambiguous?: boolean;
}

function words(value:string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}

function spokenNumbers(text:string) {
  const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
  const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
  const parts = text.split(" ");
  const result:string[] = [];
  for (let i=0;i<parts.length;i++) {
    const base = tens.indexOf(parts[i]);
    const unit = units.indexOf(parts[i]);
    if (base >= 0) {
      const after = units.indexOf(parts[i+1]);
      const pair = after > 0 && after < 10;
      result.push(String((base+2)*10 + (pair ? after : 0)));
      if (pair) i++;
    } else result.push(unit >= 0 ? String(unit) : parts[i]);
  }
  return result.join(" ");
}

function cancers(text:string) {
  const hits = oncologyConditions.filter(name => text.includes(" " + words(name) + " "));
  return hits.filter(name => !hits.some(other => other !== name && words(other).endsWith(" " + words(name))));
}

// Keep only public choices. The original message stays in the browser.
export function extractIntake(text:string, prior:IntakeDraft = {}):IntakeDraft {
  const draft = {...prior};
  const raw = text.trim().slice(0,600);
  const normalized = spokenNumbers(words(raw));
  const phrase = " " + normalized + " ";
  const zip = raw.match(/\b\d{5}\b/g)?.filter(isSupportedZip) ?? [];
  const cities = originOptions.filter(label => phrase.includes(" " + words(label.split(",")[0]) + " "));
  if (zip.length === 1) draft.origin = zip[0];
  else if (!zip.length && cities.length === 1) draft.origin = cities[0];
  else if (zip.length > 1 || cities.length > 1 || /\b\d{5}\b/.test(raw)) delete draft.origin;

  const age = /^(\d{1,3})$/.exec(normalized) ??
    /\b(\d{1,3}) (?:years? old|yrs? old|yo)\b/.exec(normalized) ??
    /\b(?:age|aged|i am|i m|im|he is|she is|he s|she s|mom is|dad is|mother is|father is|wife is|husband is) (\d{1,3})\b(?! (?:miles?|mi|km|months?|weeks?))/.exec(normalized);
  if (age && Number(age[1]) >= 1 && Number(age[1]) <= 120) draft.ageYears = Number(age[1]);

  const stage = /\bstage (0|1|2|3|4|i|ii|iii|iv|one|two|three|four|zero)\b/.exec(normalized);
  if (stage) {
    const labels:Record<string,string> = {zero:"0",one:"I",two:"II",three:"III",four:"IV",1:"I",2:"II",3:"III",4:"IV"};
    draft.stage = "Stage " + (labels[stage[1]] ?? stage[1].toUpperCase());
  }
  if (/\b(?:not|no|unknown) stage\b|\bstage (unknown|unclear)\b/.test(normalized)) delete draft.stage;
  const radius = /\b(25|50|100|150|250) (?:miles?|mi)\b/.exec(normalized);
  if (radius) draft.radiusMiles = Number(radius[1]);
  if (/\b(nationwide|anywhere|no limit)\b/.test(normalized)) delete draft.radiusMiles;

  const exact = publicCondition(raw);
  const names = exact ? [exact] : cancers(phrase);
  const uncertain = /\b(non squamous|nonsquamous|not(?! sure| stage| certain)|ruled out|no longer|don t have)\b/.test(normalized);
  if (names.length === 1 && !uncertain) {
    draft.condition = names[0];
    delete draft.suggestions;
    delete draft.ambiguous;
  } else if (names.length || (uncertain && !draft.condition)) {
    delete draft.condition;
    draft.ambiguous = true;
    draft.suggestions = names;
  } else if (!draft.condition) {
    const clue = /\b([a-z]{3,}) cancer\b/.exec(normalized)?.[1] ??
      /\b(tnbc|nsclc|aml|breast|lung|colon|prostate|ovarian|pancreatic|skin|kidney|liver)\b/.exec(normalized)?.[1];
    const suggestions = clue ? conditionSuggestions(clue) :
      normalized.split(" ").filter(word => word.length >= 5 && word !== "cancer")
        .flatMap(word => conditionSuggestions(word).filter(name => !name.includes("Cancer")));
    draft.suggestions = [...new Set(suggestions)].slice(0,5);
    draft.ambiguous = true;
  }
  return draft;
}
