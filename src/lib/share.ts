import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { addMonths, plus, today } from "./date";
import * as G from "./google";
import { Entry, annNote, annsIn, itemsIn, roCals } from "./model";
import { Role, Saved, Shared, getSaved, save, tagIndex } from "./store";
import { own, toggle } from "./actions";
import { ExtensionStorage } from "@bacons/apple-targets";

// A project's share page: the app writes the project's schedule to Firestore,
// the page at <SITE>/p/?id=<id> reads it (see public/p and README).
const FB = { key: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "", project: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || "" };
export const shareReady = () => !!(FB.key && FB.project);
// the site the web version and the share pages live on (GitHub Pages)
export const SITE = (process.env.EXPO_PUBLIC_SITE_URL || "https://cal.nongdam.work").replace(/\/$/, "");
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
// ---- the app's own account: an id and a password (Firebase email/password under the hood) ----
// The id becomes "<id>@nongdamcal.app"; nothing is sent there, it only names the account.
const DOMAIN = "@nongdamcal.app";
export const idOk = (v: string) => /^[a-z0-9._-]{4,20}$/.test(v);
const emailOf = (id: string) => id.trim().toLowerCase() + DOMAIN;
/** the account's id, or "" while this device has no account */
export function accountId() {
  try {
    const p = JSON.parse(atob(who!.id.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof p.email == "string" && p.email.endsWith(DOMAIN)) return p.email.slice(0, -DOMAIN.length);
    // while a password is being reset, the account's email is its recovery email and its name is the id
    return typeof p.name == "string" ? p.name : "";
  } catch {
    return "";
  }
}
/** reads the saved sign-in, so accountId() can answer */
export async function loadAccount() {
  if (!shareReady()) return "";
  try { await token(); } catch {}
  return accountId();
}
const AUTH_ERR: Record<string, string> = {
  EMAIL_EXISTS: "이미 있는 아이디예요.",
  EMAIL_NOT_FOUND: "아이디 또는 비밀번호가 맞지 않아요.",
  INVALID_PASSWORD: "아이디 또는 비밀번호가 맞지 않아요.",
  INVALID_LOGIN_CREDENTIALS: "아이디 또는 비밀번호가 맞지 않아요.",
  OPERATION_NOT_ALLOWED: "지금은 로그인할 수 없어요.",
  PASSWORD_LOGIN_DISABLED: "지금은 로그인할 수 없어요.",
  TOO_MANY_ATTEMPTS_TRY_LATER: "시도가 너무 많아요. 잠시 후 다시 해 주세요.",
  USER_DISABLED: "사용할 수 없는 아이디예요.",
};
const authErr = (e: any) => {
  const m = String(e?.message || e);
  const k = Object.keys(AUTH_ERR).find((x) => m.startsWith(x));
  return new Error(k ? AUTH_ERR[k] : m.startsWith("WEAK_PASSWORD") ? "비밀번호는 6자 이상" : m);
};
const keep = async (r: any) => {
  who = { uid: r.localId, id: r.idToken, refresh: r.refreshToken, exp: Date.now() + (+r.expiresIn - 120) * 1000 };
  await kv.set(WK, JSON.stringify(who));
};
/** make an account from this device: what is here (and its widget) stays as it is, now under the id */
export async function signUp(id: string, pw: string) {
  if (!idOk(id)) throw new Error("아이디는 영어 소문자·숫자·.·_·- 4~20자");
  const w = await token();
  try { await keep(await post(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FB.key}`, { idToken: w.id, email: emailOf(id), password: pw, returnSecureToken: true })); }
  catch (e) { throw authErr(e); }
  // the account is made; if the first sync fails, the next one (on the next change or opening) does it
  await syncFresh().catch(() => {});
}
/** id + password → a fresh sign-in. After a password reset, the account's email first goes back to the id. */
async function signIn(id: string, pw: string) {
  const go = () => post(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FB.key}`, { email: emailOf(id), password: pw, returnSecureToken: true });
  try { return await go(); }
  catch (e: any) {
    if (!RECOVER || !/^(INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD)/.test(e?.message || "")) throw authErr(e);
    const back = await recover({ act: "back", id: id.trim().toLowerCase() }).catch(() => null);
    if (!back?.ok) throw authErr(e);
    try { return await go(); } catch (e2) { throw authErr(e2); }
  }
}
/** sign in to an account made elsewhere: what is on this device is added to it */
export async function logIn(id: string, pw: string) {
  await keep(await signIn(id, pw));
  linkInfo.code = "";
  await syncFresh().catch(() => {});
}
// ---- the recovery email, for a lost password ----
// Kept by the small web app in firebase/google-proxy.gs (the same one as for Google), not in Firestore:
// no page can read it. A reset mail comes from Firebase, with a link to choose a new password.
const RECOVER = process.env.EXPO_PUBLIC_GOOGLE_PROXY || "";
export const recoverReady = () => !!RECOVER && shareReady();
const RECOVER_ERR: Record<string, string> = {
  bad_email: "이메일 주소를 확인해 주세요.",
  bad_id: "아이디를 확인해 주세요.",
  no_mail: "이 아이디에는 복구 이메일이 등록되어 있지 않아요.",
  too_soon: "방금 메일을 보냈어요. 1분 뒤에 다시 해 주세요.",
  not_signed_in: "다시 로그인해 주세요.",
};
async function recover(body: any) {
  const r = await fetch(RECOVER, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "server " + r.status }));
  if (j.error) throw new Error(RECOVER_ERR[j.error] || "지금은 할 수 없어요. (" + j.error + ")");
  return j as { ok: true; email?: string };
}
/** the recovery email of the signed-in account, partly hidden ("ab***@gmail.com"), or "" */
export async function recoveryMail() {
  const w = await token();
  return (await recover({ act: "mailOf", idToken: w.id })).email || "";
}
/** set (or, with "", remove) the signed-in account's recovery email */
export async function setRecoveryMail(email: string) {
  const w = await token();
  return (await recover({ act: "mail", idToken: w.id, email: email.trim() })).email || "";
}
/** send the reset mail to the recovery email of this id; gives back where it went, partly hidden */
export async function resetPassword(id: string) {
  if (!idOk(id.trim().toLowerCase())) throw new Error("아이디를 확인해 주세요.");
  return (await recover({ act: "reset", id: id.trim().toLowerCase() })).email || "";
}
/** a new password for the signed-in account: the old one is asked again, as Firebase wants a fresh sign-in */
export async function changePassword(old: string, pw: string) {
  const id = accountId();
  if (!id) throw new Error("로그인한 계정이 없어요.");
  if (pw.length < 6) throw new Error("새 비밀번호는 6자 이상");
  const r = await signIn(id, old);
  try { await keep(await post(`https://identitytoolkit.googleapis.com/v1/accounts:update?key=${FB.key}`, { idToken: r.idToken, password: pw, returnSecureToken: true })); }
  catch (e) { throw authErr(e); }
}
/** leave the account on this device: its calendar is taken off this device (it stays in the account) */
export async function logOut() {
  await syncFresh(); // what was changed last goes to the account first
  clearTimeout(timer);
  who = null; vaultSent = ""; linkInfo.code = "";
  await kv.set(WK, "");
  await kv.set(LK, "");
  roCals.clear();
  save({ items: [], anns: [], hues: {}, tags: {}, mod: {}, gone: {}, shared: {}, widget: "", widgetT: 0, shares: {}, shareHash: {}, widgetG: [] });
}
/**
 * Delete the account and what it keeps on the server: its calendar, its pages and widget feed, the shared
 * calendars it owns (it leaves the others), its id. Asks for the password again, as Firebase wants a fresh sign-in.
 */
