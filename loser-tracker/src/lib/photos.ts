/**
 * Photos of the day, kept only on this phone (IndexedDB, in a database of
 * their own), like voice and text notes. Never uploaded; lost if the app is
 * uninstalled or its data cleared.
 */
export interface Photo {
  id: string;
  date: string;      // yyyy-MM-dd
  createdAt: string; // ISO
  image: Blob;       // JPEG
}

const DB_NAME = "loser-tracker-photos";
const STORE = "photos";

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

export const photosFor = async (date: string): Promise<Photo[]> =>
  (await run<Photo[]>("readonly", store => store.index("date").getAll(date)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const savePhoto = (photo: Photo) => run("readwrite", store => store.put(photo));
export const deletePhoto = (id: string) => run("readwrite", store => store.delete(id));

const base64ToBlob = (data: string, type: string) =>
  new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type });

/** Opens the phone's camera; resolves with the photo, or null if cancelled. */
export const takePhoto = async (): Promise<Blob | null> => {
  const { Camera, CameraResultType, CameraSource } = await import("@capacitor/camera");
  try {
    const shot = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Base64,
      quality: 75,
      width: 1600, // plenty to read a menu or a label, small enough to keep
      correctOrientation: true,
      saveToGallery: false,
    });
    return shot.base64String ? base64ToBlob(shot.base64String, `image/${shot.format || "jpeg"}`) : null;
  } catch (err) {
    if (/cancel/i.test(String(err))) return null;
    throw err;
  }
};

/**
 * Photos taken from the home-screen camera widget are written by Android to
 * files/photos/ (a .jpg plus a .json with its date). This moves them into the
 * app's own list and removes the files. Returns how many were brought in.
 */
export const importWidgetPhotos = async (): Promise<number> => {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return 0;
  const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");

  let names: string[];
  try {
    names = (await Filesystem.readdir({ path: "photos", directory: Directory.Data })).files.map(f => f.name);
  } catch {
    return 0;
  }

  let imported = 0;
  for (const name of names.filter(n => n.endsWith(".json"))) {
    try {
      const meta = JSON.parse(String((await Filesystem.readFile({
        path: `photos/${name}`, directory: Directory.Data, encoding: Encoding.UTF8,
      })).data));
      const { data } = await Filesystem.readFile({ path: `photos/${meta.file}`, directory: Directory.Data });
      await savePhoto({ id: meta.id, date: meta.date, createdAt: meta.createdAt, image: base64ToBlob(String(data), "image/jpeg") });
      await Filesystem.deleteFile({ path: `photos/${meta.file}`, directory: Directory.Data });
      await Filesystem.deleteFile({ path: `photos/${name}`, directory: Directory.Data });
      imported += 1;
    } catch (err) {
      console.error(`Couldn't import widget photo ${name}:`, err);
    }
  }
  return imported;
};
