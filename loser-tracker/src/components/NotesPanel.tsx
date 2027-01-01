import React from "react";
import VoiceNotes from "./VoiceNotes";
import TextNotes from "./TextNotes";
import PhotoNotes from "./PhotoNotes";
import { QuickPick } from "./QuickAddSheet";
import { SavedFood } from "../lib/data";

interface NotesPanelProps {
  date: string;
  recordToken: number;
  notify: (text: string, tone?: "ok" | "error") => void;
  foods: SavedFood[];
  onAddFood?: (pick: QuickPick) => Promise<boolean>;
}

/**
 * Voice, text and photo notes for the day in one panel, collapsed by default.
 * The sections stay mounted while it's closed, so notes from the widgets are
 * still brought in and counted on the header.
 */
const NotesPanel: React.FC<NotesPanelProps> = ({ date, recordToken, notify, foods, onAddFood }) => {
  const [open, setOpen] = React.useState(false);
  const [voice, setVoice] = React.useState(0);
  const [text, setText] = React.useState(0);
  const [photos, setPhotos] = React.useState(0);

  // A recording started from outside (the old widget link) needs to be seen.
  React.useEffect(() => { if (recordToken > 0) setOpen(true); }, [recordToken]);

  const counts = [
    voice && `${voice} voice`,
    text && `${text} text`,
    photos && `${photos} photo${photos === 1 ? "" : "s"}`,
  ].filter(Boolean);

  return (
    <div className="card overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left"
        aria-expanded={open}
      >
        <span className="min-w-0">
          <span className="block text-sm">Notes</span>
          <span className={`block text-xs mt-0.5 truncate ${counts.length ? "text-good" : "text-mute"}`}>
            {counts.length ? counts.join(" · ") : "Voice, text and photos · kept on this phone"}
          </span>
        </span>
        <span className={`shrink-0 text-mute transition-transform duration-300 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      <div className={open ? "px-4 pb-4 space-y-4 anim-fade-up" : "hidden"}>
        <VoiceNotes date={date} autoStartToken={recordToken} notify={notify} onCount={setVoice} foods={foods} onAddFood={onAddFood} />
        <div className="h-px bg-line" />
        <TextNotes date={date} notify={notify} onCount={setText} />
        <div className="h-px bg-line" />
        <PhotoNotes date={date} notify={notify} onCount={setPhotos} />
      </div>
    </div>
  );
};

export default NotesPanel;