export async function deleteAccount(pw: string) {
  const id = accountId();
  if (!id) throw new Error("로그인한 계정이 없어요.");
  await keep(await signIn(id, pw));
  clearTimeout(timer);
  const w = who!, auth = { Authorization: `Bearer ${w.id}` }, s = getSaved();
  const quiet = (p: Promise<unknown>) => p.catch(() => {});
  // pages and the widget's feed
  for (const doc of [...Object.values(s.shares), s.widget].filter(Boolean)) await quiet(dropDoc(doc));
  // shared calendars: the ones it owns go, the others it leaves
  for (const [cal, sh] of Object.entries(s.shared)) await quiet(sh.owner == w.uid ? fs(`/cals/${cal}`, auth, { method: "DELETE" }) : leaveShared(cal));
  // its own calendar, the copy kept for Safari and the id; where the rules do not let a document go, it is emptied
  const gone = async (path: string, empty: string) => {
    try { await fs(path, auth, { method: "DELETE" }); }
    catch { await quiet(fs(path + "?updateMask.fieldPaths=json", auth, { method: "PATCH", body: JSON.stringify({ fields: { json: { stringValue: empty } } }) })); }
  };
  await gone(`/cals/${w.uid}`, JSON.stringify(EMPTY));
  await gone(`/vault/${w.uid}`, "");
  await quiet(fs(`/users/${id}`, auth, { method: "DELETE" }));
  if (RECOVER) await quiet(recover({ act: "mail", idToken: w.id, email: "" }));
  await post(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${FB.key}`, { idToken: w.id });
  who = null; vaultSent = ""; linkInfo.code = "";
  await kv.set(WK, "");
  await kv.set(LK, "");
  roCals.clear();
  save({ items: [], anns: [], hues: {}, tags: {}, mod: {}, gone: {}, shared: {}, widget: "", widgetT: 0, shares: {}, shareHash: {}, widgetG: [], google: { email: "", t: Date.now() } });
}
const docUrl = (id: string) => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/shares/${id}`;
async function putDoc(id: string, json: string) {
  const w = await token();
  const r = await fetch(docUrl(id), {
    method: "PATCH",
    headers: { Authorization: `Bearer ${w.id}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { owner: { stringValue: w.uid }, json: { stringValue: json } } }),
  });
  if (!r.ok) throw new Error("공유 페이지를 올리지 못했어요 (" + r.status + ").");
}
async function dropDoc(id: string) {
  const w = await token();
  const r = await fetch(docUrl(id), { method: "DELETE", headers: { Authorization: `Bearer ${w.id}` } });
  if (!r.ok && r.status != 404) throw new Error("공유 페이지를 지우지 못했어요 (" + r.status + ").");
}

// ---- what the page shows ----
export type PageEvent = { n: string; s: string; f: string; t: string; c?: string; k?: string };
export type Page = { project: string; slot: number; updated: string; from: string; holidays: Record<string, string>; events: PageEvent[] };

/** the project's schedule from the start of this month to a year on, without private entries and finished to-dos */
export async function buildPage(tag: string, cals: G.Cal[]): Promise<Page> {
  const from = today().slice(0, 7) + "-01", to = addMonths(from, 12);
  let gl: Entry[] = [];
  if (G.usable(cals).length) gl = (await Promise.all(G.usable(cals).map((c) => G.listEvents(c, from, to)))).flat();
  const mine = itemsIn(getSaved().items, from, plus(to, -1)).filter((e) => e.s);
  const holidays: Record<string, string> = {};
  for (const e of gl) if (e.hol && e.off) holidays[e.s] = e.name;
  const events = gl
    .filter((e) => !e.hol)
    .concat(mine)
    // only the project as it is now: a name started again (a new colour) leaves its earlier days out
    .filter((e) => e.tag == tag && tagIndex(tag, e.s) == tagIndex(tag) && !e.priv && !(e.todo && e.done))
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
export type Feed = { v: 1; updated: string; at?: number; from: string; to: string; items: FeedItem[]; slots: Record<string, number> };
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
  if (G.usable(cals).length) {
    // each calendar on its own: one that fails (a list not allowed yet, say) does not hold the others back
    const out = await Promise.allSettled(G.usable(cals).map((c) => G.listEvents(c, from, plus(to, 1))));
    if (out.some((r) => r.status == "fulfilled")) {
      const gl = out.flatMap((r) => (r.status == "fulfilled" ? r.value : []));
      g = gl.filter((e) => !e.hol || e.off || e.bday).map(asFeed);
      save({ widgetG: g });
    }
  }
  const items = itemsIn(sv.items, from, to)
    .filter((e) => !(e.todo && e.done && e.s && e.s < today()))
    .concat(annsIn(sv.anns, from, to))
    .map(asFeed)
    .concat(g)
    .sort((p, q) => (p.s || "9").localeCompare(q.s || "9") || p.st.localeCompare(q.st));
  // each project's colour slot, as the month shows it
  const slots = Object.fromEntries([...new Set(items.map((x) => x.t).filter(Boolean))].map((t) => [t, tagIndex(t) % 6]));
  return { v: 1, updated: today(), at: Date.now(), from, to, items, slots };
}

// ---- the app's own widgets (iPhone) ----
// The app keeps the same feed in the App Group, where its widgets read it at once; with the
// widget code they also fetch the feed themselves, for changes made on other devices.
export const APP_GROUP = "group.com.nongdam.calendar";
const shelf = Platform.OS == "ios" ? new ExtensionStorage(APP_GROUP) : undefined;
let shelved = "";
function shelve(f: Feed) {
  if (!shelf) return;
  const h = feedHash(f) + getSaved().widget;
  if (h == shelved) return;
  shelf.set("feed", JSON.stringify(f));
  // the feed now says what is done (the widget's ticks were taken in before it): the widget's own marks go
  shelf.remove("ticks");
  shelf.set("code", getSaved().widget || "");
  shelved = h;
  ExtensionStorage.reloadWidget();
}
const feedHash = (f: Feed) => JSON.stringify(f.items) + JSON.stringify(f.slots) + f.from;
/** make the widget's feed (or keep the old one), fill it, and give back its code */
export async function openWidget(cals: G.Cal[]) {
  const id = getSaved().widget || newCode();
  const f = await buildFeed(cals);
  await putDoc(id, JSON.stringify(f));
  save((s) => ({ widget: id, widgetT: id == s.widget && s.widgetT ? s.widgetT : Date.now(), shareHash: { ...s.shareHash, [id]: feedHash(f) } }));
  syncSoon(undefined, 300); // into the account
  return id;
}
export async function closeWidget() {
  const id = getSaved().widget;
  if (!id) return;
  // a feed made by another device (another sign-in) cannot be taken away from here: this device just lets go of it
  await dropDoc(id).catch((e) => { if (!/403/.test(e?.message || "")) throw e; });
  save((s) => { const shareHash = { ...s.shareHash }; delete shareHash[id]; return { widget: "", widgetT: Date.now(), shareHash }; });
  syncSoon(undefined, 300);
}
/** take on a widget made on another device (…/?widget=<code>): this device keeps it up to date from now on, and so does the account */
export const isWidgetCode = (v: string) => /^[a-z0-9]{16}$/.test(v);
export async function takeWidget(code: string) {
  if (!isWidgetCode(code)) return;
  save({ widget: code, widgetT: Date.now() });
  await pushNow();
}

// ---- keeping pages up to date ----
let timer: ReturnType<typeof setTimeout> | undefined, running = false, again = false, calsNow: G.Cal[] = [];
// pages written since the app opened: the first time, write even if nothing changed here, in case another copy wrote over it
const sent = new Set<string>();
/** what the last sync did: when the widget was sent, and what went wrong */
export const syncInfo = { sent: "", vault: "", err: "" };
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
type Vault = Pick<Saved, "items" | "anns" | "hues" | "tags" | "mod" | "gone"> & { runs?: Saved["runs"] } & { alarms?: Saved["alarms"] } & { google?: Saved["google"]; widget?: { code: string; t: number }; defCal?: Saved["defCal"] };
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
  const google = (a.google?.t ?? 0) >= (b.google?.t ?? 0) ? a.google : b.google;
  const widget = (a.widget?.t ?? 0) >= (b.widget?.t ?? 0) ? a.widget : b.widget;
  const defCal = (a.defCal?.t ?? 0) >= (b.defCal?.t ?? 0) ? a.defCal : b.defCal;
  const runs: Saved["runs"] = {};
  for (const x of [b.runs, a.runs]) for (const [g, rs] of Object.entries(x || {})) {
    const m = new Map((runs[g] || []).map((r) => [r.from, r]));
    for (const r of rs) m.set(r.from, r);
    runs[g] = [...m.values()].sort((p, q) => (p.from < q.from ? -1 : 1));
  }
  return { items, anns, runs, hues: { ...b.hues, ...a.hues }, alarms: { ...b.alarms, ...a.alarms }, tags: { ...b.tags, ...a.tags }, mod, gone, ...(google ? { google } : {}), ...(widget?.t ? { widget } : {}), ...(defCal?.t ? { defCal } : {}) };
}
const vaultOf = (s: Saved): Vault => ({ items: s.items, anns: s.anns, runs: s.runs, hues: s.hues, alarms: s.alarms, tags: s.tags, mod: s.mod, gone: s.gone, google: s.google, ...(s.widgetT ? { widget: { code: s.widget, t: s.widgetT } } : {}), ...(s.defCal?.t ? { defCal: s.defCal } : {}) });
// Other devices (a computer's browser, the iPhone app) have their own Firebase accounts. They join with a code:
// the data then lives in sync/<code>, and vault/<account> only says which code ({"link": code}).
// Whoever knows the code can read and change it, so it is long and never shown in a page or a feed.
const syncUrl = (key: string) => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/sync/${key}`;
const LK = "nd-link";
const EMPTY: Vault = { items: [], anns: [], hues: {}, tags: {}, mod: {}, gone: {} };
const newKey = () => {
  const c = "abcdefghjkmnpqrstuvwxyz23456789", b = Crypto.getRandomBytes(24);
  return [...b].map((x) => c[x % c.length]).join("");
};
/** "abcd efgh …" → "abcdefgh…"; null when it is not a code */
export const cleanCode = (v: string) => {
  const k = v.replace(/^.*[?&]link=/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^[a-z0-9]{24}$/.test(k) ? k : null;
};
export const linkInfo = { code: "" };
const fields = (json: string) => JSON.stringify({ fields: { json: { stringValue: json } } });
async function readDoc(url: string, auth: Record<string, string>) {
  const r = await fetch(url, { headers: auth });
  if (!r.ok && r.status != 404) throw new Error("sync " + r.status);
  return r.ok ? ((await r.json())?.fields?.json?.stringValue as string) || "" : "";
}
const calUrl = (uid: string) => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/cals/${uid}`;
async function writeDoc(url: string, auth: Record<string, string>, json: string) {
  // an account's calendar also says who may use it
  const body = url.includes("/cals/")
    ? JSON.stringify({ fields: { json: { stringValue: json }, members: { arrayValue: { values: [{ stringValue: url.split("/").pop() }] } } } })
    : fields(json);
  const p = await fetch(url, { method: "PATCH", headers: { ...auth, "Content-Type": "application/json" }, body });
  if (!p.ok) throw new Error("sync " + p.status);
}
/** which code this account uses; the first time, its old copy moves into a new code */
async function myCode(w: Who, auth: Record<string, string>) {
  const raw = await readDoc(vaultUrl(w.uid), auth);
  const v = raw ? JSON.parse(raw) : null;
  if (v?.link) return (linkInfo.code = v.link) as string;
  // no code yet (or an older copy of the app wrote its data here): keep the one known on this device, or make one
  const key = (await kv.get(LK)) || newKey();
  const old: Vault = v && !v.link ? v : EMPTY, there = await readDoc(syncUrl(key), auth);
  await writeDoc(syncUrl(key), auth, JSON.stringify(merge(old, there ? JSON.parse(there) : EMPTY)));
  await writeDoc(vaultUrl(w.uid), auth, JSON.stringify({ link: key }));
  await kv.set(LK, key);
  return (linkInfo.code = key);
}
/** this calendar's code (made the first time) */
export async function getCode() {
  if (linkInfo.code) return linkInfo.code;
  const w = await token();
  return myCode(w, { Authorization: `Bearer ${w.id}` });
}
/** join the calendar of another device by its code; what is here is added to it */
export async function joinCode(input: string) {
  const key = cleanCode(input);
  if (!key) throw new Error("코드가 맞지 않아요. (24자)");
  const w = await token(), auth = { Authorization: `Bearer ${w.id}` };
  if (!(await readDoc(syncUrl(key), auth))) throw new Error("코드에 맞는 달력이 없어요.");
  await writeDoc(vaultUrl(w.uid), auth, JSON.stringify({ link: key }));
  await kv.set(LK, key);
  linkInfo.code = key;
  vaultSent = "";
  await syncNow();
}
let vaultSent = "";
async function syncVault() {
  const w = await token(), auth = { Authorization: `Bearer ${w.id}` };
  if (accountId()) {
    // shared calendars must not stop the person's own calendar from syncing
    try {
      await myName(w, auth);
      await syncShared(w, auth);
      await joinWaiting();
      syncInfo.err = syncInfo.err.startsWith("공유") ? "" : syncInfo.err;
    } catch (e: any) {
      syncInfo.err = "공유 " + (e?.message || e);
    }
  }
  // with an account, the calendar is cals/<account>; without, the code's sync/<code>
  const url = accountId() ? calUrl(w.uid) : syncUrl(await myCode(w, auth));
  const raw = await readDoc(url, auth);
  const there: Vault = raw ? JSON.parse(raw) : EMPTY;
  // only the person's own items go here; the shared calendars' are kept in theirs
  const s = getSaved(), here = { ...vaultOf(s), items: s.items.filter((i) => !i.cal) };
  const m = merge(here, there), mj = JSON.stringify(m);
  if (mj != JSON.stringify(merge(here, here)))
    save((st) => {
      const { widget, ...rest } = m;
      return { ...rest, alarms: m.alarms || st.alarms, google: m.google || st.google, defCal: m.defCal || st.defCal, items: [...m.items, ...st.items.filter((i) => i.cal)], ...(widget && widget.t > st.widgetT ? { widget: widget.code, widgetT: widget.t } : {}) };
    });
  if (raw && mj == JSON.stringify(merge(there, there))) return;
  if (mj == vaultSent && raw) return;
  await writeDoc(url, auth, mj);
  vaultSent = mj;
}

// ---- shared calendars ----
// cals/<20 letters>: { name, owner, members: [uid…], people: { uid: { id, role } }, links: { token: role }, json, via }.
// Firebase rules decide who may do what (firebase/firestore.rules): the owner runs it, "edit" changes the items, "view" only reads.
const DOCS = () => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents`;
const dec = (v: any): any =>
  v == null ? null
  : "stringValue" in v ? v.stringValue
  : "arrayValue" in v ? (v.arrayValue.values || []).map(dec)
  : "mapValue" in v ? decF(v.mapValue.fields || {})
  : "integerValue" in v ? +v.integerValue
  : "booleanValue" in v ? v.booleanValue
  : null;
const decF = (f: Record<string, any>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, dec(v)]));
const enc = (x: any): any =>
  typeof x == "string" ? { stringValue: x }
  : Array.isArray(x) ? { arrayValue: { values: x.map(enc) } }
  : x && typeof x == "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, enc(v)])) } }
  : typeof x == "number" ? { integerValue: String(x) }
  : typeof x == "boolean" ? { booleanValue: x }
  : { nullValue: null };
const bq = (uid: string) => "`" + uid + "`"; // a uid as a field name
async function fs(path: string, auth: Record<string, string>, init: RequestInit = {}) {
  const r = await fetch(DOCS() + path, { ...init, headers: { ...auth, "Content-Type": "application/json" } });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    const e: any = new Error(r.status == 403 ? "권한이 없어요." : r.status == 404 ? "찾지 못했어요." : j?.error?.message || "firestore " + r.status);
    e.status = r.status;
    throw e;
  }
  return r.json();
}
const mask = (keys: string[]) => keys.map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
async function auth0() {
  const w = await token();
  if (!accountId()) throw new Error("먼저 로그인해 주세요.");
  return { w, auth: { Authorization: `Bearer ${w.id}` } };
}
const rnd = (n: number) => {
  const c = "abcdefghjkmnpqrstuvwxyz23456789", b = Crypto.getRandomBytes(n);
  return [...b].map((x) => c[x % c.length]).join("");
};

// users/<id> → { uid }: lets the owner find someone by their id
let named = "";
async function myName(w: Who, auth: Record<string, string>) {
  const id = accountId();
  if (!id || named == id) return;
  try {
    await fs(`/users/${id}?currentDocument.exists=false`, auth, { method: "PATCH", body: JSON.stringify({ fields: { uid: { stringValue: w.uid } } }) });
  } catch (e: any) {
    if (e.status != 400 && e.status != 409) throw e; // 400/409: there already
  }
  named = id;
}

async function syncShared(w: Who, auth: Record<string, string>) {
  const rows: any[] = await fs(":runQuery", auth, {
    method: "POST",
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "cals" }], where: { fieldFilter: { field: { fieldPath: "members" }, op: "ARRAY_CONTAINS", value: { stringValue: w.uid } } } } }),
  });
  const list = rows.filter((x) => x.document).map((x) => ({ id: x.document.name.split("/").pop() as string, f: decF(x.document.fields || {}) })).filter((x) => x.id != w.uid);
  const meta: Record<string, Shared> = {};
  roCals.clear();
  for (const { id, f } of list) {
    const role: Role = f.people?.[w.uid]?.role || "view";
    meta[id] = { name: f.name || "공유 캘린더", owner: f.owner, role, people: f.people || {}, links: f.links || {} };
    if (role == "view") roCals.add(id);
  }
  const s = getSaved();
  let items = s.items.filter((i) => !i.cal || meta[i.cal]); // a calendar left or deleted: its items go
  let mod = s.mod, gone = s.gone;
  for (const { id, f } of list) {
    const there: Vault = f.json ? JSON.parse(f.json) : EMPTY;
    const strip = (x: any[]) => x.map(({ cal, ...i }) => i);
    const here: Vault = { ...EMPTY, items: strip(items.filter((i) => i.cal == id)), mod, gone, google: undefined };
    const theirs: Vault = { ...EMPTY, items: there.items || [], mod: there.mod || {}, gone: there.gone || {}, google: undefined };
    const m = merge(here, theirs);
    items = [...items.filter((i) => i.cal != id), ...m.items.map((i) => ({ ...i, cal: id }))];
    mod = { ...mod, ...m.mod };
    gone = { ...gone, ...m.gone };
    // only what is this calendar's goes back to it
    const keys = new Set(m.items.map((i) => "i:" + i.id));
    const ever = new Set([...here.items, ...theirs.items].map((i) => "i:" + i.id));
    const out = JSON.stringify({ ...EMPTY, items: m.items, mod: Object.fromEntries(Object.entries(m.mod).filter(([k]) => keys.has(k))), gone: Object.fromEntries(Object.entries(m.gone).filter(([k]) => k in theirs.gone || ever.has(k))) });
    if (meta[id].role != "view" && JSON.stringify(m.items) != JSON.stringify(merge(theirs, theirs).items))
      await fs(`/cals/${id}?${mask(["json"])}`, auth, { method: "PATCH", body: JSON.stringify({ fields: { json: { stringValue: out } } }) });
  }
  const now = getSaved();
  if (JSON.stringify(items) != JSON.stringify(now.items) || JSON.stringify(meta) != JSON.stringify(now.shared) || JSON.stringify(mod) != JSON.stringify(now.mod) || JSON.stringify(gone) != JSON.stringify(now.gone))
    save((st) => {
      // what was added, changed or deleted here while this ran (the requests take a moment) stays as it is now
      const out = new Map(items.filter((i) => i.cal).map((i) => [i.id, i]));
      for (const i of st.items) if (i.cal && (st.mod["i:" + i.id] ?? 0) > (s.mod["i:" + i.id] ?? 0)) out.set(i.id, i);
      for (const [k, t] of Object.entries(st.gone)) if (k.startsWith("i:") && t > (s.gone[k] ?? 0)) out.delete(k.slice(2));
      const mx = (a: Record<string, number>, b: Record<string, number>) => { const r = { ...a }; for (const [k, t] of Object.entries(b)) if (t > (r[k] ?? 0)) r[k] = t; return r; };
      return { items: [...out.values(), ...st.items.filter((i) => !i.cal)], shared: meta, mod: mx(st.mod, mod), gone: mx(st.gone, gone) };
    });
}

