import React from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import ConfirmDialog from "./ConfirmDialog";
import { Photo, deletePhoto, importWidgetPhotos, photosFor, savePhoto, takePhoto } from "../lib/photos";
import { useBackToClose } from "../lib/back";

interface PhotoNotesProps {
  date: string;
  notify: (text: string, tone?: "ok" | "error") => void;
  onCount?: (count: number) => void;
}

/** Snap photos of what you ate, saved on the phone against the date. */
const PhotoNotes: React.FC<PhotoNotesProps> = ({ date, notify, onCount }) => {
  const [photos, setPhotos] = React.useState<Photo[]>([]);
  const [viewing, setViewing] = React.useState<Photo | null>(null);
  const [toDelete, setToDelete] = React.useState<Photo | null>(null);
  const [busy, setBusy] = React.useState(false);
  useBackToClose(!!viewing && !toDelete, () => setViewing(null));

  const reload = React.useCallback(() => {
    photosFor(date).then(setPhotos).catch(err => notify(`Couldn't load photos: ${err}`, "error"));
  }, [date, notify]);
  React.useEffect(reload, [reload]);
  React.useEffect(() => { onCount?.(photos.length); }, [photos.length, onCount]);

  // Pull in photos taken from the widget: on open and whenever the app comes back.
  React.useEffect(() => {
    const pull = () => importWidgetPhotos().then(n => { if (n > 0) reload(); }).catch(() => undefined);
    pull();
    if (!Capacitor.isNativePlatform()) return;
    const handle = NativeApp.addListener("appStateChange", state => { if (state.isActive) pull(); });
    return () => { handle.then(h => h.remove()); };
  }, [reload]);

  // One object URL per photo, released when the photos change.
  const urls = React.useMemo(() => Object.fromEntries(photos.map(p => [p.id, URL.createObjectURL(p.image)])), [photos]);
  React.useEffect(() => () => Object.values(urls).forEach(URL.revokeObjectURL), [urls]);

  const capture = async () => {
    setBusy(true);
    try {
      const image = await takePhoto();
      if (!image) return;
      const photo: Photo = { id: crypto.randomUUID(), date, createdAt: new Date().toISOString(), image };
      await savePhoto(photo);
      setPhotos(prev => [...prev, photo]);
    } catch (err) {
      notify(`Couldn't take the photo: ${err instanceof Error ? err.message : err}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    const photo = toDelete;
    setToDelete(null);
    if (!photo) return;
    await deletePhoto(photo.id);
    setPhotos(prev => prev.filter(p => p.id !== photo.id));
    setViewing(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <button onClick={capture} disabled={busy} className="shrink-0 w-14 h-14 rounded-full bg-ink flex items-center justify-center active:scale-95 transition disabled:opacity-50" aria-label="Take a photo">
          <CameraIcon className="w-6 h-6 text-bg" />
        </button>
        <div className="min-w-0">
          <p className="text-sm">Photo</p>
          <p className="text-xs text-mute mt-0.5">Snap what you ate, log it later.</p>
        </div>
      </div>

      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {photos.map(photo => (
            <button key={photo.id} onClick={() => setViewing(photo)} className="aspect-square rounded-2xl overflow-hidden bg-card2 anim-pop">
              <img src={urls[photo.id]} alt={`Photo from ${format(new Date(photo.createdAt), "h:mm a")}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {viewing && createPortal(
        <div className="fixed inset-0 z-50 bg-black flex flex-col anim-fade-up safe-top safe-bottom">
          <div className="flex items-center justify-between px-5 py-3">
            <span className="text-sm text-mute">{format(new Date(viewing.createdAt), "EEE d MMM · h:mm a")}</span>
            <button onClick={() => setViewing(null)} className="w-10 h-10 rounded-full bg-card text-xl" aria-label="Close">×</button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center px-3">
            <img src={urls[viewing.id]} alt="" className="max-w-full max-h-full rounded-2xl object-contain" />
          </div>
          <div className="px-5 py-4">
            <button className="btn w-full bg-card border border-line text-over" onClick={() => setToDelete(viewing)}>Delete photo</button>
          </div>
        </div>,
        document.body,
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete this photo?"
        message="It will be gone for good."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
};

export const CameraIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className={className}>
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.4-2h5.8l1.4 2h2.2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" />
    <circle cx="12" cy="12.5" r="3.4" />
  </svg>
);

export default PhotoNotes;
