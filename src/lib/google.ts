import * as IOS from "./ios";
import * as AuthSession from "expo-auth-session";
import * as N from "./gnative";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { hm, key, plus } from "./date";
import { Entry, join, split } from "./model";
import { getSaved } from "./store";

// Client IDs come from Google Cloud Console (see README). Without them the app runs on the phone only.
export const CLIENT = {
  ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || "",
  android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || "",
  web: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "",
};
export const clientId = () => (Platform.OS == "ios" ? CLIENT.ios : Platform.OS == "android" ? CLIENT.android : CLIENT.web);
export const googleReady = () => !!clientId() || (Platform.OS == "android" && N.native && !!CLIENT.web);
// a small web app (Google Apps Script, see firebase/google-proxy.gs) that holds the web client's secret:
// with it the web gets a refresh token too, so it stays signed in (without, Google's web sign-in lasts an hour)
const PROXY = process.env.EXPO_PUBLIC_GOOGLE_PROXY || "";
const kind = () => (Platform.OS == "ios" ? "ios" : Platform.OS == "android" ? "android" : "web");
export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/tasks"];
/** only what was connected is asked for: the calendars, the to-do lists (Tasks), or both */
export const scopes = () => {
  const u = getSaved().gParts || { cal: true, tasks: false };
  return ["openid", "email", ...(u.cal ? [SCOPES[2]] : []), ...(u.tasks ? [SCOPES[3]] : [])];
};
export const discovery = { tokenEndpoint: "https://oauth2.googleapis.com/token", revocationEndpoint: "https://oauth2.googleapis.com/revoke" };

type Tok = { access: string; refresh: string; exp: number; email?: string; c?: string };
const TK = "google-token";
const kv = {
  get: async (k: string) => (Platform.OS == "web" ? globalThis.localStorage?.getItem(k) ?? null : SecureStore.getItemAsync(k)),
  set: async (k: string, v: string) => (Platform.OS == "web" ? globalThis.localStorage?.setItem(k, v) : SecureStore.setItemAsync(k, v)),
  del: async (k: string) => (Platform.OS == "web" ? globalThis.localStorage?.removeItem(k) : SecureStore.deleteItemAsync(k)),
};
let tok: Tok | null = null;

export async function loadToken() {
  try {
    const raw = await kv.get(TK);
    tok = raw ? JSON.parse(raw) : null;
  } catch {
    tok = null;
  }
  return tok;
}
export async function setToken(r: AuthSession.TokenResponse, email?: string) {
  tok = { access: r.accessToken, refresh: r.refreshToken || tok?.refresh || "", exp: Date.now() + (r.expiresIn || 3600) * 1000 - 60000, email, c: r.refreshToken ? kind() : tok?.c || kind() };
  await kv.set(TK, JSON.stringify(tok));
}
/** Android: Google's own account sheet (gnative.android.ts); Play services keeps the sign-in, not a refresh token */
export const nativeReady = () => N.native && !!CLIENT.web;
export async function nativeSignIn() {
  const r = await N.nativeSignIn(scopes(), CLIENT.web);
  tok = { access: r.access, refresh: "", exp: Date.now() + 50 * 60000, email: r.email, c: "native" };
  await kv.set(TK, JSON.stringify(tok));
  return r.email;
}
/** the long-lived sign-in, to keep in the account (null: none) */
export const grant = () => (tok?.refresh ? { rt: tok.refresh, c: tok.c || kind() } : null);
/** take on the sign-in that another device of the account made: no trip to Google */
export function adopt(g: { email: string; rt?: string; c?: string }) {
  if ((tok?.access && Date.now() < tok.exp) || tok?.c == "native") return false;
  if (!g.rt || !g.email || (g.c == "web" && !PROXY) || (tok?.refresh == g.rt)) return false;
  tok = { access: "", refresh: g.rt, exp: 0, email: g.email, c: g.c || "web" };
  kv.set(TK, JSON.stringify(tok));
  return true;
}
let dead = () => {};
/** called when the long-lived sign-in no longer works (taken back at Google): it is dropped everywhere */
export const onDead = (f: () => void) => (dead = f);
async function post(body: any) {
  const r = await fetch(PROXY, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  const j = await r.json();
  return j;
}
async function renew(t: Tok) {
  let j: any;
  if (t.c == "web") j = await post({ refresh_token: t.refresh });
  else {
    const r = await fetch(discovery.tokenEndpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: (CLIENT as any)[t.c || kind()] || clientId(), refresh_token: t.refresh, grant_type: "refresh_token" }).toString() });
    j = await r.json();
  }
  if (j?.access_token) return j;
  const e: any = new Error(j?.error || "renew");
  e.gone = j?.error == "invalid_grant";
  throw e;
}
export async function signOut() {
  const t = tok;
  tok = null;
  await kv.del(TK);
  // taking back the refresh token ends the sign-in on every device of the account
  if (t?.c == "native") return void N.nativeSignOut();
  if (t?.refresh || t?.access) AuthSession.revokeAsync({ token: t.refresh || t.access, clientId: clientId() }, discovery).catch(() => {});
}
export const signedIn = () => !!tok;
/** any calendar to load: Google's, or the iPhone's */
export const ready = () => !!tok || IOS.isOn() || IOS.isRemOn();
/** the calendars that can be read now: Google's while signed in, the iPhone's while connected */
export const usable = (cs: Cal[]) => cs.filter((c) => (IOS.isRem(c.id) ? IOS.isRemOn() : IOS.isIos(c.id) ? IOS.isOn() : !!tok));
export const expired = () => !!tok && Date.now() >= tok.exp && !tok.refresh && tok.c != "native";

