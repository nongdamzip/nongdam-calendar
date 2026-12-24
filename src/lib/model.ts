import { plus, span, today } from "./date";
import { lunarKey, solarKey } from "./lunar";
import { dates, parseR } from "./rrule";

export type Kind = "event" | "range" | "todo" | "ann";
export const KIND: Record<Kind, string> = { event: "일정", range: "구간", todo: "할일", ann: "기념일" };

/** One entry as the calendar draws it: a Google event, an item kept on the phone, a holiday or an anniversary. */
export type Entry = {
  id: string;
  src: "google" | "device" | "ann";
  cal: string; // Google calendar id, "device" or ""
  kind: Kind;
  title: string;
  tag: string;
  name: string;
  todo: boolean;
  done: boolean;
  priv: boolean;
  all: boolean;
  s: string; // first day ("" for an undated to-do)
  f: string; // last day drawn
  re: string; // real end day (for timed events)
  st: string;
  et: string;
  hol: boolean;
  off: boolean; // a public holiday
  locked: boolean;
  link?: string;
  loc?: string; // where
  note?: string; // a note
  hex: string; // our own colour, if any
  colorId?: string;
  rec: boolean; // one day of a repeating series
  mid: string; // the series it belongs to
  orig: string; // its own day in the series
  recur: string[];
  made?: number;
  late?: string; // a to-do not done on its day, shown today: the day it was for
  nth?: number;
  ann?: Ann;
  bday?: boolean; // from Google's birthdays calendar
  alarm?: number | null; // see Item.alarm
};

/** Something kept on the phone: an event, a range or a to-do. */
export type Item = {
  id: string;
  kind: "event" | "range" | "todo";
  name: string;
  tag: string;
  s: string;
  f: string;
  all: boolean;
  st: string;
  et: string;
  priv: boolean;
  color: string;
  rep: string; // RRULE body without "RRULE:"
  done: boolean;
  doneOn: string[];
  skip: string[];
  made: number;
  cal?: string; // a shared calendar's id; none for the person's own
  loc?: string;
  note?: string;
  alarm?: number | null; // a reminder: minutes before it starts (an all-day one: before 9:00 that day); none without
};
export type Ann = { id: string; name: string; m: number; d: number; y: number; lunar: boolean; leap: boolean; color: string };

export const split = (s: string) => {
  const m = String(s).match(/^\s*([☐☑])?\s*(?:\[([^\]]+)\])?\s*([^]*)$/)!;
  return { todo: !!m[1], done: m[1] == "☑", tag: (m[2] || "").trim(), name: m[3].trim() };
};
export const join = (o: { todo?: boolean; done?: boolean; tag: string; name: string }) =>
  (o.todo ? (o.done ? "☑ " : "☐ ") : "") + (o.tag ? `[${o.tag}] ` : "") + o.name;

/** shared calendars this person may only look at (their items are drawn locked) */
export const roCals = new Set<string>();
const base = { hol: false, off: false, locked: false, rec: false, mid: "", recur: [] as string[], hex: "", priv: false, done: false, todo: false };

/** device items between a and z, a repeating one once for each of its days */
export function itemsIn(items: Item[], a: string, z: string): Entry[] {
  return items.flatMap((it) => {
    const len = it.f && it.s ? span(it.s, it.f) : 0;
    const mk = (d: string, rec: boolean): Entry => ({
      ...base,
      id: rec ? it.id + "@" + d : it.id,
      src: "device",
      cal: it.cal ? "sc:" + it.cal : "device",
      locked: !!it.cal && roCals.has(it.cal),
      kind: it.kind,
      title: join({ tag: it.tag, name: it.name }),
      tag: it.tag,
      loc: it.loc || "",
      note: it.note || "",
      name: it.name || (it.tag ? "" : "(제목 없음)"),
      todo: it.kind == "todo",
      done: rec ? it.doneOn.includes(d) : it.done,
      priv: it.priv,
      all: it.kind == "todo" || it.all,
      s: d,
      f: d ? plus(d, len) : "",
      re: d ? plus(d, len) : "",
      st: it.st,
      et: it.et,
      hex: it.color,
      rec,
      mid: rec ? it.id : "",
      orig: d,
      recur: it.rep ? ["RRULE:" + it.rep] : [],
      made: it.made,
      alarm: it.alarm ?? null,
    });
    if (!it.s) return [mk("", false)];
    // a to-do not done on its day moves on with the days until it is done
    const now = today();
    if (it.kind == "todo" && !it.rep && !it.done && it.s < now) return now <= z && now >= a ? [{ ...mk(now, false), late: it.s }] : [];
    if (!it.rep) return it.s <= z && plus(it.s, len) >= a ? [mk(it.s, false)] : [];
    return dates(parseR(["RRULE:" + it.rep], it.s), it.s, z)
      .filter((d) => plus(d, len) >= a && !it.skip.includes(d))
      .map((d) => mk(d, true));
  });
}

export const annOn = (e: Pick<Ann, "m" | "d" | "lunar" | "leap">, y: number) => (e.lunar ? lunarKey(y, e.m, e.d, e.leap) : solarKey(y, e.m, e.d));
export function annsIn(anns: Ann[], a: string, z: string): Entry[] {
  return anns.flatMap((e) => {
    const out: Entry[] = [];
    if (e.m && e.d)
      for (let y = +a.slice(0, 4) - 1; y <= +z.slice(0, 4); y++) {
        const s = annOn(e, y);
        if (s && s >= a && s <= z && (!e.y || y >= e.y))
          out.push({ ...base, id: e.id + "@" + s, src: "ann", cal: "", kind: "ann", title: e.name, tag: "", name: e.name, hol: true, all: true, s, f: s, re: s, st: "", et: "", hex: e.color, orig: s, nth: e.y ? y - e.y : 0, ann: e });
      }
    return out;
  });
}
export const annNote = (e: Entry) => ((e.nth || 0) > 0 ? e.nth + (/생일$/.test(e.name) ? "번째" : "주년") : "기념일");
export const annDay = (e: Entry) => (e.ann?.lunar ? `음력 ${e.ann.leap ? "윤" : ""}${e.ann.m}/${e.ann.d}` : "");

/** order of kinds in a day: anniversaries, events, to-dos, and ranges always last */
export const ORD: Record<Kind, number> = { ann: -1, event: 0, todo: 1, range: 2 };
/** whole-day events come first, those with a time after them */
export const late = (p: Entry, q: Entry) => (p.kind == "event" && q.kind == "event" ? +q.all - +p.all : 0);
