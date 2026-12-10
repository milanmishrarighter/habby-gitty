import React from "react";
import AnimatedNumber from "../components/AnimatedNumber";
import { Day, dayTotal } from "../lib/data";
import { monthAt, monthIndexOf, standing, Standing, WEEKS_PER_MONTH, DAYS_PER_WEEK } from "../lib/cycles";
import { LoserSettings } from "../lib/settings";
import { PendingFine } from "../lib/fines";
import { kcal, rupees, STANDING_COLOR, STANDING_TEXT } from "../lib/format";
import { pretty, todayIso } from "../lib/dates";
import { MAX_DAILY_MAINTENANCE, Maintenance, maintenanceGap } from "../lib/maintenance";

interface HistoryScreenProps {
  days: Record<string, Day>;
  settings: LoserSettings;
  pending: PendingFine | null;
  onOpenDate: (date: string) => void;
  maintenance: Maintenance | null;
}

const HistoryScreen: React.FC<HistoryScreenProps> = ({ days, settings, pending, onOpenDate, maintenance }) => {
  const today = todayIso();
  const currentIndex = monthIndexOf(settings.cycleStart, today);
  const [index, setIndex] = React.useState(currentIndex);
  const month = monthAt(settings.cycleStart, index);
  const total = month.dates.reduce((sum, d) => sum + dayTotal(days[d]), 0);
  // Months before the start date still show, for the days Habby logged.
  const earliest = Object.keys(days).sort()[0];
  const minIndex = Math.min(0, earliest ? monthIndexOf(settings.cycleStart, earliest) : 0);
  const ledger = Object.values(settings.ledger).sort((a, b) => b.month - a.month);

  // Latest week first; weeks that haven't started yet are left out.
  const weeks = Array.from({ length: WEEKS_PER_MONTH }, (_, w) => ({
    number: w + 1,
    dates: month.dates.slice(w * DAYS_PER_WEEK, (w + 1) * DAYS_PER_WEEK),
  }))
    .filter(week => week.dates[0] <= today)
    .reverse();

  return (
    <div className="px-5 pb-8 space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={() => setIndex(i => i - 1)} disabled={index <= minIndex} className="w-11 h-11 rounded-full bg-card border border-line disabled:opacity-30" aria-label="Previous month">‹</button>
        <div className="text-center">
          <p className="text-base">{index >= 0 ? `Month ${index + 1}` : "Before tracking"}</p>
          <p className="label mt-0.5">{pretty(month.start, "d MMM")} – {pretty(month.end, "d MMM")}</p>
        </div>
        <button onClick={() => setIndex(i => i + 1)} disabled={index >= currentIndex} className="w-11 h-11 rounded-full bg-card border border-line disabled:opacity-30" aria-label="Next month">›</button>
      </div>

      <div key={`m${index}`} className="space-y-4">
        <BudgetCard label="This month" used={total} limit={settings.monthlyLimit} />

        {maintenance && maintenance.perDay <= MAX_DAILY_MAINTENANCE && (() => {
          const gap = maintenanceGap(days, month.dates, maintenance.perDay, today);
          if (gap.loggedDays === 0) return null;
          const under = gap.gap <= 0;
          return (
            <div className="card px-5 py-4 flex items-center justify-between anim-fade-up">
              <div>
                <p className="label">vs maintenance</p>
                <p className="text-xs text-mute mt-1">≈ {under ? "−" : "+"}{Math.abs(gap.kg).toFixed(1)} kg</p>
              </div>
              <p className={`text-2xl ${under ? "text-good" : "text-over"}`}>{under ? "−" : "+"}{kcal(Math.abs(gap.gap))}</p>
            </div>
          );
        })()}

        {weeks.map((week, i) => (
          <WeekCard
            key={week.number}
            number={week.number}
            dates={week.dates}
            days={days}
            limit={settings.weeklyLimit}
            today={today}
            delay={i * 60}
            onOpenDate={onOpenDate}
          />
        ))}
      </div>

      {(pending || ledger.length > 0) && (
        <div className="card p-5 space-y-3">
          <p className="label">Fines</p>
          {pending && (
            <div className="flex justify-between text-sm">
              <span>Month {pending.month + 1}</span>
              <span className="text-close">{rupees(pending.fine)} · recovering</span>
            </div>
          )}
          {ledger.map(entry => (
            <div key={entry.month} className="flex justify-between text-sm">
              <span>Month {entry.month + 1}</span>
              <span className={entry.owed > 0 ? "text-over" : "text-good"}>
                {entry.owed > 0 ? `${rupees(entry.owed)} owed` : "Recovered"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** One number, how much of the limit it is, and what's left. */
const BudgetCard: React.FC<{ label: string; used: number; limit: number }> = ({ label, used, limit }) => {
  const s = standing(used, limit);
  return (
    <div className="card p-5 anim-fade-up">
      <div className="flex items-baseline justify-between">
        <p className="label">{label}</p>
        {limit > 0 && <p className="text-xs text-mute">of {kcal(limit)}</p>}
      </div>
      <p className="text-[34px] leading-none font-light mt-3"><AnimatedNumber value={used} /></p>
      {limit > 0 && (
        <>
          <Bar used={used} limit={limit} standing={s} className="mt-4" />
          <p className={`text-xs mt-2 ${STANDING_TEXT[s]}`}>
            {used > limit ? `${kcal(used - limit)} over` : `${kcal(limit - used)} left`}
          </p>
        </>
      )}
    </div>
  );
};

const Bar: React.FC<{ used: number; limit: number; standing: Standing; className?: string }> = ({ used, limit, standing: s, className }) => (
  <div className={`h-1.5 rounded-full bg-card2 overflow-hidden ${className ?? ""}`}>
    <div
      className="h-full rounded-full transition-all duration-700"
      style={{ width: `${Math.min(100, (used / limit) * 100)}%`, background: STANDING_COLOR[s] }}
    />
  </div>
);

const WeekCard: React.FC<{
  number: number; dates: string[]; days: Record<string, Day>; limit: number; today: string; delay: number;
  onOpenDate: (date: string) => void;
}> = ({ number, dates, days, limit, today, delay, onOpenDate }) => {
  const totals = dates.map(d => dayTotal(days[d]));
  const total = totals.reduce((a, b) => a + b, 0);
  const s = standing(total, limit);
  const scale = Math.max(1, ...totals);
  const isCurrent = dates[0] <= today && today <= dates[dates.length - 1];

  return (
    <div className="card p-5 anim-fade-up" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-baseline justify-between">
        <div>
          <p className="text-sm">Week {number}{isCurrent && <span className="ml-2 label text-good">now</span>}</p>
          <p className="text-[11px] text-mute mt-0.5">{pretty(dates[0], "d MMM")} – {pretty(dates[dates.length - 1], "d MMM")}</p>
        </div>
        <p className={`text-xl ${STANDING_TEXT[s]}`}>{kcal(total)}</p>
      </div>
      {limit > 0 && <Bar used={total} limit={limit} standing={s} className="mt-3" />}

      <div className="mt-4 grid grid-cols-7 gap-2">
        {dates.map((d, i) => {
          const future = d > today;
          return (
            <button key={d} onClick={() => !future && onOpenDate(d)} disabled={future} className="flex flex-col items-center gap-1.5 disabled:opacity-25">
              <div className="w-full h-12 rounded-md bg-card2 flex items-end overflow-hidden">
                <div className="w-full rounded-md bg-ink transition-all duration-700" style={{ height: `${(totals[i] / scale) * 100}%`, opacity: d === today ? 1 : 0.55 }} />
              </div>
              <span className={`text-[10px] ${d === today ? "text-ink" : "text-mute"}`}>{pretty(d, "EEEEE")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default HistoryScreen;
