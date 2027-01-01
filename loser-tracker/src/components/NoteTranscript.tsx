import React from "react";
import { SavedFood } from "../lib/data";
import { matchFoods } from "../lib/foodMatch";
import { parseCommand } from "../lib/voice";
import { kcal } from "../lib/format";
import FoodPickDialog from "./FoodPickDialog";
import { QuickPick } from "./QuickAddSheet";

interface NoteTranscriptProps {
  text: string;
  foods: SavedFood[];
  /** Foods already added from this note, ticked off. */
  logged: string[];
  /** Adds the food to the day. Missing when the day can't take items. */
  onAdd?: (pick: QuickPick) => Promise<boolean>;
}

/** What a voice note says, with the saved foods it mentions ready to add. */
const NoteTranscript: React.FC<NoteTranscriptProps> = ({ text, foods, logged, onAdd }) => {
  const [pick, setPick] = React.useState<QuickPick | null>(null);
  const matches = React.useMemo(() => matchFoods(text, foods), [text, foods]);
  if (!text) return <p className="text-xs text-mute">Couldn't make out any words.</p>;

  const other = () => {
    const spoken = parseCommand(text);
    const known = spoken && matches.some(m => m.calories === spoken.calories);
    setPick(spoken && !known ? { name: spoken.food, calories: spoken.calories, count: 1 } : { name: "", calories: 0, count: 1 });
  };

  return (
    <div className="space-y-2.5">
      <p className="text-sm leading-relaxed break-words">{text}</p>
      {onAdd && (
        <div className="flex flex-wrap gap-2">
          {matches.map(({ food, count, calories }) => {
            const done = logged.includes(food.name);
            return (
              <button
                key={food.id}
                onClick={() => setPick({ name: food.name, calories, count })}
                className={`rounded-full border px-3 py-1.5 text-xs text-left active:scale-95 transition ${done ? "border-line text-mute" : "bg-ink text-bg border-ink"}`}
              >
                {done && "✓ "}{food.name}{count > 1 && ` ×${count}`} · {calories < 0 ? "−" : ""}{kcal(Math.abs(calories))}
              </button>
            );
          })}
          <button onClick={other} className="rounded-full border border-line px-3 py-1.5 text-xs active:scale-95 transition">+ Other</button>
        </div>
      )}
      {onAdd && <FoodPickDialog pick={pick} onSave={onAdd} onClose={() => setPick(null)} />}
    </div>
  );
};

export default NoteTranscript;
