import * as AuthSession from "expo-auth-session";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { hm, key, plus } from "./date";
import { Entry, split } from "./model";

// Client IDs come from Google Cloud Console (see README). Without them the app runs on the phone only.
export const CLIENT = {
  ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || "",
  android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || "",
  web: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "",
};
export const clientId = () => (Platform.OS == "ios" ? CLIENT.ios : Platform.OS == "android" ? CLIENT.android : CLIENT.web);
export const googleReady = () => !!clientId();
export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar"];
export const discovery = { tokenEndpoint: "https://oauth2.googleapis.com/token", revocationEndpoint: "https://oauth2.googleapis.com/revoke" };

type Tok = { access: string; refresh: string; exp: number; email?: string };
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
  tok = { access: r.accessToken, refresh: r.refreshToken || tok?.refresh || "", exp: Date.now() + (r.expiresIn || 3600) * 1000 - 60000, email };
  await kv.set(TK, JSON.stringify(tok));
}
export async function signOut() {
  const t = tok;
  tok = null;
  await kv.del(TK);
  if (t?.access) AuthSession.revokeAsync({ token: t.access, clientId: clientId() }, discovery).catch(() => {});
}
export const signedIn = () => !!tok;
export const account = () => tok?.email || "";

export class GErr extends Error {
  constructor(public code: "auth" | "net" | "http", public status = 0, msg = "") {
    super(msg);
  }
}
async function access() {
  if (!tok) throw new GErr("auth");
  if (Date.now() < tok.exp) return tok.access;
  if (!tok.refresh) throw new GErr("auth");
  try {
    const r = await AuthSession.refreshAsync({ clientId: clientId(), refreshToken: tok.refresh }, discovery);
    await setToken(r, tok.email);
    return tok.access;
  } catch {
    throw new GErr("auth");
  }
}
async function api(path: string, init: RequestInit = {}, q: Record<string, string> = {}) {
  const at = await access();
  const qs = new URLSearchParams(q).toString();
  let r: Response;
  try {
    r = await fetch(`https://www.googleapis.com/calendar/v3${path}${qs ? "?" + qs : ""}`, {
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
      ? "구글 로그인이 만료됐어. 위의 계정 버튼에서 다시 로그인해줘."
      : e.code == "net"
        ? "인터넷에 연결되지 않아서 구글 캘린더를 못 불러왔어."
        : e.status == 429 || e.status == 403
          ? "요청이 많아서 잠시 막혔어. 조금 있다가 다시 해줘."
          : "구글 캘린더가 요청을 거절했어: " + e.message.slice(0, 140)
    : "구글 캘린더와 통신하지 못했어.";

export type Cal = { id: string; name: string; full: string; hol: boolean; write: boolean };
export const isHol = (id: string) => id.includes("#holiday@");
export async function listCalendars(): Promise<Cal[]> {
  const r = await api("/users/me/calendarList", {}, { maxResults: "250" });
  return (r.items || []).map((c: any) => ({
    id: c.id,
    full: c.summaryOverride || c.summary || c.id,
    name: isHol(c.id) ? "휴일·기념일" : (c.summaryOverride || c.summary || c.id).replace(/@.*/, ""),
    hol: isHol(c.id),
    write: c.accessRole == "owner" || c.accessRole == "writer",
  }));
}
const cid = (id: string) => encodeURIComponent(id);
export async function listEvents(cal: Cal, a: string, z: string, single = true): Promise<Entry[]> {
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
export const getEvent = async (cal: Cal, id: string) => norm(await api(`/calendars/${cid(cal.id)}/events/${cid(id)}`), cal);
export const insertEvent = (cal: string, body: any) => api(`/calendars/${cid(cal)}/events`, { method: "POST", body: JSON.stringify(body) });
export const patchEvent = (cal: string, id: string, body: any) => api(`/calendars/${cid(cal)}/events/${cid(id)}`, { method: "PATCH", body: JSON.stringify(body) });
export const deleteEvent = (cal: string, id: string) => api(`/calendars/${cid(cal)}/events/${cid(id)}`, { method: "DELETE" });
/** an event with all its fields, for copying it to another calendar */
export const rawEvent = (cal: string, id: string) => api(`/calendars/${cid(cal)}/events/${cid(id)}`);

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** start and end in the shape the API wants */
export const when = (all: boolean, s: string, f: string, a: string, b: string) =>
  all
    ? { start: { date: s }, end: { date: plus(f, 1) } }
    : { start: { dateTime: new Date(`${s}T${a}:00`).toISOString(), timeZone: tz() }, end: { dateTime: new Date(`${f}T${b}:00`).toISOString(), timeZone: tz() } };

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
  const o = split(e.summary || "");
  if (f < s || o.todo) f = s;
  const orig = e.originalStartTime?.date || (e.originalStartTime?.dateTime ? key(new Date(e.originalStartTime.dateTime)) : s);
  return {
    id: e.id, src: "google", cal: c.id, title: e.summary || "(제목 없음)", ...o,
    name: o.name || (o.tag ? "" : "(제목 없음)"),
    kind: o.todo ? "todo" : f > s ? "range" : "event",
    priv: /^(private|confidential)$/.test(e.visibility || ""),
    all, s, f, st, et, re: realEnd || f, link: e.htmlLink,
    mid: e.recurringEventId || "", orig, recur: e.recurrence || [], rec: !!e.recurringEventId,
    colorId: e.colorId || "", hex: "",
    locked: !c.write || !!e.attendees?.length || (!!e.eventType && e.eventType !== "default"),
    hol: c.hol, off: c.hol && /공휴일|public holiday/i.test(e.description || ""),
  };
}
