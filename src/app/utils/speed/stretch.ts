// Changes audio's speed without changing its pitch (WSOLA: waveform-similarity
// overlap-add), fed a chunk at a time so a long video never sits in memory.
//
// Each output frame is a Hann-windowed slice of the input, laid down every
// HOP output samples. Its input position advances by HOP × speed, nudged by up
// to TOL samples to where the waveform best lines up with the natural
// continuation of the previous slice, which avoids the warble of plain OLA.

type F32 = Float32Array<ArrayBuffer>;

export class Stretcher {
  private readonly n: number; // frame length
  private readonly hop: number; // output hop: n / 2, so Hann windows sum to 1
  private readonly tol: number; // search radius
  private readonly win: Float32Array;

  private fifo: F32[]; // pending input, one per channel
  private mono: F32 = new Float32Array(0); // channel mix of fifo, for the search
  private fifoStart = 0; // absolute input index of fifo[*][0]
  private ended = false;

  private frame = 0; // next output frame
  private prev = -1; // input position of the previous frame
  private acc: F32[]; // overlap-add accumulator, n long

  constructor(
    private readonly channels: number,
    sampleRate: number,
    private readonly speed: number,
  ) {
    this.n = 2 * Math.round(sampleRate * 0.02); // 40 ms
    this.hop = this.n / 2;
    this.tol = Math.round(sampleRate * 0.01); // ±10 ms
    this.win = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.n);
    this.fifo = Array.from({ length: channels }, () => new Float32Array(0));
    this.acc = Array.from({ length: channels }, () => new Float32Array(this.n));
  }

  // Feed input (one array per channel, equal lengths); returns what's ready.
  push(input: F32[]): F32[] {
    this.fifo = this.fifo.map((f, c) => concat(f, input[c]));
    const mix = new Float32Array(input[0].length);
    for (const ch of input) for (let i = 0; i < mix.length; i++) mix[i] += ch[i] / input.length;
    this.mono = concat(this.mono, mix);
    return this.run();
  }

  // No more input: returns the rest.
  flush(): F32[] {
    this.ended = true;
    const pad = Array.from({ length: this.channels }, () => new Float32Array(this.tail()));
    this.fifo = this.fifo.map((f, c) => concat(f, pad[c]));
    this.mono = concat(this.mono, pad[0]);
    const out = this.run();
    return out.map((o, c) => concat(o, this.acc[c].subarray(0, this.hop)));
  }

  private run(): F32[] {
    const out: F32[][] = Array.from({ length: this.channels }, () => []);
    const end = this.fifoStart + this.mono.length; // absolute end of buffered input
    const realEnd = this.ended ? end - this.tail() : Infinity;

    for (;;) {
      const nominal = Math.round(this.frame * this.hop * this.speed);
      if (nominal >= realEnd) break;
      const template = this.prev < 0 ? -1 : this.prev + this.hop;
      const need = Math.max(nominal + this.tol, template) + this.n;
      if (need > end) break;

      const pos = template < 0 ? nominal : this.bestMatch(nominal, template);
      for (let c = 0; c < this.channels; c++) {
        const src = this.fifo[c];
        const acc = this.acc[c];
        const at = pos - this.fifoStart;
        for (let i = 0; i < this.n; i++) acc[i] += src[at + i] * this.win[i];
        out[c].push(acc.slice(0, this.hop));
        acc.copyWithin(0, this.hop);
        acc.fill(0, this.n - this.hop);
      }
      this.prev = pos;
      this.frame++;
    }

    // drop input no later frame can reach
    const keepFrom = Math.min(Math.round(this.frame * this.hop * this.speed) - this.tol, this.prev + this.hop);
    const drop = Math.max(0, keepFrom - this.fifoStart);
    if (drop > 0) {
      this.fifo = this.fifo.map(f => f.slice(Math.min(drop, f.length)));
      this.mono = this.mono.slice(Math.min(drop, this.mono.length));
      this.fifoStart += drop;
    }
    return out.map(parts => concat(...parts));
  }

  // Silence appended at the end, enough for every frame that starts before
  // the real end to read a full window and its template.
  private tail() {
    return this.n + this.hop + 2 * this.tol;
  }

  // The start within nominal ± tol whose waveform best matches the template.
  // Correlation is normalised by the candidate's energy and sampled sparsely:
  // plenty for lining up a waveform, and quick.
  private bestMatch(nominal: number, template: number): number {
    const x = this.mono;
    const t = template - this.fifoStart;
    const lo = Math.max(this.fifoStart, nominal - this.tol);
    let best = nominal;
    let bestScore = -Infinity;
    for (let p = lo; p <= nominal + this.tol; p += 2) {
      const s = p - this.fifoStart;
      let dot = 0;
      let energy = 1e-9;
      for (let i = 0; i < this.n; i += 4) {
        const v = x[s + i];
        dot += v * x[t + i];
        energy += v * v;
      }
      const score = dot / Math.sqrt(energy);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }
}

function concat(...parts: F32[]): F32 {
  if (parts.length === 1) return parts[0];
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
