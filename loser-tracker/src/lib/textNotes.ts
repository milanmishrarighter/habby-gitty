/**
 * Typed notes, kept only on this phone like voice notes (IndexedDB, in a
 * database of their own). Nothing here is sent to Supabase, and they are lost
 * if the app is uninstalled or its data is cleared.
 */
export interface TextNote {
  id: string;
  date: string;      // yyyy-MM-dd the note belongs to
  createdAt: string; // ISO
  text: string;
}

const DB_NAME = "loser-tracker-notes";
const STORE = "notes";

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("date", "date");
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

export const notesFor = async (date: string): Promise<TextNote[]> =>
  (await run<TextNote[]>("readonly", store => store.index("date").getAll(date)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const saveNote = (note: TextNote) => run("readwrite", store => store.put(note));
export const deleteNote = (id: string) => run("readwrite", store => store.delete(id));