// ---- on the web (an iPhone home-screen app) sign-in goes to Google and comes back, no pop-up ----
const here = () => location.origin + location.pathname.replace(/\/?$/, "/");
export function webSignIn(silent = false, hint = "") {
  const p = new URLSearchParams({
    client_id: CLIENT.web, redirect_uri: here(), response_type: PROXY ? "code" : "token", scope: scopes().join(" "), include_granted_scopes: "true", state: "nongdam",
    // with the proxy: a code for a refresh token, which Google gives only when it asks for consent
    ...(PROXY ? { access_type: "offline" } : {}),
    // the account's own Google account, if known: Google goes straight to it
    ...(silent ? { prompt: "none", login_hint: hint || tok?.email || "" } : PROXY ? { prompt: hint ? "consent" : "consent select_account", ...(hint ? { login_hint: hint } : {}) } : hint ? { login_hint: hint } : { prompt: "select_account" }),
  });
  try { sessionStorage.setItem("google-tried", "1"); } catch {}
  location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + p;
}
/** after coming back from Google: keep the token from the address, then clean the address */
export async function takeWebToken() {
  if (Platform.OS != "web") return false;
  const q = new URLSearchParams(location.search);
  // the code flow (with the proxy) comes back in the query, the token flow in the hash
  if (q.get("state") == "nongdam" && (q.get("code") || q.get("error"))) {
    const code = q.get("code");
    for (const k of ["code", "state", "scope", "authuser", "prompt", "hd", "error", "iss"]) q.delete(k);
    history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : ""));
    if (!code || !PROXY) return false;
    let j: any;
    try { j = await post({ code, redirect_uri: here() }); } catch { return false; }
    if (!j?.access_token) return false;
    let email = tok?.email;
    try { email = (await (await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${j.access_token}` } })).json())?.email || email; } catch {}
    tok = { access: j.access_token, refresh: j.refresh_token || (email == tok?.email ? tok?.refresh || "" : ""), exp: Date.now() + (+(j.expires_in || 3600) - 60) * 1000, email, c: "web" };
    await kv.set(TK, JSON.stringify(tok));
    return true;
  }
  if (!location.hash.includes("state=nongdam")) return false;
  const h = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", location.pathname + location.search);
  const at = h.get("access_token");
  if (!at) return false;
  let email = tok?.email;
  try { email = (await (await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${at}` } })).json())?.email || email; } catch {}
  tok = { access: at, refresh: "", exp: Date.now() + (+(h.get("expires_in") || 3600) - 60) * 1000, email };
  await kv.set(TK, JSON.stringify(tok));
  return true;
}
/** once per opening of the app, renew an expired web sign-in without asking (Google sends it straight back) */
export function renewWebSignIn() {
  if (Platform.OS != "web" || !expired() || !googleReady()) return false;
  try { if (sessionStorage.getItem("google-tried")) return false; } catch { return false; }
  webSignIn(true);
  return true;
}
export const account = () => tok?.email || "";
/** on the web, connect again without asking the Google account this person connected on another device (once per opening) */
export function webResume(email: string) {
  if (Platform.OS != "web" || tok || !email || !googleReady()) return false;
  try { if (sessionStorage.getItem("google-tried")) return false; } catch { return false; }
  webSignIn(true, email);
  return true;
}

