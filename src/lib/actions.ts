import { dow, plus, span } from "./date";
import * as G from "./google";
import { Ann, Entry, Item, join } from "./model";
import { Rule, buildR, dates, first, newR, parseR } from "./rrule";
import { dropAnn, dropItem, getSaved, newId, patchItem, setAlarm, setHue, upsertAnn, upsertItem } from "./store";
import { FROMG, HEX, near } from "./theme";

export type Scope = "one" | "from" | "all";
/** what the edit sheet hands over */
export type Vals = {
  kind: "event" | "range" | "todo" | "ann";
  name: string;
  tag: string;
  s: string;
  f: string;
  all: boolean;
  st: string;
  et: string;
  priv: boolean;
  cal: string; // a Google calendar id or "device"
  color: string;
  R: Rule;
  ann: Omit<Ann, "id" | "name" | "color">;
  alarm: number | null;
  loc?: string;
  note?: string;
};
/** an entry's reminder, in minutes before (null: none) */
export function alarmOf(e: Entry): number | null {
  if (e.src == "device") return e.alarm ?? null;
  if (e.src != "google") return null;
  const a = getSaved().alarms || {}, v = a[e.id] ?? a[e.mid];
  return v == null || v < 0 ? null : v;
}

/** our exact colour for an entry, or "" for the project colour */
export function own(e: Entry) {
  if (e.hol && !e.ann) return "";
  if (e.src != "google") return HEX.test(e.hex) ? e.hex : "";
  const h = getSaved().hues;
  const d = h[e.id] || h[e.mid], g = e.colorId || "";
  // our exact colour holds while Google still has the colour we sent with it; a later change in Google wins
  return d && d.g == g ? (HEX.test(d.hex) ? d.hex : "") : FROMG[g] || "";
}

const itemOf = (x: Entry) => getSaved().items.find((i) => i.id == (x.rec ? x.mid : x.id));
const cals = () => calList;
let calList: G.Cal[] = [];
export const setCals = (c: G.Cal[]) => (calList = c);
const calOf = (id: string) => cals().find((c) => c.id == id)!;

/** the series behind one day of it: its first event and its rule */
export async function seriesOf(x: Entry): Promise<{ m: Entry; o: Rule; k: number; rest: number | null }> {
  let m: Entry | null;
  if (x.src == "device") {
    const it = itemOf(x)!;
    m = { ...x, id: it.id, s: it.s, f: it.f, re: it.f, rec: false, recur: ["RRULE:" + it.rep], done: it.done };
  } else m = await G.getEvent(calOf(x.cal), x.mid);
  if (!m) throw new Error("no series");
  const o = parseR(m.recur, m.s);
  const k = o.f && o.f != "KEEP" ? dates(o, m.s, plus(x.orig, -1)).length : 0;
  const rest = o.f && o.f != "KEEP" && o.e != "never" ? dates(o, m.s, "9999-12-31").length - k : null;
  return { m, o, k, rest };
}

const exLines = (m: Entry) => m.recur.filter((l) => !/^RRULE:/.test(l));

// ---------- writing ----------

/** kept in the app (the person's own or a shared calendar's "sc:<id>"), not in Google */
export const isLocal = (cal: string) => cal == "device" || cal.startsWith("sc:");
// a to-do is kept in the app, unless it goes to a list of Google Tasks or the iPhone's Reminders
const inApp = (V: Vals) => (V.kind == "todo" && !G.isTaskList(V.cal)) || isLocal(V.cal);