/** a new shared calendar, owned by this account */
export async function makeShared(name: string) {
  const { w, auth } = await auth0();
  const id = rnd(20), me = accountId();
  await fs(`/cals/${id}?currentDocument.exists=false`, auth, {
    method: "PATCH",
    body: JSON.stringify({ fields: { name: enc(name.trim().slice(0, 40) || "공유 캘린더"), owner: enc(w.uid), members: enc([w.uid]), people: enc({ [w.uid]: { id: me, role: "owner" } }), links: { mapValue: { fields: {} } }, json: enc(JSON.stringify(EMPTY)) } }),
  });
  await syncFresh();
  return id;
}
/** the owner changes who is in it: people as it should be */
async function setPeople(id: string, people: Shared["people"], extra: Record<string, any> = {}) {
  const { auth } = await auth0();
  const fields = { members: enc(Object.keys(people)), people: enc(people), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, enc(v)])) };
  await fs(`/cals/${id}?${mask(Object.keys(fields))}`, auth, { method: "PATCH", body: JSON.stringify({ fields }) });
  await syncFresh();
}
/** invite someone by their NongdamTime id */
export async function inviteId(id: string, who: string, role: Role) {
  const { auth } = await auth0();
  const name = who.trim().toLowerCase();
  if (!idOk(name)) throw new Error("아이디를 확인해 주세요.");
  let uid = "";
  try { uid = dec((await fs(`/users/${name}`, auth)).fields?.uid); } catch (e: any) { if (e.status != 404) throw e; }
  if (!uid) throw new Error("없는 아이디예요.");
  const c = getSaved().shared[id];
  if (c.people[uid]) throw new Error("이미 참여 중이에요.");
  await setPeople(id, { ...c.people, [uid]: { id: name, role } });
}
export async function setRole(id: string, uid: string, role: Role | null) {
  const c = getSaved().shared[id], people = { ...c.people };
  if (role) people[uid] = { ...people[uid], role };
  else delete people[uid];
  await setPeople(id, people);
}
export async function renameShared(id: string, name: string) {
  const { auth } = await auth0();
  await fs(`/cals/${id}?${mask(["name"])}`, auth, { method: "PATCH", body: JSON.stringify({ fields: { name: enc(name.trim().slice(0, 40) || "공유 캘린더") } }) });
  await syncFresh();
}
/** an invite link: whoever opens it (with an id) joins with that role */
export async function makeLink(id: string, role: Exclude<Role, "owner">) {
  const { auth } = await auth0();
  const c = getSaved().shared[id];
  const token = Object.entries(c.links).find(([, r]) => r == role)?.[0] || rnd(16);
  if (!c.links[token]) {
    await fs(`/cals/${id}?${mask(["links"])}`, auth, { method: "PATCH", body: JSON.stringify({ fields: { links: enc({ ...c.links, [token]: role }) } }) });
    await syncFresh();
  }
  return `${SITE}/?join=${id}.${token}.${role == "edit" ? "e" : "v"}`;
}
export async function dropLinks(id: string) {
  const { auth } = await auth0();
  await fs(`/cals/${id}?${mask(["links"])}`, auth, { method: "PATCH", body: JSON.stringify({ fields: { links: { mapValue: { fields: {} } } } }) });
  await syncFresh();
}
const parseJoin = (v: string) => {
  const m = v.match(/([a-z0-9]{20})\.([a-z0-9]{16})\.([ev])/);
  return m ? { id: m[1], token: m[2], role: (m[3] == "e" ? "edit" : "view") as Role } : null;
};
export const isJoin = (v: string) => !!parseJoin(v);
const JK = "nd-join";
/** join with an invite link; without an id yet it waits until there is one */
export async function joinLink(v: string) {
  const j = parseJoin(v);
  if (!j) throw new Error("초대 링크가 맞지 않아요.");
  await token();
  if (!accountId()) {
    await kv.set(JK, v);
    return "wait";
  }
  const { w, auth } = await auth0();
  if (getSaved().shared[j.id]) return "in";
  await fs(":commit", auth, {
    method: "POST",
    body: JSON.stringify({
      writes: [{
        update: { name: `projects/${FB.project}/databases/(default)/documents/cals/${j.id}`, fields: { people: { mapValue: { fields: { [w.uid]: enc({ id: accountId(), role: j.role }) } } }, via: enc(j.token) } },
        updateMask: { fieldPaths: [`people.${bq(w.uid)}`, "via"] },
        updateTransforms: [{ fieldPath: "members", appendMissingElements: { values: [enc(w.uid)] } }],
        currentDocument: { exists: true },
      }],
    }),
  }).catch((e) => { throw e.status == 403 || e.status == 404 ? new Error("사용할 수 없는 초대 링크예요.") : e; });
  await kv.set(JK, "");
  await syncFresh();
  return "joined";
}
async function joinWaiting() {
  const v = await kv.get(JK);
  // not awaited: joining syncs again, after the sync this runs in
  if (v) await kv.set(JK, "").then(() => void joinLink(v).catch(() => {}));
}
/** leave a calendar someone else owns */
export async function leaveShared(id: string) {
  const { w, auth } = await auth0();
  await fs(":commit", auth, {
    method: "POST",
    body: JSON.stringify({
      writes: [{
        update: { name: `projects/${FB.project}/databases/(default)/documents/cals/${id}`, fields: {} },
        updateMask: { fieldPaths: [`people.${bq(w.uid)}`] },
        updateTransforms: [{ fieldPath: "members", removeAllFromArray: { values: [enc(w.uid)] } }],
        currentDocument: { exists: true },
      }],
    }),
  });
  await syncFresh();
}
export async function deleteShared(id: string) {
  const { auth } = await auth0();
  await fs(`/cals/${id}`, auth, { method: "DELETE" });
  await syncFresh();
}
/** uid of this account (to find "me" among the people) */
export const myUid = () => who?.uid || "";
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
  if (!Object.keys(fields).length) return;
  await applyTicks(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.stringValue == "1"])), cals);
  // done: empty the list, so a tick is applied once
  await fetch(checksUrl(wid), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: {} }) });
}
/** ticks made on this iPhone's widgets: they wait in the App Group ("pending"), no code or server needed */
async function applyLocalTicks(cals: G.Cal[]) {
  const raw = shelf?.get("pending");
  if (!raw) return;
  let p: Record<string, string> = {};
  try { p = JSON.parse(raw); } catch {}
  shelf!.remove("pending");
  if (Object.keys(p).length) await applyTicks(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v == "1"])), cals);
}
/** tick or untick the to-dos named (by checkKey) as the widget asks */
async function applyTicks(want: Record<string, boolean>, cals: G.Cal[]) {
  const keys = Object.keys(want);
  const first = today().slice(0, 8) + "01", from = addMonths(first, -1), to = plus(addMonths(first, 3), -1);
  let todos = itemsIn(getSaved().items, from, to).filter((e) => e.kind == "todo");
  if (keys.some((k) => !todos.some((e) => checkKey(e) == k)) && G.usable(cals).length)
    todos = todos.concat((await Promise.all(G.usable(cals).map((c) => G.listEvents(c, from, plus(to, 1))))).flat().filter((e) => e.kind == "todo"));
  let google = false;
  for (const k of keys) {
    const e = todos.find((x) => checkKey(x) == k);
    if (e && e.done != want[k]) {
      await toggle(e);
      if (e.src == "google") google = true;
    }
  }
  if (google) afterChecks();
}
/** a whole sync that starts now (after one that is under way) */
async function syncFresh() {
  while (running) await new Promise((r) => setTimeout(r, 100));
  vaultSent = "";
  await syncNow();
  if (syncInfo.vault.startsWith("실패")) throw new Error("동기화하지 못했어요. 인터넷 연결을 확인해 주세요.");
}
async function syncNow() {
  if (running) return void (again = true);
  running = true;
  try {
    try {
      await syncVault();
      syncInfo.vault = "ok " + hhmm();
    } catch (e: any) {
      syncInfo.vault = "실패 " + hhmm() + " " + (e?.message || e);
    }
    // after the vault: the widget may have come with the account. On an iPhone the app's widgets
    // always have a code, so that ticks reach the app and other devices keep them up to date
    if (shelf && !getSaved().widget && syncInfo.vault.startsWith("ok")) save({ widget: newCode(), widgetT: Date.now() });
    try { await applyLocalTicks(calsNow); } catch {}
    const wid = getSaved().widget;
    if (wid) {
      try {
        await applyChecks(wid, calsNow);
      } catch {
        // next time
      }
    }
    let feed: Feed | undefined;
    if (shelf) {
      try {
        shelve((feed = await buildFeed(calsNow)));
      } catch {
        // next time
      }
    }
    if (wid) {
      try {
        const f = feed ?? (await buildFeed(calsNow));
        if (!sent.has(wid) || getSaved().shareHash[wid] != feedHash(f)) {
          await putDoc(wid, JSON.stringify(f));
          sent.add(wid);
          syncInfo.sent = hhmm();
          save((s) => ({ shareHash: { ...s.shareHash, [wid]: feedHash(f) } }));
        }
        syncInfo.err = "";
      } catch (e: any) {
        syncInfo.err = hhmm() + " " + (/403/.test(e?.message || "") ? "위젯을 만든 계정과 달라서 보내지 못했어요" : e?.message || e);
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
