import React from "react";
import { daysBetween, pretty, shift, todayIso } from "../lib/dates";
import { kcal } from "../lib/format";
import { ForecastPoint, WeighIn } from "../lib/weightModel";
import { WeightInsight } from "../lib/weightInsight";

interface WeightForecastProps {
  insight: WeightInsight;
  onOpenSettings: () => void;
}

const GOOD = "#8be3a8";
const kg = (n: number) => n.toFixed(1);

/**
 * Where your weight should be, as a few simple cards: the number today, a
 * chart of weigh-ins and the expected path, where you'll be by month's end,
 * and how much you burn.
 */
const WeightForecast: React.FC<WeightForecastProps> = ({ insight, onOpenSettings }) => {
  const today = todayIso();
  const [showHow, setShowHow] = React.useState(false);

  const model = insight;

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

  const { weighIns, fit, points, now, burn, rms, until, plan, limitDaily } = model;
  const end = points[points.length - 1];
  const learning = fit.weighInsUsed < 3;

  return (
    <>
      {/* 1. The answer */}
      <div className="card p-5 anim-fade-up">
        <p className="label">Expected weight today</p>
        <div className="mt-3 flex items-end gap-2">
          <span className="text-[44px] leading-none font-light tracking-tight">{kg(now.mean)}</span>
          <span className="text-sm text-mute pb-1">kg</span>
        </div>
        <p className="text-xs text-mute mt-2">The scale will likely show {kg(now.mean - now.sd)} – {kg(now.mean + now.sd)}</p>
      </div>

      {/* 2. The picture */}
      <div className="card p-5 anim-fade-up">
        <div className="flex items-baseline justify-between">
          <p className="label">Weight</p>
          <div className="flex gap-3 text-[10px] text-mute">
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-ink" />weighed</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5" style={{ background: GOOD }} />expected</span>
          </div>
        </div>
        <ForecastChart weighIns={weighIns} points={points} today={today} />
      </div>

      {/* 3. Two numbers */}
      <div className="grid grid-cols-2 gap-4 anim-fade-up">
        <div className="card p-5">
          <p className="label">By {pretty(until, "d MMM")}</p>
          <p className="text-2xl mt-2">{kg(end.mean)} <span className="text-xs text-mute">kg</span></p>
          <p className="text-[10px] text-mute mt-1">{limitDaily ? "eating at your limit" : `at ${kcal(plan)}/day`}</p>
        </div>
        <div className="card p-5">
          <p className="label">You burn</p>
          <p className="text-2xl mt-2">{kcal(burn.burn)}</p>
          <p className="text-[10px] text-mute mt-1">{learning ? "kcal/day · still learning" : "kcal/day · learned"}</p>
        </div>
      </div>

      <button onClick={() => setShowHow(v => !v)} className="text-[11px] text-mute underline underline-offset-4 px-1">
        {showHow ? "Hide how this works" : "How this works"}
      </button>
      {showHow && (
        <div className="card p-5 space-y-2 text-[11px] leading-relaxed text-mute anim-fade-up">
          <p>Your burn starts from a standard formula (height, age, weight, sex). Calories eaten minus burned move the expected weight, 1 kg per 7,700 kcal.</p>
          <p>Each weigh-in teaches it how much you really burn, so it gets better the more you weigh in and log. {fit.weighInsUsed} weigh-ins so far{rms !== null ? `; its guesses have been off by about ±${rms.toFixed(1)} kg` : ""}.</p>
          <p>The green band is where the scale will likely land. It widens the further ahead it looks.</p>
        </div>
      )}
    </>
  );
};

interface ChartProps {
  weighIns: WeighIn[];
  points: ForecastPoint[];
  today: string;
}

/**
 * Weigh-ins as dots, the expected path from the last one through today
 * (solid) and on to the month's end (dashed), inside its likely range.
 */
const ForecastChart: React.FC<ChartProps> = ({ weighIns, points, today }) => {
  const W = 340, H = 210;
  const pad = { top: 18, right: 34, bottom: 22, left: 30 };
  const start = [weighIns[0].date, shift(today, -56)].sort().reverse()[0]; // at most 8 weeks back
  const end = points[points.length - 1].date;
  const inWindow = <T extends { date: string }>(xs: T[]) => xs.filter(x => x.date >= start);
  const shownWeighIns = inWindow(weighIns);

  const values = [
    ...shownWeighIns.map(w => w.weight),
    ...points.flatMap(p => [p.mean - 1.6 * p.sd, p.mean + 1.6 * p.sd]),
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
