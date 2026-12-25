// Speeds a video up (or down) entirely in the browser: the file never leaves
// the device. Built on WebCodecs through mediabunny, so decoding and encoding
// use the phone's or computer's video hardware.
//
// The output matches what Instagram expects from an iPhone:
//   - MP4 with the index at the front (fast start)
//   - H.264 video at a constant 30 fps, 8-bit SDR, even dimensions, long side ≤ 1920
//   - AAC-LC stereo audio, always present and silent (sped-up sound is noise)
// Rotation from the phone is baked into the pixels, so the result is upright
// everywhere. HDR (iPhone HLG) is mapped to SDR by the browser as frames are drawn.

import {
  ALL_FORMATS,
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
import { FPS, frameCount, outputSize } from "./limits";

const SAMPLE_RATE = 48_000;
const CHANNELS = 2;

export type Probe = { duration: number; width: number; height: number };

export async function probe(file: File): Promise<Probe> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error("that file has no video in it");
    const [start, end, width, height] = await Promise.all([
      video.getFirstTimestamp(),
      video.computeDuration(),
      video.getDisplayWidth(),
      video.getDisplayHeight(),
    ]);
    return { duration: end - start, width, height };
  } finally {
    input.dispose();
  }
}

export type ConvertOptions = {
  speed: number;
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
};

export async function convert(file: File, { speed, signal, onProgress }: ConvertOptions): Promise<Blob> {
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
      throw new Error("this browser can't make H.264 video. try Safari or Chrome");
    }

    const audioQuality = new Quality({ bitrate: 128_000 });
    if (!(await canEncodeAudio("aac", { numberOfChannels: CHANNELS, sampleRate: SAMPLE_RATE, quality: audioQuality }))) {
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

    // a second of silence at a time, to the video's length
    const writeAudio = async () => {
      const total = Math.round(outDuration * SAMPLE_RATE);
      for (let written = 0; written < total; ) {
        const length = Math.min(SAMPLE_RATE, total - written);
        await audioOut.add(new AudioBuffer({ length, numberOfChannels: CHANNELS, sampleRate: SAMPLE_RATE }));
        written += length;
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
