export function plainSource(value: string) {
  return value
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(?:^|\s)#{1,6}\s*/g, " ")
    .replace(/[*`]{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function sourcePreview(value: string, limit = 190) {
  const text = plainSource(value);
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit);
  const sentence = prefix.lastIndexOf(". ");
  return sentence > 60
    ? prefix.slice(0, sentence + 1)
    : prefix.slice(0, Math.max(60, prefix.lastIndexOf(" "))) + "…";
}
export function SourceText({ text, limit = 190 }: { text: string; limit?: number }) {
  const clean = plainSource(text);
  const preview = sourcePreview(text, limit);
  if (!preview) return null;
  return (
    <>
      <p>{preview}</p>
      {preview !== clean && (
        <details className="tb-source">
          <summary>Read the full excerpt</summary>
          <blockquote>{clean}</blockquote>
        </details>
      )}
    </>
  );
}
