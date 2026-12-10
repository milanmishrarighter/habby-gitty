import { Day, dayTotal } from "./data";
import { LoserSettings } from "./settings";
import { monthOf } from "./cycles";
import { daysBetween, shift } from "./dates";
import { WeighIn, burnToday, fitModel, forecast, makeIntake, profileComplete } from "./weightModel";

/**
 * Everything the Body tab shows about weight, worked out once from the logs:
 * null without a height and date of birth, just the weigh-ins before the
 * first one exists, otherwise the fitted model and its forecasts.
 */
export const computeWeightInsight = (days: Record<string, Day>, settings: LoserSettings, today: string) => {
  const profile = { heightCm: settings.heightCm, birthDate: settings.birthDate, sex: settings.sex };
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
};

export type WeightInsight = ReturnType<typeof computeWeightInsight>;

/** The learned daily burn, when the model has one. */
export const learnedBurn = (insight: WeightInsight): number | null =>
  insight && "burn" in insight && insight.burn ? Math.round(insight.burn.burn) : null;
