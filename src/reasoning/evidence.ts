import { evidenceSchema, type Evidence } from "../contracts/common.ts";

const LIMIT = 1_200;

export function indexEvidence(entries: readonly Evidence[], source: "criteria" | "support") {
  const byId = new Map<string, Evidence>();
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) {
      byId.delete(entry.id);
      continue;
    }
    seen.add(entry.id);
    if (source === "support" ? entry.sourceType !== "support" :
        entry.sourceType !== "registry" && entry.sourceType !== "fixture") continue;
    const excerpt = entry.excerpt.trim();
    if (!excerpt || (source === "support" && excerpt.length > LIMIT) || !evidenceSchema.safeParse(entry).success) continue;
    if (entry.url) {
      const url = new URL(entry.url);
      if (url.protocol !== "https:" || url.username || url.password ||
          [...url.searchParams.keys()].some((key) => /key|token|secret|auth/i.test(key))) continue;
    } else if (entry.mode === "live") continue;
    byId.set(entry.id, { ...entry, excerpt });
  }
  return byId;
}

export function safeText(text: string) {
  return text.trim().length > 0 && text.length <= 400 &&
    !/\b(?:eligib\w*|ineligib\w*|qualif\w*|probabilit\w*|likel\w*|recommend\w*|chance|risk\w*|should|must)\b|\d+\s*%|https?:\/\/|[<>]/i.test(text);
}
