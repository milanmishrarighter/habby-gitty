import React from "react";
import { Day, dayTotal } from "../lib/data";
import { LoserSettings } from "../lib/settings";
import { monthOf } from "../lib/cycles";
import { daysBetween, pretty, shift, todayIso } from "../lib/dates";
import { kcal } from "../lib/format";
import {
  ForecastPoint, WeighIn, burnToday, fitModel, forecast, makeIntake, profileComplete, trendLine,
} from "../lib/weightModel";

interface WeightForecastProps {
  days: Record<string, Day>;
  settings: LoserSettings;
  onOpenSettings: () => void;
}

const GOOD = "#8be3a8";
const kg = (n: number) => n.toFixed(1);

/**
 * Where your weight should be, given what you ate since the last weigh-in,
 * with the model's uncertainty, how it has done so far, and where you'll be by
 * the end of the month at your limit.
 */
const WeightForecast: React.FC<WeightForecastProps> = ({ days, settings, onOpenSettings }) => {
  const today = todayIso();
  const profile = { heightCm: settings.heightCm, birthDate: settings.birthDate, sex: settings.sex };
  const [showHow, setShowHow] = React.useState(false);

  const model = React.useMemo(() => {
    if (!profileComplete(profile)) return null;
    const weighIns: WeighIn[] = Object.values(days)
      .filter(d => d.weight !== null && d.date <= today)
      .map(d => ({ date: d.date, weight: d.weight as number }))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (weighIns.length === 0) return { weighIns };

    const loggedDates = Object.values(days).filter(d => d.items.length > 0).map(d => d.date);
    const raw = (date: string) => ((days[date]?.items.length ?? 0) > 0 ? dayTotal(days[date]) : null);
    const limitDaily = settings.weeklyLimit / 7;
    const intake = makeIntake(raw, loggedDates, limitDaily || 2200);
    const fit = fitModel(weighIns, intake, profile, today);

    // The last two weeks' logged average: where you're heading at your current pace.
    const recent = Array.from({ length: 14 }, (_, i) => raw(shift(today, -1 - i))).filter((v): v is number => v !== null);
    const paceDaily = recent.length >= 3 ? recent.reduce((s, v) => s + v, 0) / recent.length : null;

    const monthEnd = shift(monthOf(settings.cycleStart, today).end, 1);
    const until = daysBetween(today, monthEnd) >= 10 ? monthEnd : shift(today, 28);
    const plan = limitDaily || paceDaily || 2200;
    const points = forecast(intake, profile, fit, today, until, plan);
    const pace = paceDaily ? forecast(intake, profile, fit, today, until, paceDaily) : null;
    const now = points.find(p => p.date === today) ?? points[points.length - 1];
    const burn = burnToday(now.mean, profile, fit, today);
    const rms = fit.checks.length >= 3
      ? Math.sqrt(fit.checks.reduce((s, c) => s + (c.actual - c.predicted) ** 2, 0) / fit.checks.length)
      : null;
    return { weighIns, fit, points, pace, now, burn, rms, until, plan, paceDaily, limitDaily };
  }, [days, settings, today]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!model) {
    return (
      <button onClick={onOpenSettings} className="card p-5 w-full text-left anim-fade-up">
        <p className="label">Expected weight</p>
        <p className="text-sm mt-2">Add your height and date of birth in Settings to see where your weight should be. →</p>
      </button>
    );
  }
  if (!("fit" in model) || !model.fit) {
    return (
      <div className="card p-5 anim-fade-up">
        <p className="label">Expected weight</p>
        <p className="text-sm text-mute mt-2">Enter your first weigh-in above and the forecast starts from there.</p>
      </div>
    );
  }

  const { weighIns, fit, points, pace, now, burn, rms, until, plan, paceDaily, limitDaily } = model;
  const last = weighIns[weighIns.length - 1];
  const end = points[points.length - 1];
  const learning = fit.weighInsUsed < 3;

  return (
    <div className="card p-5 anim-fade-up">
      <div className="flex items-baseline justify-between">
        <p className="label">Expected weight</p>
        <p className="text-[10px] text-mute">{fit.weighInsUsed} weigh-in{fit.weighInsUsed === 1 ? "" : "s"}</p>
      </div>

      <div className="mt-3 flex items-end gap-3">
        <span className="text-[44px] leading-none font-light tracking-tight">{kg(now.mean)}</span>
        <span className="text-sm text-mute pb-1">kg today</span>
      </div>
      <p className="text-xs text-mute mt-2">
        Likely between <span className="text-ink">{kg(now.mean - now.sd)}</span> and <span className="text-ink">{kg(now.mean + now.sd)}</span> kg on the scale
        {" "}· last weighed <span className="text-ink">{kg(last.weight)}</span> on {pretty(last.date, "d MMM")}
        {last.date !== today && (
          <span className={now.mean <= last.weight ? "text-good" : "text-over"}>
            {" "}({now.mean <= last.weight ? "−" : "+"}{kg(Math.abs(now.mean - last.weight))} since)
          </span>
        )}
      </p>

      <ForecastChart weighIns={weighIns} points={points} checks={fit.checks} today={today} />

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-mute">
        <Legend swatch={<span className="w-2 h-2 rounded-full bg-ink" />} label="weigh-in" />
        <Legend swatch={<span className="w-3 h-px bg-mute" />} label="trend" />
        <Legend swatch={<span className="w-3 h-0.5" style={{ background: GOOD }} />} label="expected" />
        <Legend swatch={<span className="w-3 h-2 rounded-sm" style={{ background: GOOD, opacity: 0.25 }} />} label="likely range" />
        <Legend swatch={<span className="w-2 h-2 rounded-full border border-mute" />} label="model's guess before weighing" />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Stat
          label="You burn"
          value={`${kcal(burn.burn)}`}
          unit="kcal/day"
          note={learning ? "formula only · learns from 3+ weigh-ins" : `±${kcal(burn.sd)} · ${burn.effectivePal.toFixed(2)}× your BMR of ${kcal(burn.bmr)}`}
        />
        <Stat
          label="Accuracy"
          value={`±${(rms ?? fit.noiseSd).toFixed(2)}`}
          unit="kg"
          note={rms !== null ? `typical miss over ${fit.checks.length} weigh-ins` : "starting guess · tightens as you weigh in"}
        />
      </div>

      <div className="mt-2 rounded-2xl bg-card2 p-4">
        <p className="label">By {pretty(until, "d MMM")}</p>
        <div className="mt-2 flex items-baseline justify-between gap-3 text-sm">
          <span className="text-mute">{limitDaily ? "At your limit" : "At this rate"} <span className="text-[11px]">({kcal(plan)}/day)</span></span>
          <span className="whitespace-nowrap">{kg(end.mean)} <span className="text-mute text-xs">± {kg(end.sd)}</span></span>
        </div>
        {pace && paceDaily && limitDaily ? (
          <div className="mt-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="text-mute">At your recent pace <span className="text-[11px]">({kcal(paceDaily)}/day)</span></span>
            <span className="whitespace-nowrap">{kg(pace[pace.length - 1].mean)} <span className="text-mute text-xs">± {kg(pace[pace.length - 1].sd)}</span></span>
          </div>
        ) : null}
      </div>

      <button onClick={() => setShowHow(v => !v)} className="mt-4 text-[11px] text-mute underline underline-offset-4">
        {showHow ? "Hide how this works" : "How this works"}
      </button>
      {showHow && (
        <div className="mt-2 space-y-2 text-[11px] leading-relaxed text-mute anim-fade-up">
          <p>Your burn starts from the Mifflin-St Jeor formula (height, age, weight, sex) at a lightly active level, recalculated every day as your weight changes. Each day, calories eaten minus burned moves the expected weight by 1 kg per 7,700 kcal.</p>
          <p>Every weigh-in teaches it. Before each one the model makes a guess (the hollow circles), then corrects both its weight and how much you really burn. That correction also soaks up activity and any logging that runs light. Recent weigh-ins count most.</p>
          <p>The shaded band is where a weigh-in would likely land: the scale's day-to-day wobble (learned from your own weigh-ins: ±{kg(fit.noiseSd)} kg), plus doubt about your burn that grows the further ahead it looks. Days with no calories logged are filled with your average and count as less certain.</p>
        </div>
      )}
    </div>
  );
};

