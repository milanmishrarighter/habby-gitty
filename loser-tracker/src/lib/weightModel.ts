/**
 * Expected weight from calories eaten, learning from every weigh-in.
 *
 * Energy model
 *   burn(day) = BMR(weight, height, age, sex) × BASE_PAL + correction
 *   weight(next day) = weight + (eaten − burn) / KCAL_PER_KG
 * BMR is Mifflin-St Jeor and is recomputed from the predicted weight every
 * day, so the model slows down as weight drops, as a real body does.
 *
 * Learning (an extended Kalman filter)
 *   The filter tracks two things together: your true weight, and a burn
 *   `correction` (kcal/day) that soaks up everything the formula can't know:
 *   how active you really are, how far off the logged calories run, individual
 *   metabolism. Between weigh-ins it steps the model forward a day at a time,
 *   growing its uncertainty by how unsure each day's calories are (unlogged
 *   days count far more). Each weigh-in pulls both back towards reality. The
 *   correction starts at 0 ± PRIOR_CORRECTION_SD and may drift a little each
 *   day, so recent weigh-ins count most and the model follows changes.
 *
 * Uncertainty
 *   `noiseSd` is how far a single weigh-in strays from your true weight
 *   (water, food in the gut, the scale). It is picked to best explain your
 *   weigh-ins, held near PRIOR_NOISE_KG until there are enough of them. Before
 *   each weigh-in the filter makes a real prediction, so its accuracy is
 *   measured honestly, not fitted after the fact.
 */
import { shift, daysBetween } from "./dates";

export type Sex = "male" | "female";

export interface Profile {
  heightCm: number;
  birthDate: string; // yyyy-MM-dd
  sex: Sex;
}

export interface WeighIn { date: string; weight: number }

/** Calories for a date, or null when nothing was logged. */
export type IntakeFor = (date: string) => number | null;

export const KCAL_PER_KG = 7700;
export const BASE_PAL = 1.375;            // "lightly active" starting point
const PRIOR_CORRECTION_SD = 350;          // kcal/day
const PRIOR_NOISE_KG = 0.6;
const PRIOR_NOISE_WEIGHT = 3;             // how firmly the noise prior holds
const UNLOGGED_DAY_SD = 450;              // kcal: how wrong a filled-in day can be
const LOGGED_DAY_SD = 120;                // kcal: everyday logging slop
const PLANNED_DAY_SD = 300;               // kcal: a future day won't go exactly to plan

export const ageOn = (birthDate: string, date: string) => daysBetween(birthDate, date) / 365.25;

export const bmr = (weight: number, profile: Profile, date: string) =>
  10 * weight + 6.25 * profile.heightCm - 5 * ageOn(profile.birthDate, date) + (profile.sex === "male" ? 5 : -161);

export const profileComplete = (p: Partial<Profile> | null | undefined): p is Profile =>
  !!p && (p.heightCm ?? 0) > 100 && !!p.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate) && (p.sex === "male" || p.sex === "female");

/**
 * Fills days with no log: the average of logged days within a week either
 * side, else of all logged days, else `fallback`. Also returns each day's
 * calorie uncertainty.
 */
export const makeIntake = (raw: IntakeFor, loggedDates: string[], fallback: number) => {
  const logged = loggedDates.map(d => ({ date: d, kcal: raw(d) as number })).filter(d => d.kcal !== null);
  const overall = logged.length ? logged.reduce((s, d) => s + d.kcal, 0) / logged.length : fallback;
  const cache = new Map<string, { kcal: number; sd: number }>();
  return (date: string) => {
    const hit = cache.get(date);
    if (hit) return hit;
    const own = raw(date);
    let value: { kcal: number; sd: number };
    if (own !== null) {
      value = { kcal: own, sd: LOGGED_DAY_SD };
    } else {
      const near = logged.filter(d => Math.abs(daysBetween(d.date, date)) <= 7);
      const kcal = near.length ? near.reduce((s, d) => s + d.kcal, 0) / near.length : overall;
      value = { kcal, sd: UNLOGGED_DAY_SD };
    }
    cache.set(date, value);
    return value;
  };
};

export type FilledIntake = ReturnType<typeof makeIntake>;

