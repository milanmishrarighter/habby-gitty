import React from "react";
import AnimatedNumber from "./AnimatedNumber";
import { Day } from "../lib/data";
import { MAX_DAILY_MAINTENANCE, Maintenance, maintenanceGap } from "../lib/maintenance";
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
  // Nobody maintains on 6,000+ a day: that's a weekly figure in the daily box.
  if (maintenance.perDay > MAX_DAILY_MAINTENANCE) {
    return (
      <button onClick={onOpenSettings} className="w-full card px-4 py-3 text-left text-xs text-close">
        Maintenance is set to {kcal(maintenance.perDay)} a day, which looks like a weekly figure. Fix it in Settings (per day, e.g. {kcal(maintenance.perDay / 7)}). →
      </button>
    );
  }
  const today = todayIso();
  const cells = [
    { label: date === today ? "Today" : "Day", ...maintenanceGap(days, [date], maintenance.perDay, today) },
    { label: "Week", ...maintenanceGap(days, weekDates.filter(d => d <= date), maintenance.perDay, today) },
    { label: "Month", ...maintenanceGap(days, monthDates.filter(d => d <= date), maintenance.perDay, today) },
  ];

  return (
    <div className="card px-5 py-4 anim-fade-up">
      <p className="label">vs maintenance</p>
      <div className="mt-3 grid grid-cols-3">
        {cells.map(cell => (
          <div key={cell.label}>
            <p className="text-[10px] text-mute uppercase tracking-wider">{cell.label}</p>
            <p className={`text-lg mt-1 tabular-nums ${cell.loggedDays === 0 ? "text-mute" : cell.gap <= 0 ? "text-good" : "text-over"}`}>
              {cell.loggedDays === 0 ? "—" : <AnimatedNumber value={cell.gap} format={n => signedKcal(Math.round(n))} />}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};

export default MaintenanceStrip;
