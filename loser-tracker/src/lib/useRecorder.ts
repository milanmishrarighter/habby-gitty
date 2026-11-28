import React from "react";

export type RecorderState = "idle" | "recording" | "paused";

export interface FinishedRecording {
  audio: Blob;
  mimeType: string;
  durationMs: number;
  peaks: number[];
}

// One loudness sample every 60 ms while recording.
const SAMPLE_MS = 60;

const pickMimeType = () =>
  ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find(type =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type)) ?? "";

/**
 * Records from the microphone with pause and resume, sampling loudness as it
 * goes so a live waveform can be drawn.
 */
export const useRecorder = () => {
  const [state, setState] = React.useState<RecorderState>("idle");
  const [peaks, setPeaks] = React.useState<number[]>([]);
  const [elapsedMs, setElapsedMs] = React.useState(0);

  const refs = React.useRef<{
    recorder?: MediaRecorder; stream?: MediaStream; context?: AudioContext; analyser?: AnalyserNode;
    timer?: number; chunks: Blob[]; peaks: number[]; elapsed: number; resumedAt: number;
  }>({ chunks: [], peaks: [], elapsed: 0, resumedAt: 0 });

  const sample = () => {
    const { analyser } = refs.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) { const x = (v - 128) / 128; sum += x * x; }
    // RMS, lifted so normal speech fills a good part of the bar height.
    const level = Math.min(1, Math.sqrt(sum / data.length) * 3.2);
    refs.current.peaks.push(level);
    setPeaks([...refs.current.peaks]);
    setElapsedMs(refs.current.elapsed + (performance.now() - refs.current.resumedAt));
  };

  const cleanup = () => {
    const r = refs.current;
    window.clearInterval(r.timer);
    r.stream?.getTracks().forEach(track => track.stop());
    r.context?.close().catch(() => undefined);
    refs.current = { chunks: [], peaks: [], elapsed: 0, resumedAt: 0 };
  };

  const start = async () => {
    if (state !== "idle") return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const context = new AudioContext();
    await context.resume().catch(() => undefined);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);

    refs.current = { recorder, stream, context, analyser, chunks: [], peaks: [], elapsed: 0, resumedAt: performance.now() };
    recorder.ondataavailable = event => { if (event.data.size > 0) refs.current.chunks.push(event.data); };
    recorder.start(250);
    refs.current.timer = window.setInterval(sample, SAMPLE_MS);
    setPeaks([]);
    setElapsedMs(0);
    setState("recording");
  };

  const pause = () => {
    const r = refs.current;
    if (state !== "recording" || !r.recorder) return;
    r.recorder.pause();
    window.clearInterval(r.timer);
    r.elapsed += performance.now() - r.resumedAt;
    setElapsedMs(r.elapsed);
    setState("paused");
  };

  const resume = () => {
    const r = refs.current;
    if (state !== "paused" || !r.recorder) return;
    r.recorder.resume();
    r.resumedAt = performance.now();
    r.timer = window.setInterval(sample, SAMPLE_MS);
    setState("recording");
  };

  const stop = (): Promise<FinishedRecording | null> => {
    const r = refs.current;
    const recorder = r.recorder;
    if (!recorder || state === "idle") return Promise.resolve(null);
    const durationMs = r.elapsed + (state === "recording" ? performance.now() - r.resumedAt : 0);
    window.clearInterval(r.timer);
    return new Promise(resolve => {
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || "audio/webm";
        const audio = new Blob(r.chunks, { type: mimeType });
        const result = { audio, mimeType, durationMs, peaks: [...r.peaks] };
        cleanup();
        setState("idle");
        setPeaks([]);
        setElapsedMs(0);
        resolve(audio.size > 0 ? result : null);
      };
      recorder.stop();
    });
  };

  React.useEffect(() => () => { refs.current.recorder?.state !== "inactive" && refs.current.recorder?.stop(); cleanup(); }, []);

  return { state, peaks, elapsedMs, start, pause, resume, stop };
};
