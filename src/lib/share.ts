import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { addMonths, plus, today } from "./date";
import * as G from "./google";
import { Entry, annNote, annsIn, itemsIn } from "./model";
import { Saved, getSaved, save, tagIndex } from "./store";
import { own, toggle } from "./actions";

// A project's share page: the app writes the project's schedule to Firestore,
// the page at <SITE>/p/?id=<id> reads it (see public/p and README).
const FB = { key: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "", project: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || "" };
export const shareReady = () => !!(FB.key && FB.project);
// the site the web version and the share pages live on (GitHub Pages)
export const SITE = (process.env.EXPO_PUBLIC_SITE_URL || "https://nongdamzip.github.io/nongdam-calendar").replace(/\/$/, "");
export const pageUrl = (id: string) => `${SITE}/p/?id=${id}`;

// ---- an anonymous Firebase account that owns this phone's pages ----
type Who = { uid: string; id: string; refresh: string; exp: number };
const WK = "firebase-owner";
const kv = {
  get: async (k: string) => (Platform.OS == "web" ? globalThis.localStorage?.getItem(k) ?? null : SecureStore.getItemAsync(k)),
  set: async (k: string, v: string) => (Platform.OS == "web" ? globalThis.localStorage?.setItem(k, v) : SecureStore.setItemAsync(k, v)),
};
let who: Who | null = null;
async function post(url: string, body: any) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || "firebase " + r.status);
  return j;
}
async function token() {
  if (!who) {
    const raw = await kv.get(WK);
    who = raw ? JSON.parse(raw) : null;
  }
  if (who && Date.now() < who.exp) return who;
  if (who?.refresh) {
    const r = await post(`https://securetoken.googleapis.com/v1/token?key=${FB.key}`, { grant_type: "refresh_token", refresh_token: who.refresh });
    who = { uid: r.user_id, id: r.id_token, refresh: r.refresh_token, exp: Date.now() + (+r.expires_in - 120) * 1000 };
  } else {
    const r = await post(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FB.key}`, { returnSecureToken: true });
    who = { uid: r.localId, id: r.idToken, refresh: r.refreshToken, exp: Date.now() + (+r.expiresIn - 120) * 1000 };
  }
  await kv.set(WK, JSON.stringify(who));
  return who;
}
const docUrl = (id: string) => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/shares/${id}`;
async function putDoc(id: string, json: string) {
  const w = await token();
  const r = await fetch(docUrl(id), {
    method: "PATCH",
    headers: { Authorization: `Bearer ${w.id}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { owner: { stringValue: w.uid }, json: { stringValue: json } } }),
  });
  if (!r.ok) throw new Error("공유 페이지를 올리지 못했어 (" + r.status + ").");
}
async function dropDoc(id: string) {
  const w = await token();
  const r = await fetch(docUrl(id), { method: "DELETE", headers: { Authorization: `Bearer ${w.id}` } });
  if (!r.ok && r.status != 404) throw new Error("공유 페이지를 지우지 못했어 (" + r.status + ").");
}

// ---- what the page shows ----
export type PageEvent = { n: string; s: string; f: string; t: string; c?: string; k?: string };
export type Page = { project: string; slot: number; updated: string; from: string; holidays: Record<string, string>; events: PageEvent[] };

/** the project's schedule from the start of this month to a year on, without private entries and finished to-dos */
export async function buildPage(tag: string, cals: G.Cal[]): Promise<Page> {
  const from = today().slice(0, 7) + "-01", to = addMonths(from, 12);
  let gl: Entry[] = [];
  if (G.signedIn() && cals.length) gl = (await Promise.all(cals.map((c) => G.listEvents(c, from, to)))).flat();
  const mine = itemsIn(getSaved().items, from, plus(to, -1)).filter((e) => e.s);
  const holidays: Record<string, string> = {};
  for (const e of gl) if (e.hol && e.off) holidays[e.s] = e.name;
  const events = gl
    .filter((e) => !e.hol)
    .concat(mine)
    .filter((e) => e.tag == tag && !e.priv && !(e.todo && e.done))
    .map((e): PageEvent => {
      const h = own(e);
      const dark = h && (() => { const [R, g, B] = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16)); return R * 0.3 + g * 0.59 + B * 0.11 < 135; })();
      return { n: (e.todo ? "☐ " : "") + e.name, s: e.s, f: e.f, t: e.all ? "" : `${e.st}–${e.et}`, ...(h ? { c: h, k: dark ? "#ffffff" : "#1d1d1b" } : {}) };
    })
    .sort((p, q) => p.s.localeCompare(q.s) || (p.t || "").localeCompare(q.t || ""));
  return { project: tag, slot: tagIndex(tag) % 6, updated: today(), from, holidays, events };
}

const hash = (p: Page) => JSON.stringify({ ...p, updated: "" });

/** make a page for a project (or keep its old one) and put its schedule there */
export async function openPage(tag: string, cals: G.Cal[]) {
  let id = getSaved().shares[tag];
  if (!id) {
    id = [...Crypto.getRandomBytes(12)].map((b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
  }
  const p = await buildPage(tag, cals);
  await putDoc(id, JSON.stringify(p));
  save((s) => ({ shares: { ...s.shares, [tag]: id! }, shareHash: { ...s.shareHash, [id!]: hash(p) } }));
  return pageUrl(id);
}
export async function closePage(tag: string) {
  const id = getSaved().shares[tag];
  if (!id) return;
  await dropDoc(id);
  save((s) => {
    const shares = { ...s.shares }, shareHash = { ...s.shareHash };
    delete shares[tag];
    delete shareHash[id];
    return { shares, shareHash };
  });
}

// ---- the widget's feed ----
// The next two months as the app sees them (Google events, to-dos, ranges, events kept on the
// phone, anniversaries), for the Claude widget on the Home Screen. The app sends it whenever it
// runs; when Google cannot be reached it keeps the Google part it sent last.
// Like a share page it is read by anyone who has its code, so the code is long and random.
export type FeedItem = { k: string; n: string; t: string; s: string; f: string; st: string; et: string; d?: 1; p?: 1; note?: string; g?: 1; h?: 1; b?: 1; c?: string; i?: string };
export type Feed = { v: 1; updated: string; from: string; to: string; items: FeedItem[]; slots: Record<string, number> };
const newCode = () => [...Crypto.getRandomBytes(16)].map((b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
/** the name a to-do's tick goes by in checks/<widget code>: the widget writes it, the app reads it */
const checkKey = (e: Entry) => "c_" + [e.src, e.cal, e.id, e.s].join("|").replace(/[^A-Za-z0-9_]/g, "_");
const asFeed = (e: Entry): FeedItem => {
  const h = own(e);
  return {
    ...(e.kind == "todo" ? { i: checkKey(e) } : {}),
    k: e.kind, n: e.name, t: e.tag, s: e.s, f: e.f, st: e.all ? "" : e.st, et: e.all ? "" : e.et,
    ...(e.done ? { d: 1 as const } : {}), ...(e.priv ? { p: 1 as const } : {}), ...(e.kind == "ann" ? { note: annNote(e) } : {}),
    ...(e.src == "google" ? { g: 1 as const } : {}), ...(e.hol ? { h: 1 as const } : {}), ...(e.bday ? { b: 1 as const } : {}), ...(h ? { c: h } : {}),
  };
};
export async function buildFeed(cals: G.Cal[]): Promise<Feed> {
  // last month, this month and the next two: the months the widget's < > can show
  const first = today().slice(0, 8) + "01", from = addMonths(first, -1), to = plus(addMonths(first, 3), -1), sv = getSaved();
  let g: FeedItem[] = sv.widgetG.filter((x: FeedItem) => (x.f || x.s) >= from);
  if (G.signedIn() && cals.length) {
    try {
      const gl = (await Promise.all(cals.map((c) => G.listEvents(c, from, plus(to, 1))))).flat();
      g = gl.filter((e) => !e.hol || e.off || e.bday).map(asFeed);
      save({ widgetG: g });
    } catch {}
  }
  const items = itemsIn(sv.items, from, to)
    .filter((e) => !(e.todo && e.done && e.s && e.s < today()))
    .concat(annsIn(sv.anns, from, to))
    .map(asFeed)
    .concat(g)
    .sort((p, q) => (p.s || "9").localeCompare(q.s || "9") || p.st.localeCompare(q.st));
  // each project's colour slot, as the month shows it
  const slots = Object.fromEntries([...new Set(items.map((x) => x.t).filter(Boolean))].map((t) => [t, tagIndex(t) % 6]));
  return { v: 1, updated: today(), from, to, items, slots };
}
const feedHash = (f: Feed) => JSON.stringify(f.items) + JSON.stringify(f.slots) + f.from;
/** make the widget's feed (or keep the old one), fill it, and give back its code */
export async function openWidget(cals: G.Cal[]) {
  const id = getSaved().widget || newCode();
  const f = await buildFeed(cals);
  await putDoc(id, JSON.stringify(f));
  save((s) => ({ widget: id, shareHash: { ...s.shareHash, [id]: feedHash(f) } }));
  return id;
}
export async function closeWidget() {
  const id = getSaved().widget;
  if (!id) return;
  await dropDoc(id);
  save((s) => { const shareHash = { ...s.shareHash }; delete shareHash[id]; return { widget: "", shareHash }; });
}

// ---- keeping pages up to date ----
let timer: ReturnType<typeof setTimeout> | undefined, running = false, again = false, calsNow: G.Cal[] = [];
// pages written since the app opened: the first time, write even if nothing changed here, in case another copy wrote over it
const sent = new Set<string>();
/** what the last sync did, shown in the widget panel: when the widget was sent, and what went wrong */
export const syncInfo = { build: "6", sent: "", vault: "", err: "" };
const hhmm = () => new Date().toTimeString().slice(0, 5);
/** send the widget and the pages now, even if nothing changed */
export async function pushNow(cals?: G.Cal[]) {
  if (cals) calsNow = cals;
  sent.clear();
  await syncNow();
}

// ---- what is kept on the phone, shared between its copies ----
// On an iPhone the home-screen app and Safari keep separate copies (a widget's link opens Safari).
// Both use the same Firebase account, so each puts its copy in vault/<account> and takes in the other's.
type Vault = Pick<Saved, "items" | "anns" | "hues" | "tags" | "mod" | "gone">;
const vaultUrl = (uid: string) => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/vault/${uid}`;
function merge(a: Vault, b: Vault): Vault {
  const gone: Record<string, number> = {}, old = Date.now() - 90 * 864e5;
  for (const [k, t] of [...Object.entries(b.gone || {}), ...Object.entries(a.gone || {})]) if (t > old && t > (gone[k] ?? 0)) gone[k] = t;
  const mod: Record<string, number> = {};
  const pick = <T extends { id: string }>(p: string, xa: T[], xb: T[]) => {
    const out = new Map<string, T>();
    for (const [x, m] of [[xb, b.mod], [xa, a.mod]] as [T[], Record<string, number>][])
      for (const it of x || []) {
        const k = p + it.id, t = m?.[k] ?? 0;
        if (out.has(it.id) && (mod[k] ?? 0) > t) continue;
        out.set(it.id, it);
        if (t) mod[k] = t; else delete mod[k];
      }
    return [...out.values()].filter((it) => !(gone[p + it.id] && gone[p + it.id] >= (mod[p + it.id] ?? 0)));
  };
  const items = pick("i:", a.items, b.items), anns = pick("a:", a.anns, b.anns);
  for (const k of Object.keys(mod)) if (gone[k] && gone[k] >= mod[k]) delete mod[k];
  return { items, anns, hues: { ...b.hues, ...a.hues }, tags: { ...b.tags, ...a.tags }, mod, gone };
}
const vaultOf = (s: Vault): Vault => ({ items: s.items, anns: s.anns, hues: s.hues, tags: s.tags, mod: s.mod, gone: s.gone });
let vaultSent = "";
async function syncVault() {
  const w = await token(), url = vaultUrl(w.uid), auth = { Authorization: `Bearer ${w.id}` };
  const r = await fetch(url, { headers: auth });
  if (!r.ok && r.status != 404) throw new Error("vault " + r.status);
  const raw = r.ok ? (await r.json())?.fields?.json?.stringValue : "";
  const there: Vault = raw ? JSON.parse(raw) : { items: [], anns: [], hues: {}, tags: {}, mod: {}, gone: {} };
  const here = vaultOf(getSaved()), m = merge(here, there), mj = JSON.stringify(m);
  if (mj != JSON.stringify(merge(here, here))) save(m);
  if (raw && mj == JSON.stringify(merge(there, there))) return;
  if (mj == vaultSent && raw) return;
  const p = await fetch(url, { method: "PATCH", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ fields: { json: { stringValue: mj } } }) });
  if (p.ok) vaultSent = mj;
}
/** bring every page up to date a moment from now; changes that come close together go out once */
export function syncSoon(cals?: G.Cal[], wait = 1500) {
  if (cals) calsNow = cals;
  if (!shareReady()) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, wait);
}
// ---- to-dos ticked on the widget ----
// The widget writes checks/<its code> (field: the to-do's key, value "1" done or "0" not); the app does what they say, then empties it.
let afterChecks = () => {};
export const onChecks = (f: () => void) => (afterChecks = f);
const checksUrl = (id: string) => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/checks/${id}`;
async function applyChecks(wid: string, cals: G.Cal[]) {
  const r = await fetch(checksUrl(wid));
  if (!r.ok) return;
  const fields: Record<string, { stringValue?: string }> = (await r.json())?.fields || {};
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const first = today().slice(0, 8) + "01", from = addMonths(first, -1), to = plus(addMonths(first, 3), -1);
  let todos = itemsIn(getSaved().items, from, to).filter((e) => e.kind == "todo");
  if (keys.some((k) => !todos.some((e) => checkKey(e) == k)) && G.signedIn() && cals.length)
    todos = todos.concat((await Promise.all(cals.map((c) => G.listEvents(c, from, plus(to, 1))))).flat().filter((e) => e.kind == "todo"));
  let google = false;
  for (const k of keys) {
    const e = todos.find((x) => checkKey(x) == k), want = fields[k].stringValue == "1";
    if (e && e.done != want) {
      await toggle(e);
      if (e.src == "google") google = true;
    }
  }
  // done: empty the list, so a tick is applied once
  await fetch(checksUrl(wid), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: {} }) });
  if (google) afterChecks();
}
async function syncNow() {
  if (running) return void (again = true);
  running = true;
  try {
    const wid = getSaved().widget;
    try {
      await syncVault();
      syncInfo.vault = "ok " + hhmm();
    } catch (e: any) {
      syncInfo.vault = "실패 " + hhmm() + " " + (e?.message || e);
    }
    if (wid) {
      try {
        await applyChecks(wid, calsNow);
      } catch {
        // next time
      }
      try {
        const f = await buildFeed(calsNow);
        if (!sent.has(wid) || getSaved().shareHash[wid] != feedHash(f)) {
          await putDoc(wid, JSON.stringify(f));
          sent.add(wid);
          syncInfo.sent = hhmm();
          save((s) => ({ shareHash: { ...s.shareHash, [wid]: feedHash(f) } }));
        }
        syncInfo.err = "";
      } catch (e: any) {
        syncInfo.err = hhmm() + " " + (e?.message || e);
        // next time
      }
    }
    // without Google (signed out, or calendars not loaded yet) a page would lose its Google events: wait
    if (G.googleReady() && (!G.signedIn() || !calsNow.length)) return;
    for (const [tag, id] of Object.entries(getSaved().shares)) {
      try {
        const p = await buildPage(tag, calsNow);
        if (sent.has(id) && getSaved().shareHash[id] == hash(p)) continue;
        await putDoc(id, JSON.stringify(p));
        sent.add(id);
        save((s) => ({ shareHash: { ...s.shareHash, [id]: hash(p) } }));
      } catch {
        // try again with the next change or the next time the app opens
      }
    }
  } finally {
    running = false;
    if (again) {
      again = false;
      syncSoon();
    }
  }
}