const Legend: React.FC<{ swatch: React.ReactNode; label: string }> = ({ swatch, label }) => (
  <span className="flex items-center gap-1.5">{swatch}{label}</span>
);

const Stat: React.FC<{ label: string; value: string; unit: string; note: string }> = ({ label, value, unit, note }) => (
  <div className="rounded-2xl bg-card2 p-4">
    <p className="label">{label}</p>
    <p className="mt-1.5 text-lg">{value} <span className="text-xs text-mute">{unit}</span></p>
    <p className="mt-1 text-[10px] leading-snug text-mute">{note}</p>
  </div>
);

interface ChartProps {
  weighIns: WeighIn[];
  points: ForecastPoint[];
  checks: { date: string; predicted: number; actual: number }[];
  today: string;
}

/**
 * Weigh-ins and their trend on the left, the expected path from the last
 * weigh-in through today (solid) and on to the month's end (dashed) with its
 * likely range, and each of the model's earlier guesses as a hollow circle
 * joined to what the scale actually said.
 */
const ForecastChart: React.FC<ChartProps> = ({ weighIns, points, checks, today }) => {
  const W = 340, H = 210;
  const pad = { top: 18, right: 34, bottom: 22, left: 30 };
  const start = [weighIns[0].date, shift(today, -56)].sort().reverse()[0]; // at most 8 weeks back
  const end = points[points.length - 1].date;
  const inWindow = <T extends { date: string }>(xs: T[]) => xs.filter(x => x.date >= start);
  const shownWeighIns = inWindow(weighIns);
  const shownChecks = inWindow(checks);
  const trend = inWindow(trendLine(weighIns));

  const values = [
    ...shownWeighIns.map(w => w.weight),
    ...points.flatMap(p => [p.mean - 1.6 * p.sd, p.mean + 1.6 * p.sd]),
    ...shownChecks.map(c => c.predicted),
  ];
  let lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < 2) { const mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
  const span = Math.max(1, daysBetween(start, end));
  const x = (date: string) => pad.left + (daysBetween(start, date) / span) * (W - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - lo) / (hi - lo)) * (H - pad.top - pad.bottom);

  const line = (pts: { date: string; v: number }[]) =>
    pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const band = (k: number) =>
    `${line(points.map(p => ({ date: p.date, v: p.mean + k * p.sd })))} ` +
    [...points].reverse().map(p => `L${x(p.date).toFixed(1)},${y(p.mean - k * p.sd).toFixed(1)}`).join(" ") + " Z";

  const pastPath = points.filter(p => !p.future);
  const futurePath = points.filter((p, i) => p.future || points[i + 1]?.future);
  const step = hi - lo > 6 ? 2 : hi - lo > 3 ? 1 : 0.5;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  const last = points[points.length - 1];
  const key = `${weighIns.length}-${points.length}-${last.mean.toFixed(2)}`;

  return (
    <svg key={key} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto my-4" role="img" aria-label="Weight forecast chart">
      {ticks.map(t => (
        <g key={t}>
          <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="#242424" />
          <text x={pad.left - 6} y={y(t) + 3} fill="#6b6b6b" fontSize="8.5" textAnchor="end">{t % 1 ? t.toFixed(1) : t}</text>
        </g>
      ))}

      <path d={band(2)} fill={GOOD} fillOpacity="0.07" className="anim-fade-up" />
      <path d={band(1)} fill={GOOD} fillOpacity="0.16" className="anim-fade-up" />

      {/* Today */}
      <line x1={x(today)} x2={x(today)} y1={pad.top - 6} y2={H - pad.bottom} stroke="#3a3a3a" strokeDasharray="2 3" />
      <text x={x(today)} y={pad.top - 9} fill="#8b8b8b" fontSize="8.5" textAnchor="middle">today</text>

      {/* The model's guesses before each weigh-in, joined to what the scale said */}
      {shownChecks.map(c => (
        <g key={c.date} opacity="0.75">
          <line x1={x(c.date)} x2={x(c.date)} y1={y(c.predicted)} y2={y(c.actual)} stroke="#5a5a5a" />
          <circle cx={x(c.date)} cy={y(c.predicted)} r="2.6" fill="#171717" stroke="#8b8b8b" strokeWidth="1" />
        </g>
      ))}

      {trend.length > 1 && (
        <path d={line(trend.map(t => ({ date: t.date, v: t.weight })))} fill="none" stroke="#6b6b6b" strokeWidth="1" pathLength={1} strokeDasharray={1} strokeDashoffset={1} className="draw-line" />
      )}
      {shownWeighIns.length > 1 && (
        <path d={line(shownWeighIns.map(w => ({ date: w.date, v: w.weight })))} fill="none" stroke="#ececec" strokeOpacity="0.35" strokeWidth="1" />
      )}
      {shownWeighIns.map(w => <circle key={w.date} cx={x(w.date)} cy={y(w.weight)} r="2.8" fill="#ececec" />)}

      {pastPath.length > 1 && (
        <path d={line(pastPath.map(p => ({ date: p.date, v: p.mean })))} fill="none" stroke={GOOD} strokeWidth="1.8" strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1} className="draw-line" />
      )}
      {futurePath.length > 1 && (
        <path d={line(futurePath.map(p => ({ date: p.date, v: p.mean })))} fill="none" stroke={GOOD} strokeWidth="1.5" strokeDasharray="4 4" strokeLinecap="round" className="anim-fade-up" />
      )}
      {(() => {
        const now = points.find(p => p.date === today);
        return now ? <circle cx={x(today)} cy={y(now.mean)} r="4" fill="#0c0c0c" stroke={GOOD} strokeWidth="2" /> : null;
      })()}
      <text x={x(last.date) + 5} y={y(last.mean) + 3} fill={GOOD} fontSize="9">{kg(last.mean)}</text>

      <text x={pad.left} y={H - 6} fill="#6b6b6b" fontSize="8.5">{pretty(start, "d MMM")}</text>
      <text x={W - pad.right} y={H - 6} fill="#6b6b6b" fontSize="8.5" textAnchor="end">{pretty(end, "d MMM")}</text>
    </svg>
  );
};

export default WeightForecast;