function newItem(V: Vals, s = V.s, f = V.f, rep = ""): Item {
  return {
    id: newId(), kind: V.kind == "ann" ? "event" : V.kind, name: V.name, tag: V.tag, s, f: V.kind == "todo" ? s : f,
    all: V.kind == "todo" || V.all, st: V.st, et: V.et, priv: V.priv, color: V.color, rep, done: false, doneOn: [], skip: [], made: Date.now(), alarm: V.alarm,
    ...(V.loc ? { loc: V.loc } : {}), ...(V.note ? { note: V.note } : {}),
    ...(V.cal.startsWith("sc:") ? { cal: V.cal.slice(3) } : {}),
  };
}
function gBody(V: Vals, s: string, f: string, rule: string, extra: string[] = []) {
  const gid = V.color ? near(V.color) : "";
  return {
    summary: join({ todo: V.kind == "todo", tag: V.tag, name: V.name }),
    ...G.when(V.all, s, f, V.st, V.et),
    visibility: V.priv ? "private" : "default",
    ...(V.loc != null ? { location: V.loc } : {}),
    ...(V.note != null ? { description: V.note } : {}),
    colorId: gid || null,
    // other calendars show a range as a plain event of several days; this mark keeps it a range here
    extendedProperties: { private: { nk: V.kind == "range" ? "range" : "event" } },
    ...(rule ? { recurrence: rule == "KEEP" ? extra : ["RRULE:" + rule, ...extra] } : {}),
  };
}
const remember = (id: string | undefined, V: Vals) => {
  if (id) setHue(id, V.color, V.color ? near(V.color) : "");
};

/** a new entry from V; s and f may be moved to the first real day of the rule */
async function create(V: Vals, R: Rule = V.R, keepLines: string[] = []) {
  if (V.kind == "ann") {
    upsertAnn({ id: newId(), name: V.name, color: V.color, ...V.ann });
    return;
  }
  let { s, f } = V;
  const rule = s ? buildR(s, V.all, R) : "";
  if (rule && rule != "KEEP") {
    const by = span(s, first(s, R));
    s = plus(s, by);
    f = plus(f, by);
  }
  if (inApp(V)) {
    upsertItem(newItem(V, s, f, rule == "KEEP" ? "" : rule));
    return;
  }
  const n = await G.insertEvent(V.cal, gBody(V, s, f, rule, keepLines));
  remember(n?.id, V);
  if (n?.id && V.alarm != null) setAlarm(n.id, V.alarm);
}

/** take away what x stands for */
export async function remove(x: Entry, w: Scope = "one") {
  if (x.src == "ann") return dropAnn(x.ann!.id);
  if (x.src == "device" && x.locked) throw new Error("보기 전용 공유 캘린더예요.");
  if (x.src == "device") {
    const it = itemOf(x);
    if (!it) return;
    if (!x.rec || w == "all" || (w == "from" && x.orig <= it.s)) return dropItem(it.id);
    if (w == "one") return patchItem(it.id, { skip: [...it.skip, x.orig] });
    const o = parseR(["RRULE:" + it.rep], it.s);
    return patchItem(it.id, { rep: buildR(it.s, true, { ...o, e: "until", until: plus(x.orig, -1) }), doneOn: it.doneOn.filter((d) => d < x.orig), skip: it.skip.filter((d) => d < x.orig) });
  }
  if (!x.rec || w == "one") return G.deleteEvent(x.cal, x.id);
  if (w == "all") return G.deleteEvent(x.cal, x.mid);
  const { m, o } = await seriesOf(x);
  if (o.f == "KEEP") throw new Error("keep");
  if (x.orig <= m.s) return G.deleteEvent(x.cal, m.id);
  await G.patchEvent(x.cal, m.id, { recurrence: ["RRULE:" + buildR(m.s, m.all, { ...o, e: "until", until: plus(x.orig, -1) }), ...exLines(m)] });
}

export async function toggle(x: Entry) {
  if (x.locked && x.src == "device") return;
  if (x.src == "device") {
    const it = itemOf(x)!;
    if (x.rec) patchItem(it.id, { doneOn: x.done ? it.doneOn.filter((d) => d != x.s) : [...it.doneOn, x.s] });
    // a late to-do is done on the day it is ticked
    else patchItem(it.id, { done: !x.done, ...(x.late && !x.done ? { s: x.s, f: x.s } : {}) });
    return;
  }
  await G.patchEvent(x.cal, x.id, { summary: join({ ...x, done: !x.done }) });
}

