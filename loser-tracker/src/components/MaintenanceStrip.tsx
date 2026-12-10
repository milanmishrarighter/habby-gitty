import React from "react";
import AnimatedNumber from "./AnimatedNumber";
import { Day } from "../lib/data";
import { Maintenance, maintenanceGap } from "../lib/maintenance";
import { kcal } from "../lib/format";
import { todayIso } from "../lib/dates";

interface MaintenanceStripProps {
  maintenance: Maintenance | null;
  days: Record<string, Day>;
  date: string;
  weekDates: string[];
  monthDates: string[];
  onOpenSettings: () => void;
}

const signedKcal = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${kcal(Math.abs(n))}`;

/** Today, this week and this month against maintenance: under is green, over is red. */
const MaintenanceStrip: React.FC<MaintenanceStripProps> = ({ maintenance, days, date, weekDates, monthDates, onOpenSettings }) => {
  if (!maintenance) {
    return (
      <button onClick={onOpenSettings} className="w-full card px-4 py-3 text-left text-xs text-mute">
        Set your maintenance calories in Settings to see how far under or over you are. →
      </button>
    );
  }
  const today = todayIso();
  const cells = [
    { label: date === today ? "Today" : "Day", ...maintenanceGap(days, [date], maintenance.perDay, today), soFar: date === today },
    { label: "Week", ...maintenanceGap(days, weekDates.filter(d => d <= date || date === today), maintenance.perDay, today), soFar: false },
    { label: "Month", ...maintenanceGap(days, monthDates.filter(d => d <= date || date === today), maintenance.perDay, today), soFar: false },
  ];

  return (
    <div className="card px-4 py-3.5 anim-fade-up">
      <div className="flex items-baseline justify-between">
        <p className="label">vs maintenance</p>
        <p className="text-[10px] text-mute">
          {kcal(maintenance.perDay)}/day{maintenance.source === "learned" ? " · learned" : ""}
        </p>
      </div>
      <div className="mt-2.5 grid grid-cols-3 divide-x divide-line">
        {cells.map(cell => {
          const tone = cell.loggedDays === 0 ? "text-mute" : cell.gap <= 0 ? "text-good" : "text-over";
          return (
            <div key={cell.label} className="px-2 first:pl-0 last:pr-0">
              <p className="text-[10px] text-mute uppercase tracking-wider">{cell.label}</p>
              <p className={`text-base mt-0.5 tabular-nums ${tone}`}>
                {cell.loggedDays === 0 ? "—" : <AnimatedNumber value={cell.gap} format={n => signedKcal(Math.round(n))} />}
              </p>
              <p className="text-[9px] text-mute mt-0.5">
                {cell.loggedDays === 0
                  ? "nothing logged"
                  : cell.label === "Today" || cell.label === "Day"
                    ? (cell.soFar ? "so far" : cell.gap <= 0 ? "under" : "over")
                    : `${cell.loggedDays}d · ${cell.kg <= 0 ? "−" : "+"}${Math.abs(cell.kg).toFixed(2)} kg`}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MaintenanceStrip;
