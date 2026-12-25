// fetch for the site's JSON API. Resolves to the parsed body; rejects with the
// server's { error } message (or a generic one) so callers can show it.
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      keepalive: opts.keepalive, // finishes even if the page is closing
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers: opts.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, "couldn't reach the server");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || "something went wrong");
  return data as T;
}

export const errorMessage = (err: unknown, fallback: string) =>
  err instanceof ApiError && err.status !== 500 ? err.message : fallback;