/**
 * Runs the model from a known weight on `from` to the morning of `to`
 * (eating on `from` through the day before `to`). Returns the weight each
 * morning, and the summed variance contributed by uncertain calories.
 */
export const simulate = (
  start: number, from: string, to: string, intake: (date: string) => { kcal: number; sd: number },
  profile: Profile, correction: number,
) => {
  const days = Math.max(0, daysBetween(from, to));
  const path: { date: string; weight: number; intakeVar: number }[] = [{ date: from, weight: start, intakeVar: 0 }];
  let weight = start;
  let intakeVar = 0;
  for (let i = 0; i < days; i++) {
    const date = shift(from, i);
    const { kcal, sd } = intake(date);
    const burn = bmr(weight, profile, date) * BASE_PAL + correction;
    weight += (kcal - burn) / KCAL_PER_KG;
    intakeVar += (sd / KCAL_PER_KG) ** 2;
    path.push({ date: shift(from, i + 1), weight, intakeVar });
  }
  return path;
};

/** The model's own guess for a weigh-in, made before it saw it. */
export interface Check {
  date: string;
  predicted: number;
  predictedSd: number;
  actual: number;
}

/** The filter's belief at one moment: weight, burn correction and their covariance. */
interface Belief {
  date: string;
  weight: number;
  correction: number;
  pww: number; // var(weight)
  pwc: number; // cov(weight, correction)
  pcc: number; // var(correction)
}

export interface WeightFit {
  correction: number;   // kcal/day added to the burn
  correctionSd: number;
  noiseSd: number;      // kg, how far one weigh-in strays from the true weight
  checks: Check[];      // one-step-ahead predictions of each weigh-in after the first
  belief: Belief;       // at the last weigh-in
  weighInsUsed: number;
}

// The correction may drift this much per day (random walk), so old weigh-ins
// gradually count less and the model follows changes in routine.
const CORRECTION_DRIFT_PER_DAY = 12;
const NOISE_GRID = Array.from({ length: 40 }, (_, i) => 0.15 * 1.06 ** i); // 0.15 … ~1.4 kg

/** One day forward: eat, burn, update the uncertainty (extended Kalman predict). */
const step = (b: Belief, kcal: number, kcalSd: number, profile: Profile): Belief => {
  const burn = bmr(b.weight, profile, b.date) * BASE_PAL + b.correction;
  const weight = b.weight + (kcal - burn) / KCAL_PER_KG;
  // d(next weight)/d(weight) and d(next weight)/d(correction).
  const fw = 1 - (10 * BASE_PAL) / KCAL_PER_KG;
  const fc = -1 / KCAL_PER_KG;
  return {
    date: shift(b.date, 1),
    weight,
    correction: b.correction,
    pww: fw * fw * b.pww + 2 * fw * fc * b.pwc + fc * fc * b.pcc + (kcalSd / KCAL_PER_KG) ** 2,
    pwc: fw * b.pwc + fc * b.pcc,
    pcc: b.pcc + CORRECTION_DRIFT_PER_DAY ** 2,
  };
};

/** Folds in a weigh-in (Kalman update). Returns the new belief and the surprise. */
const observe = (b: Belief, weight: number, noiseVar: number) => {
  const s = b.pww + noiseVar;
  const kw = b.pww / s;
  const kc = b.pwc / s;
  const innovation = weight - b.weight;
  return {
    belief: {
      ...b,
      weight: b.weight + kw * innovation,
      correction: b.correction + kc * innovation,
      pww: (1 - kw) * b.pww,
      pwc: (1 - kw) * b.pwc,
      pcc: b.pcc - kc * b.pwc,
    },
    innovation,
    s,
  };
};

const runFilter = (weighIns: WeighIn[], intake: FilledIntake, profile: Profile, noiseSd: number) => {
  const noiseVar = noiseSd ** 2;
  let belief: Belief = {
    date: weighIns[0].date, weight: weighIns[0].weight, correction: 0,
    pww: noiseVar, pwc: 0, pcc: PRIOR_CORRECTION_SD ** 2,
  };
  const checks: Check[] = [];
  let logLikelihood = 0;
  for (const w of weighIns.slice(1)) {
    while (belief.date < w.date) {
      const { kcal, sd } = intake(belief.date);
      belief = step(belief, kcal, sd, profile);
    }
    const result = observe(belief, w.weight, noiseVar);
    checks.push({ date: w.date, predicted: belief.weight, predictedSd: Math.sqrt(result.s), actual: w.weight });
    logLikelihood += -0.5 * (Math.log(result.s) + result.innovation ** 2 / result.s);
    belief = result.belief;
  }
  return { belief, checks, logLikelihood };
};

