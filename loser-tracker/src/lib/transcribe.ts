import type { WorkerReply, WorkerRequest } from "./transcriber.worker";

/** Size of the one-time speech model download, for telling the person first. */
export const MODEL_SIZE = "77 MB";
const READY_KEY = "loser-tracker:transcription-ready";

/** Whether the model was downloaded before, so notes can be read without asking. */
export const transcriptionReady = () => {
  try { return localStorage.getItem(READY_KEY) === "1"; } catch { return false; }
};

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (text: string) => void; reject: (err: Error) => void }>();
let onProgress: ((fraction: number) => void) | null = null;

const failAll = (message: string) => {
  waiting.forEach(w => w.reject(new Error(message)));
  waiting.clear();
  worker?.terminate();
  worker = null;
};

const ask = (request: { type: "load" } | { type: "transcribe"; samples: Float32Array; foods: string[] }) =>
  new Promise<string>((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL("./transcriber.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.type === "progress") return onProgress?.(data.fraction);
        const entry = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.type === "done") entry?.resolve(data.text ?? "");
        else entry?.reject(new Error(data.message));
      };
      worker.onerror = event => failAll(event.message || "The transcriber stopped.");
    }
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ ...request, id } as WorkerRequest, request.type === "transcribe" ? [request.samples.buffer] : []);
  });

/** Downloads the model the first time; quick after that, and works offline. */
export const prepareTranscription = async (progress: (fraction: number) => void) => {
  onProgress = progress;
  try {
    await navigator.storage?.persist?.().catch(() => false); // ask the phone not to clear it
    await ask({ type: "load" });
    try { localStorage.setItem(READY_KEY, "1"); } catch { /* asks again next time */ }
  } finally {
    onProgress = null;
  }
};

/** Whisper's stock answers to silence, which were never said. */
const isNothing = (text: string) =>
  /^(you|thank you|thanks for watching|bye)?$/i.test(text.replace(/[^a-z ]/gi, "").trim()) || /^[[(].*[\])]$/.test(text);

/**
 * The words in a recording; "" when nothing could be made out. `foods` are the
 * saved food names, usual ones first, so they come out spelled right.
 */
export const transcribe = async (audio: Blob, foods: string[]): Promise<string> => {
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(await audio.arrayBuffer());
  const samples = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    decoded.getChannelData(c).forEach((v, i) => { samples[i] += v / decoded.numberOfChannels; });
  }
  const text = (await ask({ type: "transcribe", samples, foods })).trim();
  return isNothing(text) ? "" : text;
};
