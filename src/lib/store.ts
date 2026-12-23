import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import type { Ann, Item } from "./model";

/** What the app keeps on the phone. */
export type Saved = {
  items: Item[]; // events, ranges and to-dos kept on the phone
  anns: Ann[];
  hues: Record<string, { hex: string; g: string }>; // our exact colour for a Google event, while Google keeps colour g
  tags: Record<string, number>; // project tag -> colour slot, in the order they were first used
  only: string[]; // the sources picked at the top
  ios: boolean; // the iPhone's own calendars are connected on this device
  iosRem: boolean; // the iPhone's Reminders are connected on this device (apart from its calendars)
  gParts: { cal: boolean; tasks: boolean };
  seenSrc: string[]; // the sources (calendars, lists) met so far here: a new one is shown even when only some are picked // what of the Google account is brought in here: its calendars, its to-do lists (Tasks)
  calLast: string;
  shares: Record<string, string>; // project tag -> share page id
  shareHash: Record<string, string>; // page id -> what was last sent
  widget: string; // id of the widget's feed, "" when there is none
  widgetT: number; // when it was set: the account keeps the newest, so each of its devices keeps the widget up to date
  widgetG: any[]; // the Google part of the widget's feed last sent, kept for when Google is not reachable
  mod: Record<string, number>; // "i:<id>" / "a:<id>" -> when it last changed here, to merge with the other copies
  gone: Record<string, number>; // the same keys -> when it was deleted
  shared: Record<string, Shared>; // shared calendars this account is in, by id
  // the Google account connected last (on any device of the account), "" after disconnecting;
  // rt: its long-lived sign-in (a refresh token), c: the client it was given to ("web": renewed through the proxy), so each device of the account stays connected
  google: { email: string; t: number; rt?: string; c?: string };
  // the calendar a new event goes to ("device": 내 캘린더, "sc:<id>": a shared one, else a Google calendar's id); t: when it was picked, the account keeps the newest
  defCal: { id: string; t: number };
  // reminders on Google's and the iPhone's events, by event id (a series by its id): minutes before, -1 for none
  alarms: Record<string, number>;
  tagUse: Record<string, number>; // project tag -> when it was last put on something here, for the quick picks
  weekMon: boolean; // the month starts its weeks on Monday
  // a project name used again later: from that day on it is a new project with its own colour slot (by start day, oldest first)
  runs: Record<string, { from: string; slot: number }[]>;
  prefs: Prefs; // this device's settings
};
/**
 * theme: system / light / dark; lunar: 0 off, 1 on the 1st and 15th, 2 every day; weekNo: week numbers by the month;
 * sat: Saturday in blue; start: what the app opens on; alarm / alarmAll: a new entry's reminder (-1 none);
 * size: the month's text 0 small 1 normal 2 large; line: lines between the weeks 0 none 1 light 2 dark;
 * badge: the to-dos left today on the app's icon; lock: Face ID to open the app;
 * todoCal: where a new to-do goes ("device" the app, a shared calendar, or a Google Tasks / Reminders list)
 */
export type Prefs = { theme: "auto" | "light" | "dark"; lunar: 0 | 1 | 2; weekNo: boolean; sat: boolean; start: "month" | "todo"; alarm: number; alarmAll: number; size: 0 | 1 | 2; line: 0 | 1 | 2; badge: boolean; lock: boolean; todoCal: string };
export const PREFS: Prefs = { theme: "auto", lunar: 0, weekNo: false, sat: false, start: "month", alarm: -1, alarmAll: -1, size: 1, line: 0, badge: false, lock: false, todoCal: "device" };
/** a shared calendar: who is in it and what each may do */
export type Role = "owner" | "edit" | "view";
export type Shared = { name: string; owner: string; role: Role; people: Record<string, { id: string; role: Role }>; links: Record<string, Role> };
const KEY = "nongdam-calendar/v1";
let state: Saved = { items: [], anns: [], hues: {}, tags: {}, only: [], ios: false, iosRem: false, gParts: { cal: true, tasks: false }, seenSrc: [], calLast: "", shares: {}, shareHash: {}, widget: "", widgetT: 0, widgetG: [], mod: {}, gone: {}, shared: {}, google: { email: "", t: 0 }, defCal: { id: "device", t: 0 }, alarms: {}, tagUse: {}, weekMon: false, runs: {}, prefs: PREFS };
let ready = false;
const subs = new Set<() => void>();

export async function loadSaved() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) { const o = JSON.parse(raw); state = { ...state, ...o, prefs: { ...PREFS, ...o.prefs } }; }
  } catch {}
  ready = true;
  subs.forEach((f) => f());
}
let timer: ReturnType<typeof setTimeout> | undefined;
export function save(change: Partial<Saved> | ((s: Saved) => Partial<Saved>)) {
  state = { ...state, ...(typeof change == "function" ? change(state) : change) };
  subs.forEach((f) => f());
  clearTimeout(timer);
  timer = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {}), 150);
}
export const getSaved = () => state;
/** write now, not in a moment (before the page leaves, for a sign-in) */
export const flush = () => AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
/** remember which Google account is connected, so the account's other devices can connect it too */
export const setGoogle = (email: string, g?: { rt: string; c: string } | null) => {
  const o = state.google;
  if (email == o.email && (g === undefined || (g ? g.rt == o.rt : !o.rt))) return;
  // the same account with no new sign-in keeps the one it has
  const keep = g === undefined && email == o.email && o.rt ? { rt: o.rt, c: o.c } : g?.rt ? g : {};
  save({ google: { email, t: Date.now(), ...keep } });
};
export const useSaved = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  );
export const isReady = () => ready;
/** one setting, read so that only a change of it draws again */
export const usePref = <K extends keyof Prefs>(k: K): Prefs[K] =>
  useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state.prefs[k]);
