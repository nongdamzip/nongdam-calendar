import { plus, today } from "./date";
import * as G from "./google";
import { Ann, Entry, Item, annsIn, itemsIn } from "./model";

// Search by name or project tag, a year back and a year on: the app's own entries, anniversaries,
// and the connected calendars (Google searches on its side; the iPhone's are read and filtered here).
export async function find(q: string, cals: G.Cal[], items: Item[], anns: Ann[]): Promise<Entry[]> {
  const n = q.trim().toLowerCase();
  if (!n) return [];
  const now = today(), from = plus(now, -365), to = plus(now, 365);
  const hit = (e: Entry) => `${e.name} ${e.tag} ${e.title}`.toLowerCase().includes(n);
  let all = itemsIn(items, from, to).concat(annsIn(anns, now, to));
  const got = await Promise.allSettled(G.usable(cals).filter((c) => !c.hol).map((c) => G.searchEvents(c, n, from, to)));
  for (const r of got) if (r.status == "fulfilled") all = all.concat(r.value);
  // a series once: its next day (or its last, when all are past)
  const one = new Map<string, Entry>();
  for (const e of all.filter(hit)) {
    const k = e.src + (e.ann ? "a" + e.ann.id : e.mid || e.id), o = one.get(k);
    if (!o || (o.s < now && e.s > o.s) || (e.s >= now && e.s < o.s)) one.set(k, e);
  }
  // what is coming first, then what is past (latest first), then to-dos with no day
  const L = [...one.values()];
  const up = L.filter((e) => e.s && e.s >= now).sort((p, q) => p.s.localeCompare(q.s) || p.st.localeCompare(q.st));
  const past = L.filter((e) => e.s && e.s < now).sort((p, q) => q.s.localeCompare(p.s));
  return [...up, ...past, ...L.filter((e) => !e.s)].slice(0, 100);
}
