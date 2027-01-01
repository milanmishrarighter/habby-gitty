import assert from "node:assert/strict";
import { evaluateFines, monthResult } from "../src/lib/fines";
import { parseCommand, parseNumber } from "../src/lib/voice";
import { monthOf, weekOf, monthIndexOf } from "../src/lib/cycles";
import { bmr, fitModel, forecast, makeIntake, simulate, Profile, WeighIn } from "../src/lib/weightModel";
import { hasSpeech, splitAudio } from "../src/lib/speech";
import { matchFoods } from "../src/lib/foodMatch";
import { shift } from "../src/lib/dates";
import { maintenanceGap, effectiveMaintenance } from "../src/lib/maintenance";

// --- Fines -------------------------------------------------------------------
const limit = 60000;
const rate = 10;
const months = (...totals: number[]) => totals.map((t, i) => monthResult(i, t, limit));

// Over by 500, then 300 under: ₹5,000 fine, ₹3,000 recovered, ₹2,000 owed.
let r = evaluateFines(months(60500, 59700), rate);
assert.deepEqual(r.resolved, [{ month: 0, over: 500, fine: 5000, recovered: 3000, owed: 2000 }]);
assert.equal(r.pending, null);

// Fully recovered.
r = evaluateFines(months(60500, 59000), rate);
assert.equal(r.resolved[0].owed, 0);

// Two bad months in a row: first paid in full, second pending.
r = evaluateFines(months(60500, 61000), rate);
assert.deepEqual(r.resolved, [{ month: 0, over: 500, fine: 5000, recovered: 0, owed: 5000 }]);
assert.deepEqual(r.pending, { month: 1, over: 1000, fine: 10000 });

// Being under never builds a balance for later.
r = evaluateFines(months(50000, 60500, 60000), rate);
assert.deepEqual(r.resolved, [{ month: 1, over: 500, fine: 5000, recovered: 0, owed: 5000 }]);

// Only one month finished and it was over: pending, nothing resolved.
r = evaluateFines(months(60500), rate);
assert.equal(r.resolved.length, 0);
assert.equal(r.pending?.fine, 5000);

// --- Voice -------------------------------------------------------------------
assert.deepEqual(parseCommand("Add 300 calories for dosa"), { calories: 300, food: "Dosa" });
assert.deepEqual(parseCommand("minus 200 calories for a walk"), { calories: -200, food: "Walk" });
assert.deepEqual(parseCommand("add 1,200 calories for chicken biryani."), { calories: 1200, food: "Chicken biryani" });
assert.deepEqual(parseCommand("add three hundred and fifty calories for poha"), { calories: 350, food: "Poha" });
assert.deepEqual(parseCommand("add 450 kcal for paneer roll"), { calories: 450, food: "Paneer roll" });
assert.deepEqual(parseCommand("add 150 for banana"), { calories: 150, food: "Banana" });
assert.deepEqual(parseCommand("plus 90 cal of coffee"), { calories: 90, food: "Coffee" });
assert.equal(parseCommand("what is the weather"), null);
assert.equal(parseCommand("add calories for dosa"), null);
assert.equal(parseNumber("two thousand five hundred"), 2500);
assert.equal(parseNumber("1.5k"), 1500);

// --- Months and weeks ----------------------------------------------------------
const start = "2026-11-30"; // Monday
assert.equal(monthIndexOf(start, "2026-11-30"), 0);
assert.equal(monthIndexOf(start, "2026-12-27"), 0);
assert.equal(monthIndexOf(start, "2026-12-28"), 1);
assert.equal(monthIndexOf(start, "2026-11-29"), -1);
assert.deepEqual([monthOf(start, "2026-12-10").start, monthOf(start, "2026-12-10").end], ["2026-11-30", "2026-12-27"]);
assert.deepEqual([weekOf(start, "2026-12-10").start, weekOf(start, "2026-12-10").end], ["2026-12-07", "2026-12-13"]);

