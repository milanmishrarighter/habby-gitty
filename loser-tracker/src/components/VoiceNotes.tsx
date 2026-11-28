import React from "react";
import Waveform from "./Waveform";
import ConfirmDialog from "./ConfirmDialog";
import { Recording, deleteRecording, importWidgetNotes, recordingsFor, saveRecording } from "../lib/recordings";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useRecorder } from "../lib/useRecorder";
import { pretty } from "../lib/dates";

interface VoiceNotesProps {
  date: string;
  /** Changes whenever recording should start by itself (the home-screen widget). */
  autoStartToken: number;
  notify: (text: string, tone?: "ok" | "error") => void;
}

const clock = (ms: number) => {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * Quick voice notes of what you ate, saved on the phone against the date, to
 * listen back to later and turn into entries.
 */
const VoiceNotes: React.FC<VoiceNotesProps> = ({ date, autoStartToken, notify }) => {
  const recorder = useRecorder();
  const [notes, setNotes] = React.useState<Recording[]>([]);
  const [playing, setPlaying] = React.useState<{ id: string; progress: number } | null>(null);
  const [toDelete, setToDelete] = React.useState<Recording | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  // The date a recording started on, so changing dates mid-recording can't move it.
  const recordingDateRef = React.useRef(date);

  const reload = React.useCallback(() => {
    recordingsFor(date).then(setNotes).catch(err => notify(`Couldn't load notes: ${err}`, "error"));
  }, [date, notify]);
  React.useEffect(reload, [reload]);

  // Pull in notes recorded from the widget: on open and whenever the app comes back.
  React.useEffect(() => {
    const pull = () => importWidgetNotes().then(count => { if (count > 0) reload(); }).catch(() => undefined);
    pull();
    if (!Capacitor.isNativePlatform()) return;
    const handle = NativeApp.addListener("appStateChange", state => { if (state.isActive) pull(); });
    return () => { handle.then(h => h.remove()); };
  }, [reload]);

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

  const togglePlay = (note: Recording) => {
    if (playing?.id === note.id) return stopPlayback();
    stopPlayback();
    const url = URL.createObjectURL(note.audio);
    const audio = new Audio(url);
    audioRef.current = audio;
    // Recorded files often carry no duration, so progress uses the one saved.
    audio.ontimeupdate = () => setPlaying({ id: note.id, progress: Math.min(1, (audio.currentTime * 1000) / note.durationMs) });
    audio.onended = () => { URL.revokeObjectURL(url); setPlaying(null); };
    audio.play().then(() => setPlaying({ id: note.id, progress: 0 })).catch(err => notify(`Couldn't play: ${err}`, "error"));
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
    <div className="card p-4 space-y-3">
      {!active ? (
        <div className="flex items-center gap-4">
          <button onClick={start} className="shrink-0 w-14 h-14 rounded-full bg-ink flex items-center justify-center active:scale-95 transition" aria-label="Record a voice note">
            <MicIcon className="w-6 h-6 text-bg" />
          </button>
          <div className="min-w-0">
            <p className="text-sm">Voice note</p>
            <p className="text-xs text-mute mt-0.5">Record what you ate now, log it later. Kept on this phone only.</p>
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

      {notes.length > 0 && (
        <ul className="space-y-2 pt-1">
          {notes.map(note => {
            const isPlaying = playing?.id === note.id;
            return (
              <li key={note.id} className="flex items-center gap-3 rounded-2xl bg-card2 px-3 py-2.5 anim-slide-in">
                <Waveform peaks={note.peaks} bars={36} height={28} progress={isPlaying ? playing!.progress : -1} className="flex-1 min-w-0" />
                <span className="text-[11px] text-mute tabular-nums shrink-0">{clock(note.durationMs)}</span>
                <button
                  onClick={() => togglePlay(note)}
                  className="shrink-0 w-9 h-9 rounded-full bg-ink text-bg flex items-center justify-center active:scale-95 transition"
                  aria-label={isPlaying ? "Stop playing" : "Play"}
                >
                  {isPlaying ? <StopIcon /> : <PlayIcon />}
                </button>
                <button
                  onClick={() => setToDelete(note)}
                  className="shrink-0 w-9 h-9 rounded-full border border-line text-mute flex items-center justify-center active:scale-95 transition"
                  aria-label="Delete recording"
                >
                  <TrashIcon />
                </button>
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
const StopIcon = () => (
  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
);
const TrashIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);

export default VoiceNotes;
