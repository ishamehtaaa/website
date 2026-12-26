// POST to one of the wiki's streaming routes, and each event as it arrives.
// Throws with the server's reason when it doesn't start. Stops quietly once
// `signal` fires.
export async function* events<T>(url: string, body: unknown, signal: AbortSignal): AsyncGenerator<T> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) {
      const answer = await res.json().catch(() => null);
      throw new Error(answer?.error || "it didn’t start");
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += value;
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const event = JSON.parse(buffer.slice(0, nl)) as T;
        buffer = buffer.slice(nl + 1);
        if (signal.aborted) return;
        yield event;
      }
    }
  } catch (err) {
    if (signal.aborted) return;
    // fetch's own words for a lost connection differ by browser
    throw err instanceof TypeError ? new Error("the connection dropped") : err;
  }
}
