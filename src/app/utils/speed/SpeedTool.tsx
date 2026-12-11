"use client";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { flash } from "@/components/Flash";
import { useHydrated } from "@/lib/hooks";
import type { Probe } from "./convert";
import { FPS, INSTAGRAM_MIN_SECONDS, MAX_SOUND_SPEED, MAX_SPEED, MIN_SPEED, frameCount, outputSize } from "./limits";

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
  const [sound, setSound] = useState(true);
  const [job, setJobState] = useState<Job>({ state: "idle" });
  const abort = useRef<AbortController | null>(null);
  const jobUrl = useRef<string | null>(null);

  // the finished file's URL is freed whenever the job is replaced
  function setJob(next: Job) {
    if (jobUrl.current && (next.state !== "done" || next.url !== jobUrl.current)) URL.revokeObjectURL(jobUrl.current);
    jobUrl.current = next.state === "done" ? next.url : null;
    setJobState(next);
  }

  useEffect(
    () => () => {
      abort.current?.abort();
      if (jobUrl.current) URL.revokeObjectURL(jobUrl.current);
    },
    [],
  );
  useEffect(() => (src ? () => URL.revokeObjectURL(src) : undefined), [src]);

  async function pick(f: File | undefined) {
    if (!f) return;
    abort.current?.abort();
    setJob({ state: "idle" });
    setFile(f);
    setInfo(null);
    setSrc(URL.createObjectURL(f));
    try {
      const { probe } = await import("./convert");
      const p = await probe(f);
      setInfo(p);
      setLengthText(fmtTime(p.duration / speed));
    } catch (err) {
      setJob({ state: "error", message: message(err) });
    }
  }

  function changeSpeed(s: number) {
    const next = clampSpeed(s);
    setSpeed(next);
    if (info) setLengthText(fmtTime(info.duration / next));
    if (job.state !== "working") setJob({ state: "idle" });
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
    if (job.state !== "working") setJob({ state: "idle" });
  }

  function preset(s: number) {
    setSpeedText(fmtSpeed(s));
    changeSpeed(s);
  }

  const soundPossible = !!info?.hasAudio && speed <= MAX_SOUND_SPEED;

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
      const { convert } = await import("./convert");
      let shown = -1;
      const blob = await convert(file, {
        speed,
        sound: sound && soundPossible,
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
    return <p className="ut-note">this browser can&apos;t encode video. Try a recent Safari or Chrome.</p>;
  }

  const outSize = info ? outputSize(info.width, info.height) : null;
  const outSeconds = info ? frameCount(info.duration, speed) / FPS : 0;
  const working = job.state === "working";
  const canShare = job.state === "done" && hydrated && !!navigator.canShare?.({ files: [job.file] });

  return (
    <div className="ut-speed">
      <FilePicker file={file} onPick={pick} disabled={working} />

      {src && (
        <section className="card ut-panel">
          <Preview src={src} speed={speed} />

          <div className="ut-row">
            <label className="ut-field">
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
            <label className="ut-field">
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
          <div className="tabs ut-presets">
            {PRESETS.map(s => (
              <button
                key={s}
                type="button"
                className={`tab${speed === s ? " active" : ""}`}
                onClick={() => preset(s)}
                disabled={working}
              >
                {s}×
              </button>
            ))}
          </div>

          <label className="ut-check">
            <input
              type="checkbox"
              checked={sound && soundPossible}
              disabled={!soundPossible || working}
              onChange={e => {
                setSound(e.target.checked);
                setJob({ state: "idle" });
              }}
            />
            <span>
              keep sound
              <span className="ut-hint">
                {!info
                  ? ""
                  : !info.hasAudio
                    ? " · this video has none"
                    : speed > MAX_SOUND_SPEED
                      ? ` · only up to ${MAX_SOUND_SPEED}×`
                      : " · same pitch, just faster"}
              </span>
            </span>
          </label>

          {info && outSize && (
            <p className="ut-summary">
              {fmtTime(info.duration)} → <b>{fmtTime(outSeconds)}</b> · {outSize.width}×{outSize.height} · {FPS} fps ·
              H.264 MP4
            </p>
          )}
          {info && outSeconds < INSTAGRAM_MIN_SECONDS && (
            <p className="ut-warn">Instagram needs at least {INSTAGRAM_MIN_SECONDS}s. Use a lower speed.</p>
          )}

          <div className="ut-actions">
            {working ? (
              <>
                <progress className="ut-progress" value={job.progress} max={1} />
                <span className="ut-pct">{Math.floor(job.progress * 100)}%</span>
                <button type="button" className="btn" onClick={() => abort.current?.abort()}>
                  stop
                </button>
              </>
            ) : (
              <button type="button" className="btn primary" onClick={run} disabled={!info}>
                make video
              </button>
            )}
          </div>
          {working && <p className="ut-hint">keep this tab open until it&apos;s done</p>}
          {job.state === "error" && <p className="ut-warn">{job.message}</p>}
        </section>
      )}

      {job.state === "done" && (
        <section className="card ut-panel">
          <video className="ut-video" src={job.url} controls playsInline />
          <p className="ut-summary">
            {job.file.name} · {(job.file.size / 1e6).toFixed(1)} MB
          </p>
          <div className="ut-actions">
            {canShare && (
              <button type="button" className="btn primary" onClick={() => share(job.file)}>
                save or share
              </button>
            )}
            <a className={`btn${canShare ? "" : " primary"}`} href={job.url} download={job.file.name}>
              download
            </a>
          </div>
          {canShare && <p className="ut-hint">on iPhone: save or share → Save Video, or pick Instagram</p>}
        </section>
      )}
    </div>
  );
}

function FilePicker({ file, onPick, disabled }: { file: File | null; onPick: (f: File | undefined) => void; disabled: boolean }) {
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!disabled) onPick(e.dataTransfer.files[0]);
  };
  return (
    <label
      className={`ut-drop${over ? " over" : ""}`}
      onDragOver={e => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input
        type="file"
        accept="video/*"
        disabled={disabled}
        onChange={e => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <span>{file ? file.name : "choose a video"}</span>
      <span className="ut-hint">{file ? "tap to pick another" : "or drop one here · it stays on this device"}</span>
    </label>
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