// --- Weight model ----------------------------------------------------------------
const profile: Profile = { heightCm: 178, birthDate: "1994-06-15", sex: "male" };
// Mifflin-St Jeor, man, 90 kg, 178 cm, ~32.5 y: 900 + 1112.5 − 162.5 + 5 = 1855.
assert.ok(Math.abs(bmr(90, profile, "2026-12-15") - 1855) < 2);

// Deterministic pseudo-random noise so the test is repeatable.
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());

const runScenario = (trueCorrection: number, noise: number, logEvery: number) => {
  const start = "2026-09-01";
  const days = 100;
  const eaten = (d: string) => 2100 + ((d.charCodeAt(9) * 37) % 400) - 200; // 1900–2300 a day
  const loggedDates = Array.from({ length: days }, (_, i) => shift(start, i)).filter((_, i) => i % logEvery === 0);
  const truth = simulate(92, start, shift(start, days), d => ({ kcal: eaten(d), sd: 0 }), profile, trueCorrection);
  const weighIns: WeighIn[] = truth.filter((_, i) => i % 3 === 0).map(p => ({ date: p.date, weight: p.weight + noise * gauss() }));
  const raw = (d: string) => (loggedDates.includes(d) ? eaten(d) : null);
  const intake = makeIntake(raw, loggedDates, 2000);
  const today = shift(start, days);
  return { fit: fitModel(weighIns, intake, profile, today), truth, weighIns, intake, today };
};

{
  const { fit } = runScenario(250, 0.5, 1);
  assert.ok(Math.abs(fit.correction - 250) < 90, `correction ${fit.correction}`);
  assert.ok(fit.noiseSd > 0.3 && fit.noiseSd < 0.75, `noise ${fit.noiseSd}`);
  assert.ok(fit.correctionSd < 120, `correction sd ${fit.correctionSd}`);
  // Honest one-step-ahead checks: misses are about the noise size.
  const rms = Math.sqrt(fit.checks.reduce((s, c) => s + (c.actual - c.predicted) ** 2, 0) / fit.checks.length);
  assert.ok(rms < 1, `rms ${rms}`);
}
{
  // Only every other day logged: still close, a bit less sure.
  const { fit } = runScenario(-150, 0.4, 2);
  assert.ok(Math.abs(fit.correction + 150) < 120, `sparse correction ${fit.correction}`);
}
{
  // A single weigh-in: nothing learned, the prior stands.
  const { weighIns, intake, today } = runScenario(0, 0.5, 1);
  const fit = fitModel(weighIns.slice(0, 1), intake, profile, today);
  assert.equal(fit.correction, 0);
  assert.equal(fit.correctionSd, 350);
  // Forecast spread grows the further ahead it looks.
  const f = forecast(intake, profile, fit, weighIns[0].date, shift(weighIns[0].date, 28), 1800);
  assert.ok(f[f.length - 1].sd > f[1].sd);
  // Eating 1800 against a ~2550 burn loses weight.
  assert.ok(f[f.length - 1].mean < f[0].mean);
}
{
  // Forecast from the last weigh-in lands near the true weight today.
  const { fit, truth, weighIns, intake, today } = runScenario(200, 0.3, 1);
  const earlier = fitModel(weighIns.slice(0, -1), intake, profile, today);
  const f = forecast(intake, profile, earlier, today, today, 2000);
  const expected = f[f.length - 1];
  const actual = truth[truth.length - 1].weight;
  assert.ok(Math.abs(expected.mean - actual) < 2.5 * expected.sd, `${expected.mean} vs ${actual} ± ${expected.sd}`);
}

