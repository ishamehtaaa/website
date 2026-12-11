// Speeds a video up (or down) entirely in the browser: the file never leaves
// the device. Built on WebCodecs through mediabunny, so decoding and encoding
// use the phone's or computer's video hardware.
//
// The output matches what Instagram expects from an iPhone:
//   - MP4 with the index at the front (fast start)
//   - H.264 video at a constant 30 fps, 8-bit SDR, even dimensions, long side ≤ 1920
//   - AAC-LC stereo audio, always present (silent when sound is off)
// Rotation from the phone is baked into the pixels, so the result is upright
// everywhere. HDR (iPhone HLG) is mapped to SDR by the browser as frames are drawn.

import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import { FPS, MAX_SOUND_SPEED, frameCount, outputSize } from "./limits";
import { Stretcher } from "./stretch";

const SILENT_RATE = 48_000;

export type Probe = { duration: number; width: number; height: number; hasAudio: boolean };

export async function probe(file: File): Promise<Probe> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error("that file has no video in it");
    const [start, end, width, height, audio] = await Promise.all([
      video.getFirstTimestamp(),
      video.computeDuration(),
      video.getDisplayWidth(),
      video.getDisplayHeight(),
      input.getPrimaryAudioTrack(),
    ]);
    return { duration: end - start, width, height, hasAudio: !!audio };
  } finally {
    input.dispose();
  }
}

export type ConvertOptions = {
  speed: number;
  sound: boolean;
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
};

export async function convert(file: File, { speed, sound, signal, onProgress }: ConvertOptions): Promise<Blob> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  let output: Output | null = null;
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error("that file has no video in it");
    if (!(await video.canDecode())) throw new Error("this browser can't read that video's format");

    const start = await video.getFirstTimestamp();
    const length = (await video.computeDuration()) - start;
    const frames = frameCount(length, speed);
    const outDuration = frames / FPS;

    const { width, height } = outputSize(await video.getDisplayWidth(), await video.getDisplayHeight());
    // about what an iPhone writes for 1080p30 H.264, scaled by area
    const bitrate = Math.round(Math.min(10e6, Math.max(2e6, (10e6 * width * height) / (1920 * 1080))));
    const videoQuality = new Quality({ bitrate });
    if (!(await canEncodeVideo("avc", { width, height, quality: videoQuality, frameRate: FPS }))) {
      throw new Error("this browser can't make H.264 video; try Safari or Chrome");
    }

    const audio = await input.getPrimaryAudioTrack();
    const keepSound = sound && speed <= MAX_SOUND_SPEED && !!audio && (await audio.canDecode());
    const sampleRate = keepSound ? await audio!.getSampleRate() : SILENT_RATE;
    const channels = keepSound ? Math.min(2, await audio!.getNumberOfChannels()) : 2;
    const audioQuality = new Quality({ bitrate: 128_000 });
    if (!(await canEncodeAudio("aac", { numberOfChannels: channels, sampleRate, quality: audioQuality }))) {
      const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
      registerAacEncoder();
    }

    output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d")!;
    const videoOut = new CanvasSource(canvas, { codec: "avc", quality: videoQuality, keyFrameInterval: 1 });
    const audioOut = new AudioBufferSource({ codec: "aac", quality: audioQuality });
    output.addVideoTrack(videoOut, { frameRate: FPS });
    output.addAudioTrack(audioOut);
    await output.start();

    const writeVideo = async () => {
      const sink = new CanvasSink(video, { width, height, fit: "fill", poolSize: 2 });
      const last = start + Math.max(0, length - 1e-3);
      function* times() {
        for (let k = 0; k < frames; k++) yield Math.min(start + (k * speed) / FPS, last);
      }
      let k = 0;
      for await (const frame of sink.canvasesAtTimestamps(times())) {
        signal.throwIfAborted();
        if (frame) ctx.drawImage(frame.canvas, 0, 0, width, height);
        await videoOut.add(k / FPS, 1 / FPS);
        onProgress(++k / frames);
      }
      videoOut.close();
    };

    const writeAudio = async () => {
      const total = Math.round(outDuration * sampleRate);
      let written = 0;
      const write = async (chans: Float32Array<ArrayBuffer>[]) => {
        const n = Math.min(chans[0].length, total - written);
        if (n <= 0) return;
        const buf = new AudioBuffer({ length: n, numberOfChannels: channels, sampleRate });
        chans.forEach((ch, c) => buf.copyToChannel(ch.subarray(0, n), c));
        written += n;
        await audioOut.add(buf);
      };

      if (keepSound) {
        const stretcher = speed === 1 ? null : new Stretcher(channels, sampleRate, speed);
        for await (const { buffer } of new AudioBufferSink(audio!).buffers(start, start + length)) {
          signal.throwIfAborted();
          const chans = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
          await write(stretcher ? stretcher.push(chans) : chans);
        }
        if (stretcher) await write(stretcher.flush());
      }
      // pad (or, with sound off, fill) with silence to the video's length
      while (written < total) {
        const n = Math.min(sampleRate, total - written);
        await write(Array.from({ length: channels }, () => new Float32Array(n)));
      }
      audioOut.close();
    };

    await Promise.all([writeVideo(), writeAudio()]);
    signal.throwIfAborted();
    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer!;
    return new Blob([buffer], { type: "video/mp4" });
  } catch (err) {
    if (output && output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    throw err;
  } finally {
    input.dispose();
  }
}
