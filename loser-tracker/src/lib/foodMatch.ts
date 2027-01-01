import { parseCommand, parseNumber } from "./voice";

/**
 * Finds saved foods in what was said. Transcripts spell food names by ear
 * ("golab jamun", "panier roll", "dal tatka"), so names are compared by rough
 * sound as well as by spelling.
 */
export interface FoodMatch<T> {
  food: T;
  count: number;    // "two rotis" → 2
  calories: number; // what was said ("300 calories for dosa"), else the saved figure
}

const words = (text: string) =>
  text.toLowerCase().replace(/['’]s\b/g, "s").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

/** A rough sound key: spellings that sound alike in Indian-English food names come out the same. */
export const soundKey = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]/g, "")
    .replace(/ph/g, "f").replace(/(?!^)h/g, "").replace(/ck/g, "k").replace(/oa(?=[a-z])/g, "o")
    .replace(/[cq]/g, "k").replace(/z/g, "s").replace(/w/g, "v")
    .replace(/ee|ea|ie|ei|y/g, "i").replace(/oo|ou/g, "u").replace(/o|au/g, "o").replace(/ah\b/g, "a")
    .replace(/(.)\1+/g, "$1")
    .replace(/s$/, "");

const distance = (a: string, b: string) => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
};
const ratio = (a: string, b: string) => (a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0);

/** 0..1, how alike two names are, by spelling or by sound, whichever is closer. */
export const likeness = (a: string, b: string) => {
  const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
  const ka = soundKey(a), kb = soundKey(b);
  // A soft "t" is often heard as "d": "roadies" for "rotis". Too loose for very short names.
  const soft = (key: string) => key.replace(/d/g, "t");
  return Math.max(ratio(plain(a), plain(b)), ratio(ka, kb), Math.min(ka.length, kb.length) > 3 ? ratio(soft(ka), soft(kb)) : 0);
};

// Short names have to match almost exactly, or "dal" would be found in "had".
const needed = (name: string) => (name.length <= 3 ? 1 : name.length <= 5 ? 0.8 : 0.7);
// Words that describe a food rather than name it: not enough for a match alone.
const VAGUE = new Set(["with", "and", "the", "for", "one", "two", "half", "full", "small", "large", "big", "bowl", "cup",
  "plate", "piece", "pieces", "glass", "slice", "slices", "home", "made", "fresh", "hot", "cold", "plain", "extra", "had", "ate"]);

interface Hit { score: number; at: number; length: number }

/** Where in the transcript a name best fits. */
const findName = (said: string[], name: string): Hit | null => {
  const size = words(name).length;
  let best: Hit | null = null;
  for (let length = 1; length <= size + 1; length++) {
    for (let at = 0; at + length <= said.length; at++) {
      const piece = said.slice(at, at + length);
      if (length === 1 && VAGUE.has(piece[0])) continue;
      // Names get split up ("pan ear"), but not around an "a": "wrote a" isn't a roti.
      if (length > size && piece.some(w => w.length === 1 || VAGUE.has(w))) continue;
      const score = likeness(piece.join(""), name);
      if (!best || score > best.score) best = { score, at, length };
    }
  }
  return best && best.score >= needed(name.replace(/[^a-z0-9]/gi, "")) ? best : null;
};

/** Saved foods that were mentioned, in the order they were said; at most `max`. */
export const matchFoods = <T extends { name: string; calories: number }>(transcript: string, foods: T[], max = 8): FoodMatch<T>[] => {
  const said = words(transcript);
  const spoken = parseCommand(transcript); // "add 300 calories for dosa"
  const hits = foods.flatMap(food => {
    const whole = findName(said, food.name);
    if (whole) return [{ food, ...whole, score: whole.score + 1 }];
    // Otherwise one telling word of the name will do: "dosa" finds "Masala dosa".
    const parts = words(food.name).filter(w => w.length > 2 && !VAGUE.has(w)).map(w => findName(said, w)).filter((h): h is Hit => !!h);
    if (parts.length === 0) return [];
    const best = parts.reduce((a, b) => (b.score > a.score ? b : a));
    return [{ food, ...best, score: best.score * 0.8 }];
  });

  // A food matched by its whole name settles those words: having heard "masala
  // dosa", don't also offer everything else with "masala" in it.
  const settled = hits.filter(h => h.score > 1);
  const overlaps = (a: Hit, b: Hit) => a.at < b.at + b.length && b.at < a.at + a.length;
  return hits
    .filter(h => h.score > 1
      ? !settled.some(o => o !== h && overlaps(o, h) && (o.length > h.length || (o.length === h.length && o.score > h.score + 0.15)))
      : !settled.some(o => overlaps(o, h)))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .sort((a, b) => a.at - b.at || b.score - a.score)
    .map(({ food, at }) => {
      const before = at > 0 ? parseNumber(said[at - 1]) : null;
      const isSpoken = !!spoken && likeness(spoken.food, food.name) >= 0.7;
      return {
        food,
        count: !isSpoken && before && before <= 12 ? before : 1,
        calories: isSpoken ? spoken.calories : food.calories,
      };
    });
};
