import React from "react";
import { SavedFood } from "../lib/data";
import { kcal } from "../lib/format";
import { pretty, todayIso } from "../lib/dates";
import { useKeyboard } from "../lib/useKeyboard";
import { useBackToClose } from "../lib/back";

export interface QuickPick {
  name: string;
  calories: number; // per serving
  count: number;    // servings
}

interface QuickAddSheetProps {
  open: boolean;
  date: string;
  foods: SavedFood[];
  /** How many times each food (lower-cased) was logged in the last 15 days. */
  recent: Record<string, number>;
  onAdd: (picks: QuickPick[]) => Promise<boolean>;
  onClose: () => void;
}

/**
 * Tap foods to build up a tray, adjust servings and calories, then add the
 * lot in one go. The usual foods of the last two weeks come first.
 */
const QuickAddSheet: React.FC<QuickAddSheetProps> = ({ open, date, foods, recent, onAdd, onClose }) => {
  const [tray, setTray] = React.useState<QuickPick[]>([]);
  const [query, setQuery] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const keyboard = useKeyboard();
  useBackToClose(open, onClose);

  React.useEffect(() => {
    if (open) { setTray([]); setQuery(""); }
  }, [open]);

  const q = query.trim().toLowerCase();
  const shown = foods.filter(f => !q || f.name.toLowerCase().includes(q));
  const countOf = (name: string) => tray.find(p => p.name === name)?.count ?? 0;

  const pick = (food: SavedFood) =>
    setTray(prev => prev.some(p => p.name === food.name)
      ? prev.map(p => (p.name === food.name ? { ...p, count: p.count + 1 } : p))
      : [...prev, { name: food.name, calories: food.calories, count: 1 }]);
  const update = (name: string, patch: Partial<QuickPick>) =>
    setTray(prev => prev.map(p => (p.name === name ? { ...p, ...patch } : p)).filter(p => p.count > 0));
  const remove = (name: string) => setTray(prev => prev.filter(p => p.name !== name));

  const servings = tray.reduce((s, p) => s + p.count, 0);
  const total = tray.reduce((s, p) => s + p.count * (p.calories || 0), 0);

  const submit = async () => {
    if (tray.some(p => !(p.calories > 0))) return;
    setBusy(true);
    const ok = await onAdd(tray);
    setBusy(false);
    if (ok) onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 anim-fade-up" onClick={onClose}>
      <div
        className="bg-card border-t border-line rounded-t-[28px] max-h-[88vh] flex flex-col anim-pop safe-bottom"
        style={keyboard ? { marginBottom: keyboard } : undefined}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Quick add"
      >
        <div className="px-5 pt-4 pb-3 flex items-center justify-between">
          <div>
            <p className="text-base">Quick add</p>
            <p className="label mt-0.5">{date === todayIso() ? "Today" : pretty(date)}</p>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-full bg-card2 text-xl" aria-label="Close">×</button>
        </div>

        {/* The tray */}
        <div className="px-5">
          {tray.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line py-5 text-center text-xs text-mute">
              Tap foods below to add them here
            </div>
          ) : (
            <ul className="space-y-2 max-h-[32vh] overflow-y-auto no-scrollbar">
              {tray.map(p => (
                <li key={p.name} className="flex items-center gap-2 rounded-2xl bg-card2 pl-4 pr-2 py-2 anim-slide-in">
                  <span className="flex-1 min-w-0 truncate text-sm">{p.name}</span>
                  <input
                    className="w-16 bg-bg border border-line rounded-xl px-2 py-1.5 text-right text-sm outline-none focus:border-ink/50"
                    type="number"
                    inputMode="numeric"
                    value={p.calories || ""}
                    onChange={e => update(p.name, { calories: Math.round(Number(e.target.value)) || 0 })}
                    aria-label={`Calories per serving of ${p.name}`}
                  />
                  <div className="flex items-center rounded-xl border border-line">
                    <button className="w-8 h-8 text-mute" onClick={() => update(p.name, { count: p.count - 1 })} aria-label="One less">−</button>
                    <span className="w-5 text-center text-sm tabular-nums">{p.count}</span>
                    <button className="w-8 h-8 text-mute" onClick={() => update(p.name, { count: p.count + 1 })} aria-label="One more">+</button>
                  </div>
                  <button className="w-8 h-8 rounded-full text-mute active:bg-line" onClick={() => remove(p.name)} aria-label={`Remove ${p.name}`}>×</button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Pick from */}
        <div className="px-5 pt-4">
          <input className="field py-2.5 text-sm" placeholder="Search foods" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 min-h-[120px]">
          {foods.length === 0 ? (
            <p className="text-sm text-mute text-center py-6">No saved foods yet. Foods you add with “Save food for later” show up here.</p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-mute text-center py-6">Nothing matches “{query}”.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {shown.map(food => {
                const inTray = countOf(food.name);
                const usual = recent[food.name.toLowerCase()] || 0;
                return (
                  <button
                    key={food.id}
                    onClick={() => pick(food)}
                    className={`relative rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-95 ${
                      inTray ? "bg-ink text-bg border-ink" : "bg-card2 border-line"
                    }`}
                  >
                    <span className="block text-sm leading-tight">{food.name}</span>
                    <span className={`block text-[10px] mt-0.5 ${inTray ? "text-bg/60" : "text-mute"}`}>
                      {kcal(food.calories)} kcal{usual > 0 ? ` · ${usual}× lately` : ""}
                    </span>
                    {inTray > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-good text-bg text-[11px] flex items-center justify-center anim-pop">
                        {inTray}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 pt-3 pb-2 border-t border-line">
          <button className="btn-ink w-full" onClick={submit} disabled={busy || tray.length === 0 || tray.some(p => !(p.calories > 0))}>
            {busy ? "Adding…" : tray.length === 0 ? "Add" : `Add ${servings} item${servings === 1 ? "" : "s"} · ${kcal(total)} kcal`}
          </button>
        </div>
      </div>
    </div>
  );
};

export default QuickAddSheet;
