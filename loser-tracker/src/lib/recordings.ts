/**
 * Voice notes, kept only on this phone (IndexedDB inside the app's own
 * storage). Nothing here is ever sent to Supabase. They are lost if the app
 * is uninstalled or its data is cleared.
 */
export interface Recording {
  id: string;
  date: string;        // yyyy-MM-dd the note belongs to
  createdAt: string;   // ISO time it was recorded
  durationMs: number;
  peaks: number[];     // 0..1 loudness samples, for drawing the waveform
  mimeType: string;
  audio: Blob;
  transcript?: string; // what was said; "" when nothing could be made out
  logged?: string[];   // foods already added from this note
}

const DB_NAME = "loser-tracker";
const STORE = "recordings";

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("date", "date");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
};

export const recordingsFor = async (date: string): Promise<Recording[]> => {
  const all = await run<Recording[]>("readonly", store => store.index("date").getAll(date));
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
};

/** How many notes each date has, for marking days that still need entries. */
export const recordingCounts = async (): Promise<Record<string, number>> => {
  const all = await run<Recording[]>("readonly", store => store.getAll());
  return all.reduce<Record<string, number>>((counts, r) => ({ ...counts, [r.date]: (counts[r.date] || 0) + 1 }), {});
};

export const saveRecording = (recording: Recording) => run("readwrite", store => store.put(recording));
/** Changes part of a stored note. Null if it has been deleted meanwhile, which it then stays. */
export const updateRecording = async (id: string, change: (current: Recording) => Partial<Recording>): Promise<Recording | null> => {
  const current = await run<Recording | undefined>("readonly", store => store.get(id));
  if (!current) return null;
  const next = { ...current, ...change(current) };
  await saveRecording(next);
  return next;
};
export const deleteRecording = (id: string) => run("readwrite", store => store.delete(id));

/**
 * Notes recorded from the home-screen widget are written by Android to
 * files/voice-notes/ (an audio file plus a .json). This moves them into the
 * app's own list and removes the files. Returns how many were brought in.
 */
export const importWidgetNotes = async (): Promise<number> => {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return 0;
  const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");

  let names: string[];
  try {
    const { files } = await Filesystem.readdir({ path: "voice-notes", directory: Directory.Data });
    names = files.map(f => f.name);
  } catch {
    return 0; // No widget notes yet.
  }

  let imported = 0;
  for (const name of names.filter(n => n.endsWith(".json"))) {
    try {
      const meta = JSON.parse(String((await Filesystem.readFile({
        path: `voice-notes/${name}`, directory: Directory.Data, encoding: Encoding.UTF8,
      })).data));
      const { data } = await Filesystem.readFile({ path: `voice-notes/${meta.file}`, directory: Directory.Data });
      const bytes = Uint8Array.from(atob(String(data)), c => c.charCodeAt(0));
      await saveRecording({
        id: meta.id,
        date: meta.date,
        createdAt: meta.createdAt,
        durationMs: Number(meta.durationMs) || 0,
        peaks: Array.isArray(meta.peaks) ? meta.peaks : [],
        mimeType: meta.mimeType || "audio/mp4",
        audio: new Blob([bytes], { type: meta.mimeType || "audio/mp4" }),
      });
      await Filesystem.deleteFile({ path: `voice-notes/${meta.file}`, directory: Directory.Data });
      await Filesystem.deleteFile({ path: `voice-notes/${name}`, directory: Directory.Data });
      imported += 1;
    } catch (err) {
      console.error(`Couldn't import widget note ${name}:`, err);
    }
  }
  return imported;
};