export const setPref = (p: Partial<Prefs>) => save((s) => ({ prefs: { ...s.prefs, ...p } }));

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** the colour slot of a project tag (pure: tags are registered with ensureTags) */
export const tagIndex = (g: string, day?: string) => {
  const r = day ? (state.runs?.[g] || []).filter((x) => x.from <= day).pop() : (state.runs?.[g] || []).slice(-1)[0];
  return r ? r.slot : state.tags[g] ?? [...g].reduce((n, c) => n + c.charCodeAt(0), 0);
};
/** the colour slot no project has yet */
export const nextSlot = (s: Saved = state) => Math.max(-1, ...Object.values(s.tags), ...Object.values(s.runs || {}).flat().map((r) => r.slot)) + 1;
/** start project g again from day `from`, in a new colour */
export const newRun = (g: string, from: string) =>
  save((s) => ({ runs: { ...s.runs, [g]: [...(s.runs?.[g] || []).filter((r) => r.from != from), { from, slot: nextSlot(s) }].sort((a, b) => (a.from < b.from ? -1 : 1)) } }));
/** give each new project tag the next colour slot, in the order they are first seen */
export const ensureTags = (gs: string[]) => {
  const nw = [...new Set(gs)].filter((g) => g && !(g in state.tags));
  if (!nw.length) return;
  save((s) => {
    const tags = { ...s.tags };
    for (const g of nw) tags[g] = nextSlot({ ...s, tags });
    return { tags };
  });
};

// what changed when: lets the copies of the app (Safari, the home-screen app) merge (see vault in share.ts)
const touch = (s: Saved, keys: string[]) => { const mod = { ...s.mod }; for (const k of keys) mod[k] = Date.now(); return mod; };
const bury = (s: Saved, k: string) => { const mod = { ...s.mod }, gone = { ...s.gone, [k]: Date.now() }; delete mod[k]; return { mod, gone }; };
export const upsertItem = (it: Item) => save((s) => ({ items: s.items.some((x) => x.id == it.id) ? s.items.map((x) => (x.id == it.id ? it : x)) : [...s.items, it], mod: touch(s, ["i:" + it.id]) }));
export const patchItem = (id: string, p: Partial<Item>) => save((s) => ({ items: s.items.map((x) => (x.id == id ? { ...x, ...p } : x)), mod: touch(s, ["i:" + id]) }));
export const dropItem = (id: string) => save((s) => ({ items: s.items.filter((x) => x.id != id), ...bury(s, "i:" + id) }));
export const upsertAnn = (a: Ann) => save((s) => ({ anns: s.anns.some((x) => x.id == a.id) ? s.anns.map((x) => (x.id == a.id ? a : x)) : [...s.anns, a], mod: touch(s, ["a:" + a.id]) }));
export const addAnns = (as: Ann[]) => save((s) => ({ anns: [...s.anns, ...as], mod: touch(s, as.map((a) => "a:" + a.id)) }));
/** the phone contacts' birthdays (ids "ct_…") become exactly these; a colour picked in the app stays */
export const setContactAnns = (next: Ann[]) =>
  save((s) => {
    const was = new Map(s.anns.filter((a) => a.id.startsWith("ct_")).map((a) => [a.id, a]));
    const out = next.map((a) => (was.get(a.id)?.color ? { ...a, color: was.get(a.id)!.color } : a));
    const changed = out.filter((a) => JSON.stringify(a) != JSON.stringify(was.get(a.id))).map((a) => "a:" + a.id);
    const keep = new Set(out.map((a) => a.id));
    let mod = touch(s, changed), gone = s.gone;
    for (const id of was.keys()) if (!keep.has(id)) { const b = bury({ ...s, mod, gone }, "a:" + id); mod = b.mod; gone = b.gone; }
    return { anns: [...s.anns.filter((a) => !a.id.startsWith("ct_")), ...out], mod, gone };
  });
export const dropAnn = (id: string) => save((s) => ({ anns: s.anns.filter((x) => x.id != id), ...bury(s, "a:" + id) }));
export const setHue = (id: string, hex: string, g: string) =>
  save((s) => {
    const h = { ...s.hues };
    if (hex) h[id] = { hex, g };
    else delete h[id];
    return { hues: h };
  });

/** a reminder on a Google or iPhone event (null: none) */
export const setAlarm = (id: string, v: number | null | undefined) => save((s) => ({ alarms: { ...s.alarms, [id]: v == null ? -1 : v } }));