// --- Maintenance --------------------------------------------------------------
{
  const item = (kcal: number) => ({ id: String(kcal), foodName: "x", minCalorie: kcal, maxCalorie: kcal });
  const d = (date: string, ...kcal: number[]) => ({ date, items: kcal.map(item), burned: 0, weight: null, waist: null });
  const days = { "2026-12-07": d("2026-12-07", 1800, 300), "2026-12-08": d("2026-12-08"), "2026-12-09": d("2026-12-09", 2600) };
  const g = maintenanceGap(days, ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"], 2400, "2026-12-09");
  // 2100 + 2600 eaten over 2 logged days against 4800: 100 under. Unlogged and future days don't count.
  assert.equal(g.gap, -100);
  assert.equal(g.loggedDays, 2);
  assert.deepEqual(effectiveMaintenance(0, 2550), { perDay: 2550, source: "learned" });
  assert.deepEqual(effectiveMaintenance(2300, 2550), { perDay: 2300, source: "set" });
  assert.equal(effectiveMaintenance(0, null), null);
}

// --- Foods in a transcript -------------------------------------------------------
// The transcripts are what Whisper really wrote for spoken test phrases.
{
  const foods = Object.entries({
    "Masala dosa": 420, "Filter coffee": 90, "Paneer roll": 520, Roti: 120, "Dal tadka": 250, Rice: 200, Curd: 100,
    Poha: 300, Chai: 90, "Chicken biryani": 780, "Gulab jamun": 150, Dal: 180, "Egg bhurji": 280, Banana: 105, Pizza: 800, Milk: 120,
  }).map(([name, calories]) => ({ name, calories }));
  const found = (said: string) => matchFoods(said, foods).map(m => `${m.count} ${m.food.name}`).join(", ");
  assert.equal(found("I had two mazala dosas and one filter coffee."), "2 Masala dosa, 1 Filter coffee");
  assert.equal(found("I had two Missaladosis and one filter coffee."), "2 Masala dosa, 1 Filter coffee");
  assert.equal(found("Lunch was three rotis, Dal Tatka, some rice and a bowl of curd."), "3 Roti, 1 Dal tadka, 1 Rice, 1 Curd");
  assert.equal(found("Eat Poa and Chai in the morning."), "1 Poha, 1 Chai");
  assert.equal(found("Chicken Biryani and a Golab Jamun after dinner"), "1 Chicken biryani, 1 Gulab jamun");
  assert.equal(found("Lunch was 3 Roti's Dal Terka and Rice."), "3 Roti, 1 Dal tadka, 1 Rice");
  assert.equal(found("Blanche's three-roadies, Dal tadka, some rice, and a bowl of curd."), "3 Roti, 1 Dal tadka, 1 Rice, 1 Curd");
  for (const talk of ["I rode my bike and wrote a long report", "It was a nice day, I had a tall glass of water", "Call mom back about the trip at noon"]) {
    assert.equal(found(talk), "", talk);
  }
  // Calories that were said win over the saved ones, and aren't read as servings.
  assert.deepEqual(matchFoods("Add 300 calories for panier roll.", foods).map(m => [m.food.name, m.count, m.calories]), [["Paneer roll", 1, 300]]);
  // Part of a name is enough; unrelated talk finds nothing.
  assert.equal(matchFoods("one dosa", foods)[0].food.name, "Masala dosa");
  assert.equal(found("Remember to call the office tomorrow about the meeting"), "");
  assert.equal(found(""), "");
}

// --- Speech check and cutting -----------------------------------------------------
{
  const make = (seconds: number, level: (t: number) => number) =>
    Float32Array.from({ length: seconds * 16000 }, (_, i) => level(i / 16000) * Math.sin(i * 0.3) * (0.7 + 0.3 * rand()));
  const talking = (t: number) => (t % 1 < 0.6 ? 0.12 : 0.004); // words with gaps
  assert.equal(hasSpeech(make(3, talking)), true);
  assert.equal(hasSpeech(make(3, () => 0.001)), false); // silence
  assert.equal(hasSpeech(make(3, () => 0.08)), false);  // a steady fan
  const long = make(70, talking);
  const pieces = splitAudio(long);
  assert.equal(pieces.reduce((s, p) => s + p.length, 0), long.length); // nothing lost
  assert.ok(pieces.length === 3 && pieces.every(p => p.length <= 28 * 16000));
  assert.ok((pieces[0].length / 16000) % 1 >= 0.6); // cut in a gap, not a word
}

console.log("All tests passed");
