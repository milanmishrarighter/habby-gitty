/// <reference lib="webworker" />
import { AutoProcessor, AutoTokenizer, Tensor, WhisperForConditionalGeneration, env } from "@huggingface/transformers";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { hasSpeech, splitAudio } from "./speech";

/**
 * Whisper (speech to text), run on the phone in a background thread. Only the
 * model itself is fetched, once; audio never leaves the phone.
 */
const MODEL = "onnx-community/whisper-base";
const REVISION = "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c"; // pinned, so it can't change under us

env.allowLocalModels = false;
// The runtime ships inside the app rather than coming from a CDN.
env.backends.onnx.wasm!.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };

export type WorkerRequest =
  | { id: number; type: "load" }
  | { id: number; type: "transcribe"; samples: Float32Array; foods: string[] };
export type WorkerReply =
  | { type: "progress"; fraction: number }
  | { id: number; type: "done"; text?: string }
  | { id: number; type: "error"; message: string };

const post = (reply: WorkerReply) => self.postMessage(reply);

interface Model {
  listen: (audio: Float32Array) => Promise<any>;
  tokenizer: any;
  whisper: any;
}

let loading: Promise<Model> | null = null;
const load = () => {
  if (!loading) {
    const files: Record<string, { loaded: number; total: number }> = {};
    const progress_callback = (p: any) => {
      if (p.status !== "progress" || !p.total) return;
      files[p.file] = { loaded: p.loaded, total: p.total };
      const sum = (key: "loaded" | "total") => Object.values(files).reduce((s, f) => s + f[key], 0);
      // The small text files finish first; hold at 0 until the big ones are counted.
      if (sum("total") > 50e6) post({ type: "progress", fraction: sum("loaded") / sum("total") });
    };
    const options = { revision: REVISION, progress_callback };
    loading = Promise.all([
      AutoProcessor.from_pretrained(MODEL, options),
      AutoTokenizer.from_pretrained(MODEL, options),
      WhisperForConditionalGeneration.from_pretrained(MODEL, { ...options, dtype: "q8", device: "wasm" }),
    ])
      .then(([processor, tokenizer, whisper]) => ({ listen: processor as any, tokenizer, whisper }))
      .catch(err => { loading = null; throw err; });
  }
  return loading;
};

// Whisper has room for about 220 tokens of "what came before".
const MAX_HINT_TOKENS = 180;

/**
 * The saved foods, written as if they had just been said. Whisper then spells
 * them that way: "three roads, dalataka" becomes "three Roti's, Dal tadka".
 */
const hintTokens = (tokenizer: any, foods: string[]): number[] => {
  const encode = (text: string): number[] => tokenizer.encode(text, { add_special_tokens: false });
  const tokens = encode(" I ate");
  for (const food of foods) {
    const more = encode(` ${food},`);
    if (tokens.length + more.length > MAX_HINT_TOKENS) break;
    tokens.push(...more);
  }
  return foods.length ? [...encode("<|startofprev|>"), ...tokens] : [];
};

const read = async ({ listen, tokenizer, whisper }: Model, audio: Float32Array, hint: number[]) => {
  const start = tokenizer.encode("<|startoftranscript|><|en|><|transcribe|><|notimestamps|>", { add_special_tokens: false });
  const ids = [...hint, ...start];
  const { input_features } = await listen(audio);
  const output = await whisper.generate({
    input_features,
    decoder_input_ids: new Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
    max_new_tokens: 220,
  });
  return tokenizer.decode(output.tolist()[0].slice(ids.length).map(Number), { skip_special_tokens: true }).trim() as string;
};

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const model = await load();
    if (data.type === "load") return post({ id: data.id, type: "done" });
    const hint = hintTokens(model.tokenizer, data.foods);
    const said: string[] = [];
    for (const piece of splitAudio(data.samples)) {
      if (hasSpeech(piece)) said.push(await read(model, piece, hint));
    }
    post({ id: data.id, type: "done", text: said.filter(Boolean).join(" ") });
  } catch (err) {
    post({ id: data.id, type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