export class GErr extends Error {
  constructor(public code: "auth" | "net" | "http", public status = 0, msg = "") {
    super(msg);
  }
}
let renewing: Promise<any> | null = null;
async function access() {
  if (!tok) throw new GErr("auth");
  if (Date.now() < tok.exp) return tok.access;
  if (tok.c == "native") {
    const t = tok;
    try {
      renewing ??= N.nativeToken(t.access).finally(() => (renewing = null));
      const at = await renewing;
      if (tok != t) return tok!.access;
      tok = { ...t, access: at, exp: Date.now() + 50 * 60000 };
      await kv.set(TK, JSON.stringify(tok));
      return at;
    } catch (e: any) {
      if (e?.gone && tok == t) { tok = null; await kv.del(TK); dead(); }
      throw new GErr(e?.gone ? "auth" : "net");
    }
  }
  if (!tok.refresh) throw new GErr("auth");
  const t = tok;
  // one renewal at a time: the calendars load side by side
  renewing ??= renew(t).finally(() => (renewing = null));
  try {
    const j = await renewing;
    if (tok != t && tok?.refresh != t.refresh) return tok!.access;
    tok = { ...t, access: j.access_token, refresh: j.refresh_token || t.refresh, exp: Date.now() + (+(j.expires_in || 3600) - 60) * 1000 };
    await kv.set(TK, JSON.stringify(tok));
    return tok.access;
  } catch (e: any) {
    if (e?.gone && tok?.refresh == t.refresh) {
      tok = null;
      await kv.del(TK);
      dead();
    }
    throw new GErr(e?.gone ? "auth" : "net");
  }
}

async function api(path: string, init: RequestInit = {}, q: Record<string, string> = {}) {
  const at = await access();
  const qs = new URLSearchParams(q).toString();
  let r: Response;
  try {
    r = await fetch(`${path.startsWith("https://") ? "" : "https://www.googleapis.com/calendar/v3"}${path}${qs ? "?" + qs : ""}`, {
      ...init,
      headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json", ...(init.headers || {}) },
    });
  } catch {
    throw new GErr("net");
  }
  if (r.status == 401) throw new GErr("auth", 401);
  if (!r.ok) {
    let m = "";
    try {
      m = (await r.json())?.error?.message || "";
    } catch {}
    throw new GErr("http", r.status, m);
  }
  return r.status == 204 ? null : r.json();
}
export const why = (e: any) =>
  e instanceof GErr
    ? e.code == "auth"
      ? "구글 연결이 끊겼어요. 다시 연결해 주세요."
      : e.code == "net"
        ? "인터넷 연결이 없어 구글 캘린더를 불러오지 못했어요."
        : e.status == 429 || e.status == 403
          ? "요청이 많아요. 잠시 후 다시 해 주세요."
          : "구글 캘린더가 요청을 거절했어요. 잠시 후 다시 해 주세요."
    : "구글 캘린더에 연결하지 못했어요.";

