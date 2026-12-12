import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { criterionExplanationEntry } from "../../skills/criterion-explanation/manifest.ts";
import { criterionResponseSchema } from "../../skills/criterion-explanation/schema.ts";
import type { SyntheticProfile } from "../contracts/case.ts";
import { idSchema, knownDateSchema, type Evidence } from "../contracts/common.ts";
import {
  assessmentRequestSchema,
  type AssessmentRequest,
  type AssessmentResult,
  type Finding,
} from "../contracts/reasoning.ts";
import type { Site, Study } from "../contracts/research.ts";
import { indexEvidence, safeText } from "./evidence.ts";
import { structuredMessage, type ClaudeContext } from "./messages.ts";

interface Criterion {
  id: string;
  text: string;
  evidenceId: string;
}

export interface AssessmentContext extends ClaudeContext {
  profile: SyntheticProfile;
  profileVersion?: number;
  study: Study;
  site: Site;
  criteria: readonly Criterion[];
  evidence: readonly Evidence[];
  runId: string;
}

const skillPath = join(process.cwd(), "skills", criterionExplanationEntry.id, "SKILL.md");
const sourceQuestion = "Which criteria and supporting records should the study team review?";
const imagingQuestion = "When was the most recent imaging scan performed?";
const biomarkerKeys = ["HER2", "ER", "PR"] as const;
type Biomarker = (typeof biomarkerKeys)[number];

function permittedFacts(profile: SyntheticProfile) {
  const biomarkers = Object.fromEntries(biomarkerKeys.map((key) => {
    const status = profile.biomarkers[key];
    return [key, status === "positive" || status === "negative" ? status : null];
  }));
  return { biomarkers, imagingDate: knownDateSchema.parse(profile.imagingDate) };
}

type Facts = ReturnType<typeof permittedFacts>;

const normalize = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase().replace(/[.;:]$/, "");
const heading = /^\s*(inclusion|exclusion)(?: criteria)?\s*:\s*/i;
const bullet = /^\s*(?:[-*•]\s+|\d+[.)]\s+)/;

function criterionLine(criterion: Criterion, source: Evidence) {
  const target = normalize(criterion.text);
  if (!target || target.length > 600) return;
  let section: "inclusion" | "exclusion" | undefined;
  let match: { excerpt: string; inclusion: boolean } | undefined;
  const lines = source.excerpt.split(/\r?\n/).filter((line) => line.trim());
  for (const [index, excerpt] of lines.entries()) {
    const header = heading.exec(excerpt);
    if (header) section = header[1].toLowerCase() === "inclusion" ? "inclusion" : "exclusion";
    const line = (header ? excerpt.slice(header[0].length) : excerpt).replace(bullet, "");
    if (normalize(line) !== target || excerpt.length > 650) continue;
    // A repeated line has no unique location within this source item.
    if (match) return;
    const next = lines[index + 1];
    const wholeCriterion = !next || heading.test(next) || bullet.test(next);
    const inclusion = section === "inclusion" ||
      (section === undefined && /^(?:inc|inclusion)-/i.test(criterion.id));
    match = { excerpt, inclusion: inclusion && wholeCriterion };
  }
  return match;
}

function biomarkerComparison(text: string, facts: Facts):
  { key: Biomarker; expected: "positive" | "negative"; state: "supports" | "possible_conflict" } | undefined {
  const expression = /^(her2|er|pr)[ -](positive|negative)(?: breast cancer(?: \(([^()]+)\))?)?$/i.exec(normalize(text));
  if (!expression) return;
  const parseRequirement = (clause: string) => /^(HER2|ER|PR)[ -](positive|negative)$/i.exec(clause.trim());
  const requirements = expression[3]?.split(",").map(parseRequirement) ?? [];
  if (requirements.includes(null)) return;
  const key = expression[1].toUpperCase() as Biomarker;
  const expected = expression[2].toLowerCase() === "positive" ? "positive" : "negative";
  const expectedByKey = new Map<string, string>([[key, expected]]);
  for (const requirement of requirements) {
    if (!requirement) return;
    const biomarker = requirement[1].toUpperCase();
    const status = requirement[2].toLowerCase();
    if (expectedByKey.has(biomarker) && expectedByKey.get(biomarker) !== status) return;
    expectedByKey.set(biomarker, status);
  }
  const observed = facts.biomarkers[key];
  if (!observed) return;
  if (observed !== expected) return { key, expected, state: "possible_conflict" };
  for (const [biomarker, status] of expectedByKey) {
    if (facts.biomarkers[biomarker] !== status) return;
  }
  return { key, expected, state: "supports" };
}

