import React from "react";
import { createPortal } from "react-dom";
import { kcal } from "../lib/format";
import { useKeyboard } from "../lib/useKeyboard";
import { useBackToClose } from "../lib/back";
import { QuickPick } from "./QuickAddSheet";

interface FoodPickDialogProps {
  /** What to start from; null keeps the dialog closed. */
  pick: QuickPick | null;
  onSave: (pick: QuickPick) => Promise<boolean>;
  onClose: () => void;
}

/** Check a food picked from a voice note, fix its name or calories, and add it. */
const FoodPickDialog: React.FC<FoodPickDialogProps> = ({ pick, onSave, onClose }) => {
  const [name, setName] = React.useState("");
  const [calories, setCalories] = React.useState("");
  const [count, setCount] = React.useState(1);
  const [busy, setBusy] = React.useState(false);
  const keyboard = useKeyboard();
  useBackToClose(!!pick, onClose);

  React.useEffect(() => {
    if (!pick) return;
    setName(pick.name);
    setCalories(pick.calories ? String(Math.abs(pick.calories)) : "");
    setCount(pick.count);
  }, [pick]);

  if (!pick) return null;
  // "Minus 200 calories for walk" stays a minus.
  const sign = pick.calories < 0 ? -1 : 1;
  const each = Math.round(Number(calories)) || 0;
  const ready = !!name.trim() && each > 0;

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const ok = await onSave({ name: name.trim(), calories: sign * each, count });
    setBusy(false);
    if (ok) onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 px-5 pb-8 anim-fade-up" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add food"
        className="w-full max-w-sm card p-5 space-y-4 anim-pop"
        style={keyboard ? { marginBottom: keyboard } : undefined}
        onClick={e => e.stopPropagation()}
      >
        <div>
          <p className="label mb-2">Food</p>
          <input className="field" placeholder="What did you eat?" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="label mb-2">{sign < 0 ? "kcal burned" : "kcal each"}</p>
            <input className="field" type="number" inputMode="numeric" placeholder="0" value={calories} onChange={e => setCalories(e.target.value)} aria-label="Calories each" />
          </div>
          <div>
            <p className="label mb-2">Servings</p>
            <div className="flex items-center justify-between rounded-2xl bg-card2 border border-line h-[50px] px-1">
              <button className="w-10 h-10 text-lg text-mute" onClick={() => setCount(c => Math.max(1, c - 1))} aria-label="One less">−</button>
              <span className="tabular-nums">{count}</span>
              <button className="w-10 h-10 text-lg text-mute" onClick={() => setCount(c => c + 1)} aria-label="One more">+</button>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-ink whitespace-nowrap px-3" onClick={save} disabled={!ready || busy}>
            {ready ? `Add ${sign < 0 ? "−" : ""}${kcal(each * count)}` : "Add"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default FoodPickDialog;