/** save the sheet: x is the entry being edited (null for a new one), w the part of a series it applies to */
export async function saveEntry(x: Entry | null, V: Vals, w: Scope = "one", R0 = "") {
  if (!x) return create(V);
  if (x.locked) throw new Error("보기 전용 공유 캘린더예요.");
  const target = V.kind == "ann" ? "ann" : inApp(V) ? "device" : "google";
  // into another calendar (Google's, the person's own or a shared one): made anew there
  const moved = target != x.src || (target != "ann" && V.cal != (x.cal || "device"));

  if (target == "ann" && x.src == "ann") {
    upsertAnn({ id: x.ann!.id, name: V.name, color: V.color, ...V.ann });
    return;
  }
  // into another place: make it there, then take it away here
  if (moved) {
    if (x.rec && w != "one") {
      const { m, o, rest } = await seriesOf(x);
      if (w == "all") {
        const by = span(x.s, V.s);
        await create({ ...V, s: plus(m.s, by), f: plus(m.s, by + span(V.s, V.f)) }, ruleFor(x, V, o, R0, m.s, by), m.recur.filter((l) => !/^RRULE:/.test(l) || o.f == "KEEP"));
      } else await create(V, fromRule(ruleFor(x, V, o, R0, V.s, 0), o, rest));
    } else await create(x.rec ? { ...V, R: newR() } : V);
    return remove(x, w);
  }

  if (x.src == "device") {
    const it = itemOf(x)!;
    const len = span(V.s, V.kind == "todo" ? V.s : V.f);
    const fields = { kind: V.kind as Item["kind"], name: V.name, tag: V.tag, all: V.kind == "todo" || V.all, st: V.st, et: V.et, priv: V.priv, color: V.color, alarm: V.alarm, loc: V.loc || "", note: V.note || "" };
    if (!x.rec) {
      let rule = V.s ? buildR(V.s, fields.all, V.R) : "";
      if (rule == "KEEP") rule = it.rep;
      let s = V.s;
      if (rule) s = first(s, parseR(["RRULE:" + rule], s));
      return patchItem(it.id, { ...fields, s, f: s ? plus(s, len) : "", rep: rule });
    }
    if (w == "one") {
      patchItem(it.id, { skip: [...it.skip, x.orig] });
      return upsertItem({ ...newItem(V, V.s, V.f), done: x.done });
    }
    const { o, rest } = await seriesOf(x);
    if (w == "all" || x.orig <= it.s) {
      const by = span(x.s, V.s), s1 = plus(it.s, by), R = ruleFor(x, V, o, R0, s1, by);
      const rule = buildR(s1, fields.all, R);
      return patchItem(it.id, { ...fields, s: first(s1, R), f: plus(first(s1, R), len), rep: rule == "KEEP" ? it.rep : rule });
    }
    await remove(x, "from");
    const R = fromRule(ruleFor(x, V, o, R0, V.s, 0), o, rest);
    const it2 = newItem(V, V.s, V.f, buildR(V.s, fields.all, R));
    it2.doneOn = it.doneOn.filter((d) => d >= x.orig);
    it2.skip = it.skip.filter((d) => d >= x.orig);
    return upsertItem(it2);
  }

  // Google, same calendar
  const hue = V.color != own(x);
  if (!x.rec || w == "one") {
    const rule = !x.rec && V.s ? buildR(V.s, V.all, V.R) : "";
    const ruleChanged = !x.rec && rule != R0;
    const body: any = { ...gBody(V, V.s, V.f, ""), summary: join({ todo: V.kind == "todo", done: x.done, tag: V.tag, name: V.name }) };
    if (!hue) delete body.colorId;
    if (ruleChanged) body.recurrence = rule ? (rule == "KEEP" ? x.recur : ["RRULE:" + rule, ...x.recur.filter((l) => !/^RRULE:/.test(l))]) : [];
    if (ruleChanged && rule && rule != "KEEP") {
      const by = span(V.s, first(V.s, V.R));
      Object.assign(body, G.when(V.all, plus(V.s, by), plus(V.f, by), V.st, V.et));
    }
    await G.patchEvent(x.cal, x.id, body);
    if (hue) remember(x.id, V);
    if (V.alarm != alarmOf(x)) setAlarm(x.id, V.alarm);
    return;
  }
  const { m, o, rest } = await seriesOf(x);
  if (w == "all" || x.orig <= m.s) {
    const by = span(x.s, V.s), s1 = plus(m.s, by), R = ruleFor(x, V, o, R0, s1, by);
    const rule = buildR(s1, V.all, R);
    const sF = first(s1, R.f == "KEEP" ? newR() : R);
    const body: any = gBody(V, sF, plus(sF, span(V.s, V.f)), rule, rule == "KEEP" ? m.recur : exLines(m));
    if (!hue) delete body.colorId;
    await G.patchEvent(x.cal, m.id, body);
    if (hue) remember(m.id, V);
    if (V.alarm != alarmOf(x)) setAlarm(m.id, V.alarm);
    return;
  }
  if (o.f == "KEEP") throw new Error("keep");
  await remove(x, "from");
  await create(V, fromRule(ruleFor(x, V, o, R0, V.s, 0), o, rest));
}