function sourceFinding(criterion: Criterion, criterionRef: string, inclusion: boolean, facts: Facts): Finding {
  const base = {
    criterionId: criterion.id,
    criterionRef,
    evidenceIds: [criterion.evidenceId],
  };
  if (/\b(?:imaging|scans?|radiograph\w*)\b/i.test(criterion.text) && facts.imagingDate.status === "unknown") {
    return { ...base, factRef: "imagingDate", state: "unknown",
      explanation: "The synthetic profile has no imaging date.", question: imagingQuestion };
  }
  const comparison = inclusion ? biomarkerComparison(criterion.text, facts) : undefined;
  if (comparison) {
    const { key, expected, state } = comparison;
    return { ...base, factRef: `biomarkers.${key}`, state,
      explanation: `The synthetic profile lists ${key} as ${facts.biomarkers[key]} and the criterion names ${key}-${expected} disease.`,
      question: state === "possible_conflict" ? `How does the study team interpret the ${key} result for this criterion?` : null };
  }
  return { ...base, factRef: null, state: "needs_review",
    explanation: "This criterion needs review with the study team.",
    question: "What records does the study team need to review this criterion?" };
}

function instructions() {
  try {
    const bytes = readFileSync(skillPath);
    if (createHash("sha256").update(bytes).digest("hex") === criterionExplanationEntry.sha256) {
      return bytes.toString("utf8");
    }
  } catch {
    // A missing package cannot authorize a provider call.
  }
}

function criterionRef(nctId: string, id: string) {
  const fragment = id.replace(/^inc-/, "inclusion-").replace(/^exc-/, "exclusion-");
  return `${nctId}#${fragment}`;
}

export async function assess(input: AssessmentRequest, context: AssessmentContext): Promise<AssessmentResult> {
  const request = assessmentRequestSchema.parse(input);
  const { study, site, profile } = context;
  if (request.siteId !== site.id || study.nctId !== site.nctId || !/^NCT\d{8}$/.test(study.nctId) ||
      profile.synthetic !== true) {
    throw Object.assign(new Error("Unknown assessment scope"), { status: 422 });
  }
  if (context.profileVersion !== undefined && request.profileVersion !== context.profileVersion) {
    throw Object.assign(new Error("Stale profile version"), { status: 409 });
  }

  const facts = permittedFacts(profile);
  const evidenceById = indexEvidence(context.evidence, "criteria");
  const criteriaIds = new Set<string>();
  const byCriterion = new Map<string, { finding: Finding; excerpt: string; source: Evidence }>();
  const studyEvidenceIds = new Set(study.evidenceIds);
  for (const criterion of context.criteria.slice(0, 12)) {
    if (criteriaIds.has(criterion.id)) {
      byCriterion.delete(criterion.id);
      continue;
    }
    criteriaIds.add(criterion.id);
    const source = evidenceById.get(criterion.evidenceId);
    if (!source || !studyEvidenceIds.has(source.id) || !idSchema.safeParse(criterion.id).success ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(criterion.id)) continue;
    const reference = criterionRef(study.nctId, criterion.id);
    const matched = criterionLine(criterion, source);
    if (matched) byCriterion.set(criterion.id, {
      finding: sourceFinding(criterion, reference, matched.inclusion, facts), excerpt: matched.excerpt, source,
    });
  }

  const entries = [...byCriterion.values()];
  const evidence = [...new Map(entries.map(({ source }) => [source.id, source])).values()];
  const skill = entries.length ? instructions() : undefined;
  const response = skill ? await structuredMessage(
    context,
    skill,
    { facts, criteria: entries.map(({ finding, excerpt }) => ({ ...finding, excerpt })) },
    criterionResponseSchema,
    ({ findings, questions }) => {
      const distinct = new Set(findings.map(({ criterionId }) => criterionId));
      return distinct.size === entries.length && findings.length === entries.length && questions.every(safeText) &&
        findings.every((finding) => {
          const expected = byCriterion.get(finding.criterionId)?.finding;
          return expected && finding.criterionRef === expected.criterionRef &&
            finding.factRef === expected.factRef && finding.state === expected.state &&
            finding.evidenceIds.length === 1 && finding.evidenceIds[0] === expected.evidenceIds[0] &&
            safeText(finding.explanation) && (finding.question === null || safeText(finding.question)) &&
            ((finding.state === "supports") === (finding.question === null));
        });
    },
  ) : undefined;

  // Use only locally established wording and comparisons. A failed model
  // response cannot authorize even a locally supported positive statement.
  const findings = entries.map(({ finding }): Finding =>
    !response && finding.state === "supports" ? {
      ...finding, state: "needs_review",
      explanation: "The criterion comparison could not be verified.",
      question: "Can the study team confirm this comparison?",
    } : finding);
  const questions = new Set(findings.flatMap(({ question }) => question ? [question] : []));
  if (!entries.length || byCriterion.size !== context.criteria.length) questions.add(sourceQuestion);
  const mode = response ? evidence.every(({ mode }) => mode === "live") ? "live" :
    evidence.every(({ mode }) => mode === "simulated") ? "simulated" : "snapshot" : "unavailable";
  return { findings, questions: [...questions], evidence, mode };
}
