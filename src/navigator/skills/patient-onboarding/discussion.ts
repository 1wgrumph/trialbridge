import { publicCondition, publicStage } from "./conditions.ts";

// Quote only terms present in the public title. A title is never an eligibility ruling.
export function discussionQuestion(profile: {stage:string; condition:string}, title = ""):string {
  const stage = publicStage(profile.stage);
  const condition = publicCondition(profile.condition);
  const description = [stage, condition?.toLowerCase()].filter(Boolean).join(" ");
  const terms = [...new Set((title.match(/\b(?:previously treated|treatment[- ]na[iï]ve|unresectable|metastatic|recurrent|locally advanced|relapsed|refractory|stage (?:[0-4]|[iv]{1,3})[abc]?)\b/gi) ?? [])
    .map(term => term.toLowerCase()))].slice(0,3);
  const context = terms.length ? "The study title mentions " + terms.map(term => '"' + term + '"').join(", ") + ". " : "";
  const question = stage && condition
    ? "Given my " + description + " and treatment history, is it worth asking the study team about screening?"
    : "Which stages and prior treatments does the study allow, and how does that compare with my records?";
  return context + question;
}
