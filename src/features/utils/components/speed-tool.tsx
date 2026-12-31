"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { FileDrop } from "@/components/file-drop";
import { flash } from "@/components/flash";
import { useHydrated } from "@/lib/hooks";
import { useUnsaved } from "@/lib/unsaved";
import type { Probe } from "@/features/utils/lib/convert";
import { FPS, INSTAGRAM_MIN_SECONDS, MAX_SPEED, MIN_SPEED, frameCount, outputSize } from "@/features/utils/lib/limits";

type Job =
  | { state: "idle" }
  | { state: "working"; progress: number }
  | { state: "done"; url: string; file: File }
  | { state: "error"; message: string };

const PRESETS = [2, 4, 8, 16, 50, 100];
const NATIVE_MAX = 16; // browsers refuse a faster playbackRate

const fmtSpeed = (s: number) => String(Math.round(s * 100) / 100);
const clampSpeed = (s: number) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, s));

function fmtTime(sec: number): string {
  if (sec < 60) return `${Math.round(sec * 10) / 10}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec - m * 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, "0")}`;
}

// "30", "30s", "1:20" → seconds
function parseTime(text: string): number | null {
  const t = text.trim().replace(/s$/i, "");
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(t);
  if (!m) return null;
  const sec = Number(m[1] ?? 0) * 60 + Number(m[2]);
  return sec > 0 ? sec : null;
}

const outName = (name: string, speed: number) => `${name.replace(/\.[^.]+$/, "") || "video"}-${fmtSpeed(speed)}x.mp4`;

const message = (err: unknown) => (err instanceof Error && err.message ? err.message : "that didn't work");

export function SpeedTool() {
  const hydrated = useHydrated();
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [info, setInfo] = useState<Probe | null>(null);
  const [speed, setSpeed] = useState(4);
  const [speedText, setSpeedText] = useState("4");
  const [lengthText, setLengthText] = useState("");
  const [job, setJob] = useState<Job>({ state: "idle" });
  const abort = useRef<AbortController | null>(null);
  useUnsaved(job.state === "working");

  useEffect(() => () => abort.current?.abort(), []);
  // object URLs are freed once replaced
  useEffect(() => (src ? () => URL.revokeObjectURL(src) : undefined), [src]);
  const doneUrl = job.state === "done" ? job.url : null;
  useEffect(() => (doneUrl ? () => URL.revokeObjectURL(doneUrl) : undefined), [doneUrl]);

  async function pick(f: File | undefined) {
    if (!f) return;
    abort.current?.abort();
    setJob({ state: "idle" });
    setFile(f);
    setInfo(null);
    setSrc(URL.createObjectURL(f));
    try {
      const { probe } = await import("@/features/utils/lib/convert");
      const p = await probe(f);
      setInfo(p);
      setLengthText(fmtTime(p.duration / speed));
    } catch (err) {
      setJob({ state: "error", message: message(err) });
    }
  }

  // a finished video stays until another is made
  const clearError = () => setJob(j => (j.state === "error" ? { state: "idle" } : j));

  function changeSpeed(s: number) {
    const next = clampSpeed(s);
    setSpeed(next);
    if (info) setLengthText(fmtTime(info.duration / next));
    clearError();
  }

  function onSpeedText(e: ChangeEvent<HTMLInputElement>) {
    setSpeedText(e.target.value);
    const s = Number(e.target.value);
    if (s > 0) changeSpeed(s);
  }

  function onLengthText(e: ChangeEvent<HTMLInputElement>) {
    setLengthText(e.target.value);
    const len = parseTime(e.target.value);
    if (!info || !len) return;
    const s = clampSpeed(info.duration / len);
    setSpeed(s);
    setSpeedText(fmtSpeed(s));
    clearError();
  }

  function preset(s: number) {
    setSpeedText(fmtSpeed(s));
    changeSpeed(s);
  }

  async function run() {
    if (!file) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setJob({ state: "working", progress: 0 });
    let lock: WakeLockSentinel | null = null;
    try {
      lock = await navigator.wakeLock?.request("screen");
    } catch {
      // the screen may sleep; conversion still works if the tab stays open
    }
    try {
      const { convert } = await import("@/features/utils/lib/convert");
      let shown = -1;
      const blob = await convert(file, {
        speed,
        signal: ctrl.signal,
        onProgress: p => {
          const pct = Math.floor(p * 100);
          if (pct !== shown && !ctrl.signal.aborted) {
            shown = pct;
            setJob({ state: "working", progress: p });
          }
        },
      });
      const out = new File([blob], outName(file.name, speed), { type: "video/mp4" });
      setJob({ state: "done", url: URL.createObjectURL(out), file: out });
    } catch (err) {
      if (ctrl.signal.aborted) setJob({ state: "idle" });
      else setJob({ state: "error", message: message(err) });
    } finally {
      lock?.release().catch(() => {});
      if (abort.current === ctrl) abort.current = null;
    }
  }

  async function share(f: File) {
    try {
      await navigator.share({ files: [f] });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) flash("couldn't open the share sheet");
    }
  }

  if (hydrated && typeof VideoEncoder === "undefined") {
    return <p className="note">this browser can&apos;t encode video. try a recent Safari or Chrome.</p>;
  }

  const outSize = info ? outputSize(info.width, info.height) : null;
  const outSeconds = info ? frameCount(info.duration, speed) / FPS : 0;
  const working = job.state === "working";
  const canShare = job.state === "done" && hydrated && !!navigator.canShare?.({ files: [job.file] });

  return (
    <div className="column ut-speed">
      <FilePicker file={file} onPick={pick} disabled={working} />

      {src && (
        <section className="card ut-panel">
          <Preview src={src} speed={speed} />

          <div className="ut-row">
            <label>
              <span className="label">speed ×</span>
              <input
                className="input"
                inputMode="decimal"
                value={speedText}
                onChange={onSpeedText}
                onBlur={() => setSpeedText(fmtSpeed(speed))}
                disabled={working}
              />
            </label>
            <label>
              <span className="label">length</span>
              <input
                className="input"
                inputMode="decimal"
                placeholder="30s or 1:20"
                value={lengthText}
                onChange={onLengthText}
                onBlur={() => info && setLengthText(fmtTime(info.duration / speed))}
                disabled={working || !info}
              />
            </label>
          </div>
          <div className="chips ut-presets">
            {PRESETS.map(s => (
              <button
                key={s}
                type="button"
                className="chip"
                aria-pressed={speed === s}
                onClick={() => preset(s)}
                disabled={working}
              >
                {s}×
              </button>
            ))}
          </div>

          {info && outSize && (
            <p className="note">
              {fmtTime(info.duration)} → <b>{fmtTime(outSeconds)}</b> · {outSize.width}×{outSize.height} · {FPS} fps ·
              H.264 MP4 · no sound
            </p>
          )}
          {info && outSeconds < INSTAGRAM_MIN_SECONDS && (
            <p className="err">Instagram needs at least {INSTAGRAM_MIN_SECONDS}s. use a lower speed.</p>
          )}

          <div className="form-actions">
            {working ? (
              <>
                <progress className="ut-progress" value={job.progress} max={1} />
                <span className="ut-pct">{Math.floor(job.progress * 100)}%</span>
                <ConfirmButton label="stop" ask="stop and lose it?" onConfirm={() => abort.current?.abort()} />
              </>
            ) : (
              <button type="button" className="btn primary" onClick={run} disabled={!info}>
                make video
              </button>
            )}
          </div>
          {working && <p className="hint">keep this tab open until it&apos;s done</p>}
          {job.state === "error" && <p className="err">{job.message}</p>}
        </section>
      )}

      {job.state === "done" && (
        <section className="card ut-panel">
          <video className="ut-video" src={job.url} controls playsInline />
          <p className="note">
            {job.file.name} · {(job.file.size / 1e6).toFixed(1)} MB
          </p>
          <div className="form-actions">
            {canShare && (
              <button type="button" className="btn primary bottle" onClick={() => share(job.file)}>
                save or share
              </button>
            )}
            <a className={`btn${canShare ? "" : " primary bottle"}`} href={job.url} download={job.file.name}>
              download
            </a>
          </div>
          {canShare && <p className="hint">on iPhone: save or share → Save Video, or pick Instagram</p>}
        </section>
      )}
    </div>
  );
}