/** the rule a whole series ends up with: the one picked in the sheet if it was changed there, else the old one moved with the series */
function ruleFor(x: Entry, V: Vals, o: Rule, R0: string, s1: string, by: number): Rule {
  if (buildR(x.s, x.all, V.R) != R0) return V.R;
  const Q = { ...o, d: [...o.d] };
  if (by && Q.f == "WEEKLY" && !Q.auto) Q.d = [...new Set(Q.d.map((i) => (i == dow(x.s) ? dow(V.s) : i)))].sort();
  return Q;
}
/** a rule that counted its days keeps only the days that were left */
const fromRule = (R: Rule, o: Rule, rest: number | null): Rule => (R.e == "count" && o.e == "count" && R.count == o.count && rest != null ? { ...R, count: Math.max(1, rest) } : R);

// ---------- moving, copying ----------

/** what the edit sheet would hand over for e, as it is */
function valsOf(e: Entry): Vals {
  const a = e.ann;
  return {
    kind: e.ann ? "ann" : e.kind,
    name: e.name == "(제목 없음)" ? "" : e.name,
    tag: e.tag,
    s: e.s,
    f: e.kind == "range" || e.all ? e.f : e.re,
    all: e.all,
    st: e.st || "10:00",
    et: e.et || "11:00",
    priv: e.priv,
    cal: e.src == "google" ? e.cal : e.cal || "device",
    color: own(e),
    R: newR(),
    ann: a ? { m: a.m, d: a.d, y: a.y, lunar: a.lunar, leap: a.leap } : { m: 1, d: 1, y: 0, lunar: false, leap: false },
    alarm: alarmOf(e),
    loc: e.loc || "",
    note: e.note || "",
  };
}
const shifted = (e: Entry, to: string): Vals => {
  const V = valsOf(e);
  // a to-do with no day gets one
  if (!e.s) return { ...V, s: to, f: "" };
  const by = span(e.s, to);
  V.s = to;
  V.f = V.f ? plus(V.f, by) : to;
  if (V.kind == "ann") V.ann = { ...V.ann, m: +to.slice(5, 7), d: +to.slice(8), lunar: false, leap: false };
  return V;
};
/** can it be moved by hand: the person's own entries, not holidays nor what they may only look at */
export const movable = (e: Entry) => (!!e.s || (e.todo && e.src == "device")) && !e.locked && !(e.hol && !e.ann) && !(e.ann?.lunar);

/** move e (one day of it, for a series) so that it starts on day to */
export async function moveEntry(e: Entry, to: string) {
  if (!movable(e) || to == e.s) return;
  await saveEntry(e, shifted(e, to), "one", "");
}
/** a copy of e (just that day, for a series) that starts on day to; what may not be changed goes to the person's own calendar */
export async function copyEntry(e: Entry, to: string) {
  const V = shifted(e, to);
  if (e.locked || (e.hol && !e.ann) || (e.src == "google" && !calList.find((c) => c.id == e.cal)?.write)) V.cal = "device";
  if (e.ann?.lunar) V.ann = { ...valsOf(e).ann };
  await saveEntry(null, V);
}