/**
 * Learns the burn correction and weigh-in noise from all weigh-ins (last
 * year). The noise is chosen by likelihood, with a prior around
 * PRIOR_NOISE_KG so a handful of weigh-ins can't talk it into anything wild.
 */
export const fitModel = (weighIns: WeighIn[], intake: FilledIntake, profile: Profile, today: string): WeightFit => {
  const sorted = [...weighIns]
    .filter(w => daysBetween(w.date, today) <= 365)
    .sort((a, b) => a.date.localeCompare(b.date))
    // One weigh-in per date; the last one entered wins.
    .filter((w, i, all) => all[i + 1]?.date !== w.date);
  if (sorted.length === 0) throw new Error("No weigh-ins.");

  let best = { noiseSd: PRIOR_NOISE_KG, score: -Infinity };
  if (sorted.length >= 3) {
    for (const noiseSd of NOISE_GRID) {
      const { logLikelihood } = runFilter(sorted, intake, profile, noiseSd);
      // Log-normal prior: half or double the default is about one sd away.
      const prior = -0.5 * (Math.log(noiseSd / PRIOR_NOISE_KG) / Math.log(2)) ** 2 * PRIOR_NOISE_WEIGHT;
      if (logLikelihood + prior > best.score) best = { noiseSd, score: logLikelihood + prior };
    }
  }
  const { belief, checks } = runFilter(sorted, intake, profile, best.noiseSd);
  return {
    correction: belief.correction,
    correctionSd: Math.sqrt(belief.pcc),
    noiseSd: best.noiseSd,
    checks,
    belief,
    weighInsUsed: sorted.length,
  };
};

export interface ForecastPoint {
  date: string;
  mean: number;
  sd: number;      // where a weigh-in that morning would likely land
  future: boolean; // calories not eaten yet
}

/**
 * Expected weight each morning from the last weigh-in to `until`: on what was
 * logged up to today, then on `plannedDaily` kcal a day.
 */
export const forecast = (
  intake: FilledIntake, profile: Profile, fit: WeightFit,
  today: string, until: string, plannedDaily: number,
): ForecastPoint[] => {
  let belief = fit.belief;
  const points: ForecastPoint[] = [];
  const push = () => points.push({
    date: belief.date,
    mean: belief.weight,
    sd: Math.sqrt(belief.pww + fit.noiseSd ** 2),
    future: belief.date > today,
  });
  push();
  while (belief.date < until) {
    let day = intake(belief.date);
    if (belief.date >= today) {
      // Today counts as planned unless more has already been logged.
      day = belief.date === today && day.sd === LOGGED_DAY_SD && day.kcal > plannedDaily
        ? day
        : { kcal: plannedDaily, sd: PLANNED_DAY_SD };
    }
    belief = step(belief, day.kcal, day.sd, profile);
    push();
  }
  return points;
};

/** Exponentially smoothed weight (10% a day), to see past the daily noise. */
export const trendLine = (weighIns: WeighIn[]): WeighIn[] => {
  const sorted = [...weighIns].sort((a, b) => a.date.localeCompare(b.date));
  const out: WeighIn[] = [];
  let trend = sorted[0]?.weight ?? 0;
  sorted.forEach((w, i) => {
    if (i > 0) {
      const gap = Math.max(1, daysBetween(sorted[i - 1].date, w.date));
      const alpha = 1 - 0.9 ** gap;
      trend += alpha * (w.weight - trend);
    }
    out.push({ date: w.date, weight: trend });
  });
  return out;
};

/** Today's learned burn: BMR at the expected weight × activity + correction. */
export const burnToday = (weight: number, profile: Profile, fit: WeightFit, today: string) => {
  const base = bmr(weight, profile, today);
  const burn = base * BASE_PAL + fit.correction;
  return { burn, bmr: base, effectivePal: burn / base, sd: fit.correctionSd };
};