export type Cal = { id: string; name: string; full: string; hol: boolean; write: boolean };
export const isHol = (id: string) => id.includes("#holiday@");
/** Google's calendar of birthdays from Google Contacts */
export const isBday = (id: string) => id.includes("#contacts@");
// ---- Google Tasks: each list is a calendar "gt:<id>", each task a to-do (in the events' shape, as the iPhone's Reminders) ----
export const GT = "gt:";
export const isGt = (cal: string) => cal.startsWith(GT);
/** a list of to-dos (Google Tasks or the iPhone's Reminders) rather than a calendar */
export const isTaskList = (cal: string) => isGt(cal) || IOS.isRem(cal);
const TASKS = "https://tasks.googleapis.com/tasks/v1";
// "": fine; else why Google's to-dos could not be read (a sign-in from before they were asked for)
export let tasksWhy = "";
async function taskLists(): Promise<Cal[]> {
  try {
    const r = await api(`${TASKS}/users/@me/lists`, {}, { maxResults: "100" });
    tasksWhy = "";
    return (r.items || []).map((l: any) => ({ id: GT + l.id, name: l.title, full: "구글 할일 · " + l.title, hol: false, write: true }));
  } catch (e: any) {
    // say which: the API not turned on for the app (Google Cloud), or a sign-in without the Tasks permission
    const m = String(e?.message || "");
    tasksWhy = !(e instanceof GErr) ? "구글 할일을 불러오지 못했어요."
      : /has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(m) ? "구글 할일(Tasks) API가 꺼져 있어요. (Google Cloud에서 Tasks API 사용 설정 필요)"
      : e.status == 403 ? "구글 할일 권한이 없어요. 구글 할일 연결을 끊고 다시 연결해 주세요." + (m ? ` (${m})` : "")
      : e.code == "net" ? "인터넷 연결을 확인해 주세요."
      : `구글 할일을 불러오지 못했어요. (${e.status} ${m})`;
    return [];
  }
}
function taskToG(t: any) {
  const due = t.due ? String(t.due).slice(0, 10) : "";
  return {
    id: t.id,
    summary: join({ todo: true, done: t.status == "completed", tag: "", name: t.title || "" }),
    description: t.notes || "",
    start: { date: due || "2000-01-01" },
    end: { date: plus(due || "2000-01-01", 1) },
    nodate: !due,
  };
}
function taskBody(b: any) {
  const t: any = {};
  if (b.summary != null) { const o = split(b.summary); t.title = (o.tag ? `[${o.tag}] ` : "") + o.name; t.status = o.done ? "completed" : "needsAction"; if (!o.done) t.completed = null; }
  if (b.description != null) t.notes = b.description;
  if (b.start) { const k = b.start.date || (b.start.dateTime ? key(new Date(b.start.dateTime)) : ""); t.due = k ? k + "T00:00:00.000Z" : null; }
  return t;
}
async function listTasks(cal: string, a: string) {
  const all = async (q: Record<string, string>) => {
    const out: any[] = [];
    let pageToken = "";
    do {
      const r = await api(`${TASKS}/lists/${cid(cal.slice(GT.length))}/tasks`, {}, { ...q, maxResults: "100", ...(pageToken ? { pageToken } : {}) });
      out.push(...(r.items || []));
      pageToken = r.nextPageToken || "";
    } while (pageToken);
    return out;
  };
  // two asks: with a lower bound on completion, Google leaves out every task not yet done
  const [open, done] = await Promise.all([
    all({ showCompleted: "false" }),
    all({ showCompleted: "true", showHidden: "true", completedMin: new Date(a + "T00:00:00").toISOString() }),
  ]);
  const seen = new Set<string>();
  return [...open, ...done].filter((t) => !t.deleted && t.title && !seen.has(t.id) && seen.add(t.id)).map(taskToG);
}
const taskUrl = (cal: string, id = "") => `${TASKS}/lists/${cid(cal.slice(GT.length))}/tasks${id ? "/" + cid(id) : ""}`;

