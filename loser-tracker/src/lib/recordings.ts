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
export const deleteRecording = (id: string) => run("readwrite", store => store.delete(id));
