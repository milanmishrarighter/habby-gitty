import React from "react";
import Waveform from "./Waveform";
import ConfirmDialog from "./ConfirmDialog";
import NoteTranscript from "./NoteTranscript";
import { QuickPick } from "./QuickAddSheet";
import { SavedFood } from "../lib/data";
import { Recording, deleteRecording, importWidgetNotes, recordingsFor, saveRecording, updateRecording } from "../lib/recordings";
import { MODEL_SIZE, prepareTranscription, transcribe, transcriptionReady } from "../lib/transcribe";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useRecorder } from "../lib/useRecorder";
import { pretty } from "../lib/dates";

interface VoiceNotesProps {
  date: string;
  /** Changes whenever recording should start by itself (the home-screen widget). */
  autoStartToken: number;
  notify: (text: string, tone?: "ok" | "error") => void;
  onCount?: (count: number) => void;
  foods: SavedFood[];
  /** Adds a food heard in a note to the day. Missing when the day can't take items. */
  onAddFood?: (pick: QuickPick) => Promise<boolean>;
}

const clock = (ms: number) => {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * Quick voice notes of what you ate, saved on the phone against the date, to
 * listen back to later and turn into entries.
 */
const VoiceNotes: React.FC<VoiceNotesProps> = ({ date, autoStartToken, notify, onCount, foods, onAddFood }) => {
  const recorder = useRecorder();
  const [notes, setNotes] = React.useState<Recording[]>([]);
  // The note being played: where it is (0..1) and whether it is paused there.
  const [playing, setPlaying] = React.useState<{ id: string; progress: number; paused: boolean } | null>(null);
  const [toDelete, setToDelete] = React.useState<Recording | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  // The date a recording started on, so changing dates mid-recording can't move it.
  const recordingDateRef = React.useRef(date);

  const reload = React.useCallback(() => {
    recordingsFor(date).then(setNotes).catch(err => notify(`Couldn't load notes: ${err}`, "error"));
  }, [date, notify]);
  React.useEffect(reload, [reload]);
  React.useEffect(() => { onCount?.(notes.length); }, [notes.length, onCount]);

  // Pull in notes recorded from the widget: on open and whenever the app comes back.
  React.useEffect(() => {
    const pull = () => importWidgetNotes().then(count => { if (count > 0) reload(); }).catch(() => undefined);
    pull();
    if (!Capacitor.isNativePlatform()) return;
    const handle = NativeApp.addListener("appStateChange", state => { if (state.isActive) pull(); });
    return () => { handle.then(h => h.remove()); };
  }, [reload]);

  // Turning notes into text. The speech model is downloaded once, when asked
  // for; after that every note is read by itself, one at a time.
  const [canRead, setCanRead] = React.useState(transcriptionReady);
  const [download, setDownload] = React.useState<number | null>(null);
  const [failed, setFailed] = React.useState<string[]>([]);
  const [readingId, setReadingId] = React.useState<string | null>(null);

  const replaceNote = (next: Recording | null) => {
    if (next) setNotes(prev => prev.map(n => (n.id === next.id ? next : n)));
  };

  const unread = notes.find(n => n.transcript === undefined && !failed.includes(n.id));
  React.useEffect(() => {
    if (!canRead || readingId || !unread || recorder.state !== "idle") return;
    setReadingId(unread.id);
    transcribe(unread.audio, foods.map(f => f.name))
      .then(text => updateRecording(unread.id, () => ({ transcript: text })))
      .then(replaceNote)
      .catch(err => { console.error("Couldn't read a voice note:", err); setFailed(prev => [...prev, unread.id]); })
      .finally(() => setReadingId(null));
  }, [canRead, readingId, unread, recorder.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const turnOnReading = async () => {
    setDownload(0);
    try {
      await prepareTranscription(setDownload);
      setCanRead(true);
    } catch (err) {
      console.error("Speech model download failed:", err);
      notify("The download didn't finish. Check your connection and try again.", "error");
    } finally {
      setDownload(null);
    }
  };

  const addFood = async (note: Recording, heard: QuickPick) => {
    if (!onAddFood || !(await onAddFood(heard))) return false;
    replaceNote(await updateRecording(note.id, current => ({ logged: [...new Set([...(current.logged ?? []), heard.name])] })));
    return true;
  };

  const stopPlayback = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
  };
  React.useEffect(() => stopPlayback, [date]);

  const start = async () => {
    stopPlayback();
    recordingDateRef.current = date;
    try {
      await recorder.start();
    } catch (err) {
      notify(err instanceof Error && err.name === "NotAllowedError"
        ? "Allow microphone access to record."
        : `Couldn't start recording: ${err instanceof Error ? err.message : err}`, "error");
    }
  };

  React.useEffect(() => {
    if (autoStartToken > 0 && recorder.state === "idle") start();
  }, [autoStartToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = async () => {
    const finished = await recorder.stop();
    if (!finished) return;
    const recording: Recording = {
      id: crypto.randomUUID(),
      date: recordingDateRef.current,
      createdAt: new Date().toISOString(),
      ...finished,
    };
    try {
      await saveRecording(recording);
      if (recording.date === date) setNotes(prev => [...prev, recording]);
      else notify(`Saved to ${pretty(recording.date)}`);
    } catch (err) {
      notify(`Couldn't save the recording: ${err}`, "error");
    }
  };

  /** Starts a note from `fraction` of the way in (0 = the beginning). */
  const startPlayback = (note: Recording, fraction = 0) => {
    stopPlayback();
    const url = URL.createObjectURL(note.audio);
    const audio = new Audio(url);
    audioRef.current = audio;
    // Recorded files often carry no duration, so progress uses the one saved.
    const progressOf = () => Math.min(1, (audio.currentTime * 1000) / note.durationMs);
    audio.ontimeupdate = () => setPlaying(prev => (prev?.id === note.id ? { ...prev, progress: progressOf() } : prev));
    audio.onended = () => { URL.revokeObjectURL(url); if (audioRef.current === audio) { audioRef.current = null; setPlaying(null); } };
    if (fraction > 0) audio.currentTime = (fraction * note.durationMs) / 1000;
    audio.play()
      .then(() => setPlaying({ id: note.id, progress: fraction, paused: false }))
      .catch(err => notify(`Couldn't play: ${err}`, "error"));
  };

  /** Play, pause, or resume from where it was paused. */
  const togglePlay = (note: Recording) => {
    const audio = audioRef.current;
    if (playing?.id !== note.id || !audio) return startPlayback(note);
    if (playing.paused) {
      audio.play().then(() => setPlaying(prev => (prev ? { ...prev, paused: false } : prev)));
    } else {
      audio.pause();
      setPlaying(prev => (prev ? { ...prev, paused: true } : prev));
    }
  };

  /** Tapping the waveform jumps to that point, playing or paused. */
  const seek = (note: Recording, event: React.MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const audio = audioRef.current;
    if (playing?.id !== note.id || !audio) return startPlayback(note, fraction);
    audio.currentTime = (fraction * note.durationMs) / 1000;
    setPlaying(prev => (prev ? { ...prev, progress: fraction } : prev));
  };

  const confirmDelete = async () => {
    const note = toDelete;
    setToDelete(null);
    if (!note) return;
    if (playing?.id === note.id) stopPlayback();
    await deleteRecording(note.id);
    setNotes(prev => prev.filter(n => n.id !== note.id));
  };

  const active = recorder.state !== "idle";

  return (
    <div className="space-y-3">
      {!active ? (
        <div className="flex items-center gap-4">
          <button onClick={start} className="shrink-0 w-14 h-14 rounded-full bg-ink flex items-center justify-center active:scale-95 transition" aria-label="Record a voice note">
            <MicIcon className="w-6 h-6 text-bg" />
          </button>
          <div className="min-w-0">
            <p className="text-sm">Voice note</p>
            <p className="text-xs text-mute mt-0.5">Record what you ate now, log it later.</p>
          </div>
        </div>
      ) : (
        <div className="anim-pop">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm">
              <span className={`w-2 h-2 rounded-full bg-over ${recorder.state === "recording" ? "anim-blink" : "opacity-40"}`} />
              {recorder.state === "recording" ? "Recording" : "Paused"}
            </span>
            <span className="text-sm tabular-nums">{clock(recorder.elapsedMs)}</span>
          </div>
          <Waveform peaks={recorder.peaks} live height={52} className="my-4" />
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost" onClick={recorder.state === "recording" ? recorder.pause : recorder.resume}>
              {recorder.state === "recording" ? "Pause" : "Resume"}
            </button>
            <button className="btn-ink" onClick={stop}>Stop</button>
          </div>
        </div>
      )}

      {notes.length > 0 && !canRead && (
        download === null ? (
          <button onClick={turnOnReading} className="w-full rounded-2xl bg-card2 px-4 py-3 text-left active:scale-[0.99] transition">
            <span className="block text-sm">Read notes as text</span>
            <span className="block text-xs text-mute mt-0.5">One {MODEL_SIZE} download, then it works offline.</span>
          </button>
        ) : (
          <div className="rounded-2xl bg-card2 px-4 py-3">
            <p className="text-sm">{download < 1 ? `Downloading… ${Math.round(download * 100)}%` : "Getting ready…"}</p>
            <div className="mt-2 h-1.5 rounded-full bg-bg overflow-hidden">
              <div className="h-full rounded-full bg-good transition-all duration-300" style={{ width: `${download * 100}%` }} />
            </div>
          </div>
        )
      )}

      {notes.length > 0 && (
        <ul className="space-y-2 pt-1">
          {notes.map(note => {
            const active = playing?.id === note.id ? playing : null;
            return (
              <li key={note.id} className="rounded-2xl bg-card2 px-3 py-2.5 space-y-3 anim-slide-in">
                <div className="flex items-center gap-2.5">
                <div className="flex-1 min-w-0 overflow-hidden cursor-pointer" onClick={e => seek(note, e)} role="slider" aria-label="Jump to a point in the recording" aria-valuenow={Math.round((active?.progress ?? 0) * 100)}>
                  <Waveform peaks={note.peaks} bars={26} height={28} progress={active ? active.progress : -1} />
                </div>
                <span className="text-[11px] text-mute tabular-nums shrink-0">
                  {active ? clock(active.progress * note.durationMs) : clock(note.durationMs)}
                </span>
                {active && (
                  <button
                    onClick={stopPlayback}
                    className="shrink-0 w-9 h-9 rounded-full border border-line text-ink flex items-center justify-center active:scale-95 transition anim-pop"
                    aria-label="Stop"
                  >
                    <StopIcon />
                  </button>
                )}
                <button
                  onClick={() => togglePlay(note)}
                  className="shrink-0 w-9 h-9 rounded-full bg-ink text-bg flex items-center justify-center active:scale-95 transition"
                  aria-label={active && !active.paused ? "Pause" : active ? "Resume" : "Play"}
                >
                  {active && !active.paused ? <PauseIcon /> : <PlayIcon />}
                </button>
                <button
                  onClick={() => setToDelete(note)}
                  className="shrink-0 w-9 h-9 rounded-full border border-line text-mute flex items-center justify-center active:scale-95 transition"
                  aria-label="Delete recording"
                >
                  <TrashIcon />
                </button>
                </div>
                {note.transcript !== undefined ? (
                  <div className="px-1 pb-1">
                    <NoteTranscript text={note.transcript} foods={foods} logged={note.logged ?? []} onAdd={onAddFood && (pick => addFood(note, pick))} />
                  </div>
                ) : failed.includes(note.id) ? (
                  <button className="px-1 pb-1 text-xs text-mute underline underline-offset-4" onClick={() => setFailed(prev => prev.filter(id => id !== note.id))}>
                    Couldn't read this one. Try again
                  </button>
                ) : canRead ? (
                  <p className="px-1 pb-1 text-xs text-mute anim-blink">{readingId === note.id ? "Reading…" : "Waiting to be read…"}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete this recording?"
        message={toDelete ? `The ${clock(toDelete.durationMs)} note from ${pretty(toDelete.date)} will be gone for good.` : ""}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
};

export const MicIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </svg>
);

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 ml-0.5" fill="currentColor"><path d="M7 5.5v13l11-6.5z" /></svg>
);
const PauseIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>
);
const StopIcon = () => (
  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
);
const TrashIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);

export default VoiceNotes;