export async function listCalendars(): Promise<Cal[]> {
  // the calendars and the to-do lists are each brought in only when chosen (Settings > 외부 캘린더)
  const use = getSaved().gParts || { cal: true, tasks: false };
  const r = use.cal ? await api("/users/me/calendarList", {}, { maxResults: "250" }) : { items: [] };
  const tl = use.tasks ? await taskLists() : [];
  return (r.items || []).map((c: any) => ({
    id: c.id,
    full: c.summaryOverride || c.summary || c.id,
    name: isHol(c.id) || isBday(c.id) ? "휴일·기념일" : (c.summaryOverride || c.summary || c.id).replace(/@.*/, ""),
    hol: isHol(c.id) || isBday(c.id),
    write: c.accessRole == "owner" || c.accessRole == "writer",
  })).concat(tl);
}
const cid = (id: string) => encodeURIComponent(id);
export async function listEvents(cal: Cal, a: string, z: string, single = true): Promise<Entry[]> {
  if (IOS.isIos(cal.id) || isGt(cal.id))
    return (await (isGt(cal.id) ? listTasks(cal.id, a) : IOS.listEvents(cal.id, a, z))).map((e) => {
      const n = norm(e, cal);
      // a reminder with no day: a to-do with no day
      if (n && e.nodate) { n.s = n.f = n.re = n.orig = ""; }
      return n;
    }).filter(Boolean) as Entry[];
  const out: any[] = [];
  let pageToken = "";
  do {
    const r = await api(`/calendars/${cid(cal.id)}/events`, {}, {
      timeMin: new Date(a + "T00:00:00").toISOString(),
      timeMax: new Date(z + "T00:00:00").toISOString(),
      singleEvents: String(single),
      maxResults: "2500",
      ...(single ? { orderBy: "startTime" } : {}),
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(r.items || []));
    pageToken = r.nextPageToken || "";
  } while (pageToken);
  return out.filter((e) => e.status != "cancelled").map((e) => norm(e, cal)).filter(Boolean) as Entry[];
}
/** a calendar's events between a and z whose title has q in it */
export async function searchEvents(cal: Cal, q: string, a: string, z: string): Promise<Entry[]> {
  if (IOS.isIos(cal.id) || isGt(cal.id)) return listEvents(cal, a, z);
  const r = await api(`/calendars/${cid(cal.id)}/events`, {}, {
    q, timeMin: new Date(a + "T00:00:00").toISOString(), timeMax: new Date(z + "T00:00:00").toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "2500",
  });
  return (r.items || []).filter((e: any) => e.status != "cancelled").map((e: any) => norm(e, cal)).filter(Boolean) as Entry[];
}
// a calendar "ios:<id>" is the iPhone's own (see ios.ts), any other Google's
export const getEvent = async (cal: Cal, id: string) => {
  const e = isGt(cal.id) ? taskToG(await api(taskUrl(cal.id, id))) : IOS.isIos(cal.id) ? await IOS.getEvent(id) : await api(`/calendars/${cid(cal.id)}/events/${cid(id)}`);
  const n = norm(e, cal);
  if (n && e.nodate) n.s = n.f = n.re = n.orig = "";
  return n;
};
export const insertEvent = (cal: string, body: any) =>
  isGt(cal) ? api(taskUrl(cal), { method: "POST", body: JSON.stringify(taskBody(body)) }) : IOS.isIos(cal) ? IOS.insertEvent(cal, body) : api(`/calendars/${cid(cal)}/events`, { method: "POST", body: JSON.stringify(body) });
export const patchEvent = (cal: string, id: string, body: any) =>
  isGt(cal) ? api(taskUrl(cal, id), { method: "PATCH", body: JSON.stringify(taskBody(body)) }) : IOS.isIos(cal) ? IOS.patchEvent(id, body) : api(`/calendars/${cid(cal)}/events/${cid(id)}`, { method: "PATCH", body: JSON.stringify(body) });
export const deleteEvent = (cal: string, id: string) =>
  isGt(cal) ? api(taskUrl(cal, id), { method: "DELETE" }) : IOS.isIos(cal) ? IOS.deleteEvent(id) : api(`/calendars/${cid(cal)}/events/${cid(id)}`, { method: "DELETE" });
/** "구글 · <name>" or "애플 · <name>", as the lists show a calendar */
export const label = (c: Cal) => (isTaskList(c.id) ? c.full : (IOS.isIos(c.id) ? "애플 · " : "구글 · ") + c.full);

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** start and end in the shape the API wants */
export const when = (all: boolean, s: string, f: string, a: string, b: string) =>
  all
    // the other kind's fields are cleared: a PATCH keeps what it is not given, and Google takes no event with both
    ? { start: { date: s, dateTime: null, timeZone: null }, end: { date: plus(f, 1), dateTime: null, timeZone: null } }
    : { start: { date: null, dateTime: new Date(`${s}T${a}:00`).toISOString(), timeZone: tz() }, end: { date: null, dateTime: new Date(`${f}T${b}:00`).toISOString(), timeZone: tz() } };

export function norm(e: any, c: Cal): Entry | null {
  const all = !!e.start?.date;
  let s: string, f: string, st = "", et = "", realEnd = "";
  if (all) {
    s = e.start.date;
    f = plus(e.end.date, -1);
  } else {
    const a = new Date(e.start?.dateTime), b = new Date(e.end?.dateTime);
    if (isNaN(+a) || isNaN(+b)) return null;
    s = key(a);
    f = +b - +a < 864e5 ? s : key(new Date(+b - 1));
    st = hm(a);
    et = hm(b);
    realEnd = key(b);
  }
  // a title ending in an arrow (→ or ->), typed in Google or on the iPhone, makes a range of several days
  const arrow = /\s*(→|->)\s*$/.test(e.summary || "") && f > s;
  const o = split(arrow ? e.summary.replace(/\s*(→|->)\s*$/, "") : e.summary || "");
  if (f < s || o.todo) f = s;
  const orig = e.originalStartTime?.date || (e.originalStartTime?.dateTime ? key(new Date(e.originalStartTime.dateTime)) : s);
  return {
    id: e.id, src: "google", cal: c.id, title: (arrow ? e.summary.replace(/\s*(→|->)\s*$/, "") : e.summary) || "(제목 없음)", ...o,
    name: o.name || (o.tag ? "" : "(제목 없음)"),
    kind: o.todo ? "todo" : f > s && (arrow || e.extendedProperties?.private?.nk == "range") ? "range" : "event",
    priv: /^(private|confidential)$/.test(e.visibility || ""),
    all, s, f, st, et, re: realEnd || f, link: e.htmlLink,
    loc: e.location || "", note: c.hol ? "" : e.description || "",
    mid: e.recurringEventId || "", orig, recur: e.recurrence || [], rec: !!e.recurringEventId,
    colorId: e.colorId || "", hex: "",
    locked: !c.write || !!e.attendees?.length || (!!e.eventType && e.eventType !== "default"),
    hol: c.hol, off: isHol(c.id) && /공휴일|public holiday/i.test(e.description || ""),
    bday: isBday(c.id),
  };
}
