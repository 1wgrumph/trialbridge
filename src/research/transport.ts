// Read only until the matching message arrives or the response exceeds its byte limit.
export async function readResponse<T>(
  response: Response, maxBytes: number, parse: (text: string, done: boolean) => T | undefined,
): Promise<T> {
  if (!response.body) throw new Error("Empty provider response");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > maxBytes) throw new Error("Provider response exceeds byte limit");
      buffer += decoder.decode(value, { stream: !done });
      const result = parse(buffer, done);
      if (result !== undefined) return result;
      if (done) throw new Error("Missing provider response");
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export const unavailable = (retryable: boolean) => ({
  status: "unavailable", mode: "unavailable", retryable,
} as const);
