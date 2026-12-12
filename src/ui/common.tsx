import type { SiteCandidate, TravelQuote } from "./types.ts";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents?: number | null) => (cents == null ? "Unknown" : dollars.format(cents / 100));
export const estimate = (cents: number, partial?: boolean) =>
  partial && !cents ? "Price unknown" : (partial ? "At least " : "") + money(cents);
export const amount = (quote?: TravelQuote) =>
  quote ? estimate(quote.upfrontCents, quote.partial) : "Unknown";
export const place = (site: SiteCandidate) => [site.city, site.state].filter(Boolean).join(", ");
export const readable = (value?: string | null) =>
  value
    ? value
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/^./, (c) => c.toUpperCase())
    : "Unknown";
export const duration = (minutes?: number | null) =>
  minutes == null
    ? "Unknown"
    : [
        Math.floor(minutes / 60) ? Math.floor(minutes / 60) + "h" : "",
        minutes % 60 || minutes === 0 ? (minutes % 60) + "m" : "",
      ]
        .filter(Boolean)
        .join(" ");
export function Citation({ url, label, at }: { url?: string; label: string; at?: string }) {
  return (
    <small>
      {url && /^https:\/\//i.test(url) ? (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {label} ↗
        </a>
      ) : (
        label
      )}
      {at && (
        <>
          {" "}
          · Retrieved <time dateTime={at}>{at.replace("T", " ").replace(/(?:\.\d+)?Z$/, " UTC")}</time>
        </>
      )}
    </small>
  );
}
