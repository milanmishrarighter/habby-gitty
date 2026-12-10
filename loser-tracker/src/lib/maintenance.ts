import { Day, dayTotal } from "./data";
import { KCAL_PER_KG } from "./weightModel";

/** Above this, a "daily" maintenance figure is really a weekly one. */
export const MAX_DAILY_MAINTENANCE = 6000;

export interface Maintenance {
  perDay: number;
  source: "set" | "learned";
}

/** The maintenance figure from Settings, or else the model's learned burn. */
export const effectiveMaintenance = (set: number, learned: number | null): Maintenance | null =>
  set > 0 ? { perDay: set, source: "set" } : learned ? { perDay: learned, source: "learned" } : null;

export interface Gap {
  gap: number;        // eaten − maintenance; negative is a deficit
  loggedDays: number;
  kg: number;         // what the gap is worth in body weight
}

/**
 * How far over (+) or under (−) maintenance the logged days in `dates` are.
 * Days with nothing logged are left out rather than counted as eating 0,
 * which would show a deficit that never happened.
 */
export const maintenanceGap = (days: Record<string, Day>, dates: string[], perDay: number, today: string): Gap => {
  const logged = dates.filter(d => d <= today && (days[d]?.items.length ?? 0) > 0);
  const eaten = logged.reduce((sum, d) => sum + dayTotal(days[d]), 0);
  const gap = eaten - perDay * logged.length;
  return { gap, loggedDays: logged.length, kg: gap / KCAL_PER_KG };
};
