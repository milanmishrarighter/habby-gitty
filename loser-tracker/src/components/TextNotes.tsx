import React from "react";
import { format } from "date-fns";
import ConfirmDialog from "./ConfirmDialog";
import { TextNote, deleteNote, notesFor, saveNote } from "../lib/textNotes";

interface TextNotesProps {
  date: string;
  notify: (text: string, tone?: "ok" | "error") => void;
}

/** A free text box for things to remember, saved on the phone against the date. */
const TextNotes: React.FC<TextNotesProps> = ({ date, notify }) => {
  const [notes, setNotes] = React.useState<TextNote[]>([]);
  const [draft, setDraft] = React.useState("");
  const [editing, setEditing] = React.useState<TextNote | null>(null);
  const [toDelete, setToDelete] = React.useState<TextNote | null>(null);

  React.useEffect(() => {
    setDraft("");
    setEditing(null);
    notesFor(date).then(setNotes).catch(err => notify(`Couldn't load notes: ${err}`, "error"));
  }, [date, notify]);

  const save = async () => {
    const text = draft.trim();
    if (!text) return;
    const note: TextNote = editing
      ? { ...editing, text }
      : { id: crypto.randomUUID(), date, createdAt: new Date().toISOString(), text };
    try {
      await saveNote(note);
      setNotes(prev => (editing ? prev.map(n => (n.id === note.id ? note : n)) : [...prev, note]));
      setDraft("");
      setEditing(null);
    } catch (err) {
      notify(`Couldn't save the note: ${err}`, "error");
    }
  };

  const confirmDelete = async () => {
    const note = toDelete;
    setToDelete(null);
    if (!note) return;
    await deleteNote(note.id);
    setNotes(prev => prev.filter(n => n.id !== note.id));
    if (editing?.id === note.id) { setEditing(null); setDraft(""); }
  };

  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="text-sm">Text note</p>
        <p className="text-[10px] text-mute">kept on this phone only</p>
      </div>
      <textarea
        className="field min-h-[76px] text-sm resize-none"
        placeholder="Type anything to remember…"
        value={draft}
        onChange={e => setDraft(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        {editing && <button className="btn-ghost text-sm" onClick={() => { setEditing(null); setDraft(""); }}>Cancel</button>}
        <button className="btn-ink text-sm px-6" onClick={save} disabled={!draft.trim()}>{editing ? "Update" : "Save"}</button>
      </div>

      {notes.length > 0 && (
        <ul className="space-y-2">
          {notes.map(note => (
            <li
              key={note.id}
              className={`flex items-start gap-3 rounded-2xl bg-card2 px-4 py-3 anim-slide-in ${editing?.id === note.id ? "ring-1 ring-ink/40" : ""}`}
            >
              <button className="flex-1 min-w-0 text-left" onClick={() => { setEditing(note); setDraft(note.text); }}>
                <p className="text-sm whitespace-pre-wrap break-words">{note.text}</p>
                <p className="text-[10px] text-mute mt-1">{format(new Date(note.createdAt), "h:mm a")} · tap to edit</p>
              </button>
              <button
                onClick={() => setToDelete(note)}
                className="shrink-0 w-8 h-8 -mr-1 rounded-full text-mute active:bg-line"
                aria-label="Delete note"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete this note?"
        message="It will be gone for good."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
};

export default TextNotes;