function FilePicker({ file, onPick, disabled }: { file: File | null; onPick: (f: File | undefined) => void; disabled: boolean }) {
  return (
    <FileDrop className="" accept="video/*" disabled={disabled} onFile={onPick}>
      <span>{file ? file.name : "choose a video"}</span>
      <span className="hint">{file ? "tap to pick another" : "or drop one here · it stays on this device"}</span>
    </FileDrop>
  );
}

// The source at the chosen speed, muted. Up to 16× the browser plays it;
// past that, the page jumps ahead every screen refresh, so any speed works.
function Preview({ src, speed }: { src: string; speed: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (!playing) {
      v.pause();
      return;
    }
    if (speed <= NATIVE_MAX) {
      v.playbackRate = speed;
      v.play().catch(() => setPlaying(false));
      return () => v.pause();
    }
    v.pause();
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      // while a jump is still loading, time keeps counting for the next one
      if (!v.seeking && v.duration) {
        const t = v.currentTime + ((now - last) / 1000) * speed;
        v.currentTime = t >= v.duration ? 0 : t;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, src]);

  return (
    <div className="ut-preview">
      <video
        ref={ref}
        className="ut-video"
        src={`${src}#t=0.001`}
        muted
        loop
        playsInline
        preload="metadata"
        onClick={() => setPlaying(p => !p)}
        onLoadedMetadata={e => setDur(e.currentTarget.duration)}
        onTimeUpdate={e => setPos(e.currentTarget.currentTime)}
        onSeeked={e => setPos(e.currentTarget.currentTime)}
      />
      <div className="ut-scrub">
        <button type="button" className="btn" onClick={() => setPlaying(p => !p)}>
          {playing ? "pause" : "play"}
        </button>
        <input
          type="range"
          min={0}
          max={dur || 0}
          step="any"
          value={pos}
          aria-label="position"
          onChange={e => {
            const v = ref.current;
            if (v) v.currentTime = Number(e.target.value);
          }}
        />
        <span className="ut-time">
          {fmtTime(pos / speed)} / {fmtTime(dur / speed)}
        </span>
      </div>
    </div>
  );
}
