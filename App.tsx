import { DMMono_400Regular } from "@expo-google-fonts/dm-mono";
import { InterTight_300Light, InterTight_400Regular, InterTight_600SemiBold, InterTight_700Bold, useFonts } from "@expo-google-fonts/inter-tight";
import * as Clipboard from "expo-clipboard";
import * as Google from "expo-auth-session/providers/google";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, AppState, Dimensions, Easing, KeyboardAvoidingView, RefreshControl, Linking, Modal, Platform, PanResponder, Pressable, ScrollView, Share, TextInput, View, useWindowDimensions } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { EditSheet } from "./src/components/EditSheet";
import { Drag, EntryRow } from "./src/components/EntryRow";
import { useBack, useInk } from "./src/components/ink";
import { Hit, MonthGrid } from "./src/components/MonthGrid";
import { Btn, Fab, Seg, T } from "./src/components/ui";
import { copyEntry, movable, moveEntry, remove, setCals as setActionCals, toggle } from "./src/lib/actions";
import { MON, addMonths, dd, gridRange, longDay, md, plus, today } from "./src/lib/date";
import * as G from "./src/lib/google";
import * as IOS from "./src/lib/ios";
import { ALL_DAY, TIMED, askAlarms, planAlarms, setBadge } from "./src/lib/notify";
import { BIO, canLock, lockAvailable, unlock } from "./src/lib/lock";
import Constants from "expo-constants";
import { find } from "./src/lib/search";
import { Entry, ORD, annsIn, itemsIn, late } from "./src/lib/model";
import { Prefs, addAnns, ensureTags, flush, getSaved, loadSaved, save, setGoogle, setPref, useSaved } from "./src/lib/store";
import { FONT, useTheme } from "./src/lib/theme";
import * as SP from "./src/lib/share";
import { readAnns, vcardLines } from "./src/lib/importAnns";
import * as CT from "./src/lib/contacts";


WebBrowser.maybeCompleteAuthSession();

export default function App() {
  const [fonts] = useFonts({ InterTight_300Light, InterTight_400Regular, InterTight_600SemiBold, InterTight_700Bold, DMMono_400Regular });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all([loadSaved(), G.loadToken()])
      .then(() => G.takeWebToken())
      .then(async (got) => {
        if (G.account()) setGoogle(G.account(), got ? G.grant() : undefined);
        if (got) return;
        // the account's Google sign-in, made on another device (or here before): no trip to Google
        if (G.adopt(getSaved().google)) return;
        // leaving for Google (and straight back): wait here
        if (G.renewWebSignIn()) return new Promise(() => {});
        // signed in to the account here but not to Google: connect the account's Google again
        if ((await SP.loadAccount()) && !G.adopt(getSaved().google) && G.webResume(getSaved().google.email)) return new Promise(() => {});
      })
      .finally(() => setReady(true));
  }, []);
  return (
    <SafeAreaProvider>
      {fonts && ready ? <Gate><Home /></Gate> : <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator /></View>}
    </SafeAreaProvider>
  );
}

/** with the lock on, the app stays covered until Face ID says so: at start and each time it comes back from the background */
function Gate({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const [locked, setLocked] = useState(() => lockAvailable() && getSaved().prefs.lock);
  const busy = useRef(false);
  const ask = async () => {
    if (busy.current) return;
    busy.current = true;
    if (await unlock()) setLocked(false);
    busy.current = false;
  };
  useEffect(() => {
    if (locked) ask();
    const s = AppState.addEventListener("change", (st) => {
      if (!lockAvailable() || !getSaved().prefs.lock) return;
      // "inactive" comes with Face ID itself, so only leaving for the background locks
      if (st == "background") setLocked(true);
      if (st == "active") setLocked((l) => { if (l) ask(); return l; });
    });
    return () => s.remove();
  }, []);
  return (
    <View style={{ flex: 1 }}>
      {children}
      {locked && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", gap: 16 }}>
          <T style={{ fontSize: 22, letterSpacing: -0.8 }}>NongdamTime</T>
          <Btn kind="solid" label="잠금 해제" onPress={ask} />
        </View>
      )}
    </View>
  );
}

const srcOf = (e: Entry) => (e.ann || e.hol ? "days" : e.src == "device" ? (e.cal.startsWith("sc:") ? e.cal : e.todo ? "todo" : "device") : e.cal);
const ROLE: Record<string, string> = { owner: "소유자", edit: "편집", view: "보기만" };

function Home() {
  const t = useTheme();
  const ins = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const back = useBack();
  const ink = useInk();
  const saved = useSaved();
  const [now, setNow] = useState(today());
  const [sel, setSel] = useState(now);
  const [cur, setCur] = useState(now.slice(0, 7) + "-01");
  // the projects picked (from the search), shown together; one picked can be shared
  const [tagSel, setTagSel] = useState<string[]>([]);
  const tag = tagSel.length == 1 ? tagSel[0] : null;
  const tagLab = tagSel.join(", ");
  const flipTag = (g: string) => setTagSel((v) => (v.includes(g) ? v.filter((x) => x != g) : [...v, g]));
  const [cals, setCals] = useState<G.Cal[]>([]);
  const [cache, setCache] = useState<Record<string, Entry[]>>({});
  const [msg, setMsg] = useState("");
  // copy, cut and paste; and an entry of the day's list dragged onto a day of the month
  const [clip, setClip] = useState<{ e: Entry; cut: boolean } | null>(null);
  const [hold, setHold0] = useState<{ e?: Entry; day?: string } | null>(null);
  const holdAt = useRef(0);
  const setHold = (h: { e?: Entry; day?: string } | null) => { if (h) holdAt.current = Date.now(); setHold0(h); };
  const [drag, setDrag] = useState<{ e: Entry; x: number; y: number; to: string | null; flip?: number } | null>(null);
  const hitRef = useRef<Hit | null>(null), dragRef = useRef(drag), scrollY = useRef(0);
  dragRef.current = drag;
  const [signed, setSigned] = useState(G.signedIn());
  const [menu, setMenu] = useState(false);
  const [vis, setVis] = useState(false);
  // this month's projects, to pick which to see
  const [projOpen, setProjOpen] = useState(false);
  const [pull, setPull] = useState(0);
  // search: a field just above the month, out of sight until the page is pulled down a little
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; list: Entry[]; busy: boolean }>({ q: "", list: [], busy: false });
  const [wid, setWid] = useState<{ open: boolean; busy: boolean; msg: string; arm: boolean; code?: boolean }>({ open: false, busy: false, msg: "", arm: false });
  const [fresh, setFresh] = useState(false);
  const [acct, setAcct] = useState({ open: false, busy: false, msg: "", id: "", pw: "", me: "", arm: false, ready: false, del: false, mail: "", mailEdit: false, email: "", pwEdit: false, pw2: "" });
  useEffect(() => { SP.loadAccount().then((me) => setAcct((o) => ({ ...o, me, ready: true }))); }, []);
  // the recovery email, shown partly hidden in the account sheet
  useEffect(() => {
    if (!acct.open || !acct.me || !SP.recoverReady()) return;
    SP.recoveryMail().then((mail) => setAcct((o) => ({ ...o, mail })), () => {});
  }, [acct.open, acct.me]);
  const accDone = (msg: string) => {
    setAcct((o) => ({ ...o, busy: false, pw: "", msg, me: SP.accountId(), arm: false, del: false, mailEdit: false, email: "", mail: "", pwEdit: false, pw2: "" }));
    // the account's Google calendar comes back by itself (on the web, a quick trip to Google and back)
    if (SP.accountId() && !G.signedIn() && !G.adopt(getSaved().google) && G.webResume(getSaved().google.email)) return;
    setSigned(G.signedIn());
    boot();
  };
  const [sc, setSc] = useState({ open: false, id: "", name: "", who: "", role: "edit" as "edit" | "view", busy: false, msg: "", arm: false, join: "" });
  const scRun = async (f: () => Promise<any>, ok: string) => {
    setSc((o) => ({ ...o, busy: true, msg: "" }));
    try { const r = await f(); setSc((o) => ({ ...o, busy: false, arm: false, msg: typeof r == "string" && r.startsWith("http") ? r : ok })); return r ?? true; }
    catch (e: any) { setSc((o) => ({ ...o, busy: false, arm: false, msg: e?.message || "하지 못했어요." })); }
  };
  // connecting other calendars: Google's, the iPhone's (Apple)
  const [ext, setExt] = useState({ open: false, msg: "" });
  const dropCals = (keep: (c: G.Cal) => boolean) => { const l = cals.filter(keep); setCals(l); setActionCals(l); setCache({}); };
  const googleOff = async () => { await G.signOut(); setGoogle(""); setSigned(false); dropCals((c) => IOS.isIos(c.id)); };
  // the Google account's calendars and its to-do lists are connected each on its own (one sign-in for both)
  const gOn = async (w: "cal" | "tasks") => {
    const u = getSaved().gParts;
    // signed in for the other part: Google is asked again, for this part's permission too
    save({ gParts: signed ? { ...u, [w]: true } : { cal: w == "cal", tasks: w == "tasks" } });
    await flush();
    setExt({ open: false, msg: "" });
    if (Platform.OS == "web") return G.webSignIn(false, signed ? G.account() : "");
    if (G.nativeReady()) return gNative();
    setGAsk(true); // the request is made again with the new permissions: prompt once it is ready
  };
  // Android: Google's own account sheet (Google no longer lets a new Android client come back from the browser)
  const gNative = async () => {
    try {
      const email = await G.nativeSignIn();
      setGoogle(email); // a sign-in made on another device (its refresh token) is kept in the account
      setSigned(true);
      boot();
    } catch (e: any) {
      if (e?.message != "cancelled") setMsg("구글에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  };
  const gOff = async (w: "cal" | "tasks") => {
    const n = { ...getSaved().gParts, [w]: false };
    // neither left: sign out of Google
    if (!n.cal && !n.tasks) { save({ gParts: { cal: true, tasks: false } }); return googleOff(); }
    save({ gParts: n });
    dropCals((c) => (w == "cal" ? IOS.isIos(c.id) || G.isGt(c.id) : !G.isGt(c.id)));
  };
  const appleOn = async () => {
    if (!(await IOS.connect().catch(() => false))) return setExt((o) => ({ ...o, msg: Platform.OS == "android" ? "캘린더 권한이 꺼져 있어요. 설정 > 애플리케이션 > NongdamTime > 권한에서 캘린더를 허용해 주세요." : "캘린더 접근이 꺼져 있어요. 설정 앱 > 개인정보 보호 및 보안 > 캘린더에서 NongdamTime을 허용해 주세요." }));
    IOS.setOn(true); save({ ios: true }); setExt({ open: false, msg: "" });
    bootRef.current();
  };
  const appleOff = () => { IOS.setOn(false); save({ ios: false }); dropCals((c) => !IOS.isIos(c.id) || IOS.isRem(c.id)); };
  // the Reminders' lists, as places for to-dos: connected on their own
  const remOn = async () => {
    if (!(await IOS.connectReminders())) return setExt((o) => ({ ...o, msg: "미리 알림 접근이 꺼져 있어요. 설정 앱 > 개인정보 보호 및 보안 > 미리 알림에서 NongdamTime을 허용해 주세요." }));
    IOS.setRemOn(true); save({ iosRem: true }); setExt({ open: false, msg: "" });
    bootRef.current();
  };
  const remOff = () => { IOS.setRemOn(false); save({ iosRem: false }); dropCals((c) => !IOS.isRem(c.id)); };
  const [lnk, setLnk] = useState({ open: false, busy: false, msg: "", text: "" });
  const scroll = useRef<any>(null);
  const [imp, setImp] = useState<{ open: boolean; text: string; msg: string }>({ open: false, text: "", msg: "" });
  const [dayOpen, setDayOpen] = useState(false);
  const [edit, setEdit] = useState<{ open: boolean; entry: Entry | null; undated?: boolean }>({ open: false, entry: null });
  // the to-do page, in place of the month
  const [todos, setTodos] = useState(() => getSaved().prefs.start == "todo");
  const [share, setShare] = useState<{ open: boolean; text: string; info: string }>({ open: false, text: "", info: "" });
  const [page, setPage] = useState<{ busy: boolean; msg: string; arm: boolean }>({ busy: false, msg: "", arm: false });
  const turn = useRef(0);

  // ---- Google sign-in ----
  const gScopes = useMemo(() => G.scopes(), [saved.gParts?.cal, saved.gParts?.tasks]);
  const [gAsk, setGAsk] = useState(false);
  const [req, res, prompt] = Google.useAuthRequest({
    iosClientId: G.CLIENT.ios || undefined,
    androidClientId: G.CLIENT.android || undefined,
    webClientId: G.CLIENT.web || undefined,
    clientId: G.clientId() || "none",
    scopes: gScopes,
    extraParams: { access_type: "offline", prompt: "consent", ...(getSaved().google.email ? { login_hint: getSaved().google.email } : {}) },
  });
  useEffect(() => {
    if (gAsk && req && gScopes.every((x) => req.scopes?.includes(x))) { setGAsk(false); prompt(); }
  }, [gAsk, req, gScopes]);
  useEffect(() => {
    if (res?.type != "success" || !res.authentication) return;
    const a = res.authentication;
    fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${a.accessToken}` } })
      .then((r) => r.json()).catch(() => ({}))
      .then((u) => G.setToken(a, u?.email).then(() => u?.email && setGoogle(u.email, G.grant())))
      .then(() => { setSigned(true); boot(); });
  }, [res]);

  // ---- loading ----
  const load = useCallback(async (c0: string, all = cals) => {
    const list = G.usable(all);
    if (!list.length) return;
    // from the Sunday before the month, a week more than it shows: right whichever day the weeks start on
    const my = ++turn.current, [s, n] = gridRange(c0);
    const out = await Promise.allSettled(list.map((c) => G.listEvents(c, s, plus(s, n * 7 + 7))));
    if (my != turn.current) return;
    const bad = out.find((r) => r.status == "rejected") as PromiseRejectedResult | undefined;
    setCache((old) => ({ ...old, [c0]: out.flatMap((r, i) => (r.status == "fulfilled" ? r.value : (old[c0] || []).filter((e) => e.cal == list[i].id))) }));
    setMsg(bad ? G.why(bad.reason) : "");
    if (bad?.reason instanceof G.GErr && bad.reason.code == "auth") setSigned(false);
  }, [cals]);
  // the calendars to load: Google's while connected, then the iPhone's (without those of the same Google account)
  const boot = useCallback(async () => {
    if (!G.ready()) return;
    setMsg(G.signedIn() ? "구글 캘린더를 불러오는 중…" : "캘린더를 불러오는 중…");
    let list: G.Cal[] = [], bad: any = null;
    if (G.signedIn())
      try { list = await G.listCalendars(); }
      catch (e) { bad = e; if (e instanceof G.GErr && e.code == "auth") setSigned(false); }
    if (IOS.isOn() || IOS.isRemOn()) list = list.concat(await IOS.listCalendars(G.signedIn() ? G.account() : "").catch(() => []));
    setCals(list); setActionCals(list);
    setMsg("");
    await load(cur, list);
    if (bad) setMsg(G.why(bad));
    SP.syncSoon(list, 300);
  }, [cur, load]);
  const bootRef = useRef(boot); bootRef.current = boot;
  // the iPhone's calendars, when they were connected here before
  useEffect(() => {
    const s = getSaved();
    if (!s.ios && !s.iosRem) return;
    Promise.all([s.ios ? IOS.allowed() : false, s.iosRem ? IOS.remAllowed() : false]).then(([a, r]) => {
      IOS.setOn(a); IOS.setRemOn(r);
      if (s.ios && !a) save({ ios: false });
      if (s.iosRem && !r) save({ iosRem: false });
      if (a || r) bootRef.current();
    });
  }, []);
  // the home-screen app can keep running an old version for days: when a newer one is on the site, load it
  useEffect(() => {
    if (Platform.OS != "web") return;
    const check = async () => {
      try {
        const mine = [...document.scripts].map((x) => x.src).find((x) => /\/_expo\/static\/js\/web\/index-/.test(x));
        const html = await (await fetch(location.pathname + "?v=" + Date.now(), { cache: "no-store" })).text();
        const now = html.match(/_expo\/static\/js\/web\/index-[a-f0-9]+\.js/)?.[0];
        // once for each new version, so a stale copy on the way cannot make it reload again and again
        if (mine && now && !mine.endsWith(now) && sessionStorage.getItem("reloaded") != now) {
          sessionStorage.setItem("reloaded", now);
          location.reload();
        }
      } catch {}
    };
    check();
    const s = AppState.addEventListener("change", (st) => st == "active" && check());
    return () => s.remove();
  }, []);
  useEffect(() => { boot(); }, []);
  // a Google sign-in that comes with the account (made on another device): use it here too
  useEffect(() => {
    if (G.adopt(saved.google)) { setSigned(true); boot(); }
  }, [saved.google.rt]);
  // a sign-in that Google no longer takes: drop it in the account, so a tap connects again
  useEffect(() => { G.onDead(() => { save({ google: { email: getSaved().google.email, t: Date.now() } }); setSigned(false); }); }, []);
  // opened from …/?widget=<code>: this device (and the account) keeps that widget up to date
  useEffect(() => {
    if (Platform.OS != "web") return;
    const code = new URLSearchParams(location.search).get("widget") || "";
    if (!code) return;
    history.replaceState(null, "", location.pathname);
    if (!SP.isWidgetCode(code)) return;
    SP.takeWidget(code).then(() => setWid({ open: true, code: true, busy: false, arm: false, msg: SP.syncInfo.err ? "위젯을 연결하지 못했어요. 잠시 후 다시 해 주세요." : "이 기기에 위젯을 연결했어요." }));
  }, []);
  // opened from a shared calendar's invite link (…/?join=…): join it (after logging in, if need be)
  useEffect(() => {
    if (Platform.OS != "web" || !/[?&]join=/.test(location.search)) return;
    const v = location.search;
    history.replaceState(null, "", location.pathname);
    setSc((o) => ({ ...o, open: true, id: "", busy: true, msg: "초대받은 캘린더에 들어가는 중…" }));
    SP.joinLink(v)
      .then((r) => {
        if (r == "wait") { setSc((o) => ({ ...o, open: false, busy: false })); setAcct((o) => ({ ...o, open: true, msg: "공유 캘린더 초대가 있어요. 로그인하면 바로 참여됩니다." })); }
        else setSc((o) => ({ ...o, busy: false, msg: r == "in" ? "이미 참여한 캘린더예요." : "참여했어요." }));
      })
      .catch((e) => setSc((o) => ({ ...o, busy: false, msg: e?.message || "참여하지 못했어요." })));
  }, []);
  // opened from a "같이 쓰기" link (…/?link=<code>): join that calendar, then take the code out of the address
  useEffect(() => {
    if (Platform.OS != "web" || !/[?&]link=/.test(location.search)) return;
    const code = location.search;
    history.replaceState(null, "", location.pathname);
    setLnk({ open: true, busy: true, msg: "연결하는 중…", text: "" });
    SP.joinCode(code)
      .then(() => setLnk({ open: true, busy: false, msg: "연결했어요.", text: "" }))
      .catch((e) => setLnk({ open: true, busy: false, msg: e?.message || "연결하지 못했어요.", text: "" }));
  }, []);
  // the phone's contacts: their birthdays come in at start and each time the app comes back (only once allowed)
  useEffect(() => {
    if (!CT.contactsAvailable()) return;
    const run = () => CT.syncContacts().then((n) => n > 0 && SP.syncSoon()).catch(() => {});
    run();
    const s = AppState.addEventListener("change", (st) => st == "active" && run());
    return () => s.remove();
  }, []);
  useEffect(() => { load(cur); }, [cur]);
  useEffect(() => {
    const s = AppState.addEventListener("change", (st) => {
      if (st == "active") { setNow(today()); load(cur); SP.syncSoon(); }
    });
    return () => s.remove();
  }, [cur, load]);

  // ---- what is shown ----
  const sources = useMemo(() => [["device", "내 캘린더"], ...cals.filter((c) => !c.hol).map((c) => [c.id, G.label(c)]), ...Object.entries(saved.shared).map(([id, c]) => ["sc:" + id, "공유 · " + c.name]), ["days", "휴일·기념일"], ["todo", "할일"]] as [string, string][], [cals, saved.shared]);
  // a calendar or list connected later is shown, even while only some are picked in the menu
  useEffect(() => {
    const ids = sources.map((x) => x[0]), seen = getSaved().seenSrc || [];
    const fresh = ids.filter((id) => !seen.includes(id));
    if (!fresh.length) return;
    const s = getSaved();
    // the first time, only the to-do lists (new in this version) count as new
    const add = seen.length ? fresh : fresh.filter((id) => G.isTaskList(id));
    save({ seenSrc: [...seen, ...fresh], ...(s.only.length && add.length ? { only: [...s.only, ...add] } : {}) });
  }, [sources]);
  const picked = useMemo(() => {
    const ids = sources.map((s) => s[0]), on = saved.only.filter((x) => ids.includes(x));
    return on.length ? new Set(on) : null;
  }, [sources, saved.only]);
  const [gs, gn] = gridRange(cur, saved.weekMon);
  const live = useMemo(() => {
    const z = plus(gs, gn * 7 - 1);
    return (cache[cur] || []).concat(itemsIn(saved.items, gs, z), annsIn(saved.anns, gs, z)).filter((e) => !picked || picked.has(srcOf(e)));
  }, [cache, cur, saved.items, saved.anns, saved.shared, picked]);
  const shown = useMemo(() => live.filter((e) => (e.hol ? !tagSel.length : !tagSel.length || tagSel.includes(e.tag))), [live, tagSel]);
  // the to-do page, like a reminders list: what is late, then by day, then what has no day; a repeating one by its next day
  // which list: what is left, or what is done (and, there, the lines picked for deleting)
  const [doneTab, setDoneTab] = useState(false);
  const [pick, setPick] = useState<Set<string> | null>(null);
  const [wipe, setWipe] = useState({ arm: "", busy: false });
  // a to-do just ticked stays a moment, struck through, before it leaves the list
  const [linger, setLinger] = useState<Set<string>>(new Set());
  const todoAll = useMemo(() => {
    const n = today(), a = plus(n, -365), z = plus(n, 365);
    const got = new Map<string, Entry>(), done: Entry[] = [];
    const take = (e: Entry) => {
      if (!e.todo || (picked && !picked.has(srcOf(e))) || (tagSel.length && !tagSel.includes(e.tag))) return;
      if (e.done && !e.rec && !got.has("d" + e.id + e.cal)) { got.set("d" + e.id + e.cal, e); done.push(e); }
      if (e.done && !linger.has(e.id + e.cal)) return;
      // a series shows only its next day not done, from today on
      if (e.rec && (e.s < n || (e.done && !linger.has(e.id + e.cal)))) return;
      const k = e.rec ? "r" + (e.mid || e.id.split("@")[0]) + e.cal : e.id + e.cal;
      const o = got.get(k);
      if (!o || e.s < o.s) got.set(k, e);
    };
    itemsIn(saved.items, a, z).forEach(take);
    Object.values(cache).flat().forEach(take);
    const left = [...got.entries()].filter(([k]) => k[0] != "d").map(([, e]) => e)
      .sort((p, q) => (!p.s ? 1 : 0) - (!q.s ? 1 : 0) || p.s.localeCompare(q.s) || (p.made || 0) - (q.made || 0));
    done.sort((p, q) => (q.s || "9").localeCompare(p.s || "9") || (q.made || 0) - (p.made || 0));
    return { left, done };
  }, [saved.items, saved.shared, cache, picked, tagSel, linger, now]);
  const todoList = todoAll.left, doneList = todoAll.done;
  const todoLeft = todoList.filter((e) => !e.done).length;
  // the app's icon: the to-dos left up to today
  const pf = saved.prefs, [lockMsg, setLockMsg] = useState(""), [setRow, setSetRow] = useState("");
  const dueNow = todoList.filter((e) => !e.done && !!e.s && e.s <= now).length;
  useEffect(() => { setBadge(pf.badge ? dueNow : 0); }, [pf.badge, dueNow]);
  const offs = useMemo(() => new Set((cache[cur] || []).filter((e) => e.hol && e.off).map((e) => e.s)), [cache, cur]);
  const tagList = useMemo(() => [...new Set([...live.filter((e) => !e.hol && e.tag).map((e) => e.tag), ...tagSel])].sort((p, q) => (saved.tags[p] ?? 0) - (saved.tags[q] ?? 0)), [live, tagSel, saved.tags]);
  useEffect(() => { ensureTags(live.map((e) => e.tag)); }, [live]);
  // keep share pages in step with what is kept on the phone
  useEffect(() => { SP.syncSoon(cals); }, [saved.items, saved.hues, saved.anns, saved.defCal]);
  useEffect(() => {
    const n = q.trim();
    if (!n) return setFound({ q: "", list: [], busy: false });
    setFound((o) => ({ ...o, busy: true }));
    const h = setTimeout(() => find(n, cals, getSaved().items, getSaved().anns).then((list) => setFound({ q: n, list, busy: false }), () => setFound({ q: n, list: [], busy: false })), 350);
    return () => clearTimeout(h);
  }, [q, cals, saved.items, saved.anns]);
  // the search field starts hidden above the top
  // search: the ‹ 오늘 › row turns into the field
  const [searching, setSearching] = useState(false);
  const closeSearch = () => { setQ(""); setSearching(false); }; // while the page is still taking shape, keep the field hidden
  // reminders: planned again a moment after anything changes, and each time the app comes back
  useEffect(() => {
    if (Platform.OS == "web") return;
    const h = setTimeout(() => planAlarms(cals), 1500);
    return () => clearTimeout(h);
  }, [saved.items, saved.alarms, cals]);
  useEffect(() => {
    if (Platform.OS == "web") return;
    const s = AppState.addEventListener("change", (st) => st == "active" && planAlarms(cals));
    return () => s.remove();
  }, [cals]);
  // a to-do ticked on the widget, done in Google: show it
  useEffect(() => { SP.onChecks(() => load(cur)); }, [load, cur]);
  const flip = (id: string) => { const p = new Set(picked || sources.map((x) => x[0])); p.has(id) ? p.delete(id) : p.add(id); if (!p.size) return; save({ only: p.size == sources.length ? [] : [...p] }); };
  const reveal = (id: string) => { if (picked && !picked.has(id)) save({ only: [...saved.only, id] }); };

  // pull down to refresh: the native control on phones, touches on the web
  const refresh = async () => {
    if (fresh) return;
    setFresh(true);
    try {
      setNow(today());
      if (Platform.OS == "web" && G.expired()) return G.webSignIn(true);
      if (G.ready()) await boot();
      SP.syncSoon(cals, 300);
    } finally { setFresh(false); }
  };
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  useEffect(() => {
    if (Platform.OS != "web") return;
    const node: HTMLElement | null = (scroll.current as any)?.getScrollableNode?.();
    if (!node) return;
    let y0 = -1, x0 = 0, d = 0;
    const start = (e: TouchEvent) => { y0 = node.scrollTop <= 0 && e.touches.length == 1 ? e.touches[0].clientY : -1; x0 = e.touches[0]?.clientX ?? 0; d = 0; };
    const move = (e: TouchEvent) => {
      if (y0 < 0) return;
      d = Math.max(0, e.touches[0].clientY - y0);
      // a sideways drag turns the month; it is no pull
      if (node.scrollTop > 0 || Math.abs(e.touches[0].clientX - x0) > d) { y0 = -1; d = 0; }
      setPull(Math.min(90, d * 0.5));
    };
    const end = () => { if (y0 >= 0 && d * 0.5 >= 60) refreshRef.current(); y0 = -1; d = 0; setPull(0); };
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: true });
    node.addEventListener("touchend", end);
    node.addEventListener("touchcancel", end);
    return () => { node.removeEventListener("touchstart", start); node.removeEventListener("touchmove", move); node.removeEventListener("touchend", end); node.removeEventListener("touchcancel", end); };
  }, []);

  // while an entry is dragged the picked day (and its list, where the drag began) stays
  const go = (n: number) => { const c = addMonths(cur, n); setCur(c); if (!dragRef.current) setSel(c.slice(0, 7) == now.slice(0, 7) ? now : c); };
  const goRef = useRef(go); goRef.current = go;
  const goToday = () => { const n = today(); setNow(n); setSel(n); setCur(n.slice(0, 7) + "-01"); setTodos(false); closeSearch(); };
  // opened from the month widget (nongdam://month/2027-02): the month it was showing
  const openRef = useRef((_?: string | null) => {});
  openRef.current = (url) => {
    const m = url?.match(/month\/(\d{4}-\d{2})/)?.[1];
    if (!m) return;
    const n = today();
    setNow(n); setCur(m + "-01"); setSel(m == n.slice(0, 7) ? n : m + "-01"); setTodos(false); closeSearch();
  };
  useEffect(() => {
    if (Platform.OS == "web") return;
    Linking.getInitialURL().then((u) => openRef.current(u)).catch(() => {});
    const sub = Linking.addEventListener("url", ({ url }) => openRef.current(url));
    return () => sub.remove();
  }, []);
  // the month slides out and the next one slides in
  const slideX = useRef(new Animated.Value(0)).current, fade = useRef(new Animated.Value(1)).current;
  const slideRef = useRef(false);
  const slide = (n: number) => {
    if (slideRef.current) return;
    slideRef.current = true;
    const w = Math.min(width, 900) * 0.25, ease = Easing.out(Easing.cubic);
    Animated.parallel([
      Animated.timing(slideX, { toValue: -n * w, duration: 140, easing: Easing.in(Easing.quad), useNativeDriver: Platform.OS != "web" }),
      Animated.timing(fade, { toValue: 0, duration: 140, useNativeDriver: Platform.OS != "web" }),
    ]).start(() => {
      goRef.current(n);
      slideX.setValue(n * w);
      Animated.parallel([
        Animated.timing(slideX, { toValue: 0, duration: 260, easing: ease, useNativeDriver: Platform.OS != "web" }),
        Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: Platform.OS != "web" }),
      ]).start(() => (slideRef.current = false));
    });
  };
  const slideFn = useRef(slide); slideFn.current = slide;
  // a finger's sideways drag: the month follows it, then turns over (or goes back if the drag was short)
  const settle = () => Animated.parallel([Animated.spring(slideX, { toValue: 0, useNativeDriver: Platform.OS != "web" }), Animated.timing(fade, { toValue: 1, duration: 150, useNativeDriver: Platform.OS != "web" })]).start();
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => !slideRef.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > 1.5 * Math.abs(g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => {
      if (slideRef.current) return;
      slideX.setValue(g.dx * 0.85);
      fade.setValue(1 - Math.min(0.5, Math.abs(g.dx) / 500));
    },
    onPanResponderRelease: (_, g) => {
      if (slideRef.current) return;
      if (Math.abs(g.dx) > 60 || Math.abs(g.vx) > 0.5) slideFn.current(g.dx < 0 ? 1 : -1);
      else settle();
    },
    onPanResponderTerminate: () => settle(),
  })).current;
  // a trackpad's two-finger sideways drag anywhere on the page: the month follows the fingers, then turns over
  const gridRef = useRef<any>(null);
  const wheelOff = useRef(false);
  wheelOff.current = todos || searching || !!q.trim();
  useEffect(() => {
    if (Platform.OS != "web" || typeof window == "undefined") return;
    const el = window;
    // keep the browser from going back a page on a sideways swipe
    document.documentElement.style.overscrollBehaviorX = "none";
    document.body.style.overscrollBehaviorX = "none";
    let acc = 0, spent = false, quiet: any;
    const onWheel = (ev: WheelEvent) => {
      if (Math.abs(ev.deltaX) <= Math.abs(ev.deltaY) && !acc) return; // up and down: the page scrolls
      // not over a sheet or popup, nor on the to-do page or the search
      const node: HTMLElement | null = (scroll.current as any)?.getScrollableNode?.();
      if (wheelOff.current || !node || !node.contains(ev.target as Node)) return;
      ev.preventDefault();
      clearTimeout(quiet);
      // after a turn, the rest of the swipe (and its momentum) is spent until the fingers rest
      quiet = setTimeout(() => {
        if (!spent && acc) Animated.parallel([Animated.spring(slideX, { toValue: 0, useNativeDriver: false }), Animated.timing(fade, { toValue: 1, duration: 150, useNativeDriver: false })]).start();
        acc = 0; spent = false;
      }, spent ? 260 : 140);
      if (spent || slideRef.current) return;
      acc += ev.deltaX;
      slideX.setValue(-Math.max(-160, Math.min(160, acc * 0.7)));
      fade.setValue(1 - Math.min(0.5, Math.abs(acc) / 400));
      if (Math.abs(acc) > 110) {
        spent = true;
        slideFn.current(acc > 0 ? 1 : -1);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => { el.removeEventListener("wheel", onWheel); clearTimeout(quiet); };
  }, []);

  const tick = async (e: Entry) => {
    if (e.locked) return setEdit({ open: true, entry: e });
    try { await toggle(e); if (e.src == "google") load(cur); SP.syncSoon(cals); } catch (err) { setMsg("체크를 저장하지 못했어요. " + G.why(err)); }
  };
  const tickLater = (e: Entry) => {
    const k = e.id + e.cal;
    if (!e.done) { setLinger((l) => new Set(l).add(k)); setTimeout(() => setLinger((l) => { const m = new Set(l); m.delete(k); return m; }), 1600); }
    tick(e);
  };
  const drop = async (list: Entry[]) => {
    setWipe({ arm: "", busy: true });
    let bad = 0;
    for (const e of list) { try { await remove(e, "one"); } catch { bad++; } }
    setWipe({ arm: "", busy: false });
    setPick(null);
    if (bad) setMsg(`${bad}개를 삭제하지 못했어요.`);
    after("", "");
  };
  const put = async (e: Entry, to: string, cut: boolean) => {
    try {
      if (cut) { if (!movable(e)) throw new Error("이 일정은 옮길 수 없어요."); await moveEntry(e, to); }
      else await copyEntry(e, to);
      after(to, "");
    } catch (err) { setMsg((cut ? "일정을 옮기지 못했어요. " : "일정을 붙여넣지 못했어요. ") + G.why(err)); }
  };
  const paste = (day: string) => {
    if (!clip) return;
    const { e, cut } = clip;
    setHold(null);
    if (cut) setClip(null);
    put(e, day, cut);
  };
  // a finger held near the top or bottom of the screen scrolls the page, so the month can be reached from far down
  const auto = useRef({ x: 0, y: 0, side: 0, since: 0, timer: 0 as any });
  const edge = () => {
    const a = auto.current, h = Dimensions.get("window").height;
    // held at the month's left or right edge: the month turns, and again while it is held there
    const side = dragRef.current ? hitRef.current?.side(a.x, a.y) ?? 0 : 0;
    if (side != a.side) { a.side = side; a.since = Date.now(); setDrag((d) => d && { ...d, flip: side }); }
    else if (side && Date.now() - a.since > 600 && !slideRef.current) {
      a.since = Date.now() + 400;
      slideFn.current(side);
      setTimeout(() => { hitRef.current?.measure(); setDrag((d) => d && { ...d, to: hitRef.current?.at(d.x, d.y) ?? null }); }, 450);
    }
    const v = a.y < 140 ? -Math.ceil((140 - a.y) / 8) : a.y > h - 120 ? Math.ceil((a.y - (h - 120)) / 8) : 0;
    if (!v || !dragRef.current) return;
    const top = Math.max(0, scrollY.current + v);
    if (top == scrollY.current) return;
    scrollY.current = top;
    scroll.current?.scrollTo({ y: top, animated: false });
    hitRef.current?.measure();
    setDrag((d) => d && { ...d, to: hitRef.current?.at(d.x, d.y) ?? null });
  };
  const dragger: Drag = {
    begin: (e, x, y) => { hitRef.current?.measure(); setDrag({ e, x, y, to: null, flip: 0 }); Object.assign(auto.current, { x, y, side: 0 }); clearInterval(auto.current.timer); auto.current.timer = setInterval(edge, 16); },
    move: (x, y) => { auto.current.x = x; auto.current.y = y; setDrag((d) => d && { ...d, x, y, to: hitRef.current?.at(x, y) ?? null }); },
    cancel: () => { clearInterval(auto.current.timer); setDrag(null); },
    end: (x, y) => {
      clearInterval(auto.current.timer);
      const to = hitRef.current?.at(x, y) ?? null, d = dragRef.current;
      setDrag(null);
      if (d && to && to != d.e.s) put(d.e, to, true);
    },
  };
  const rowOf = (e: Entry) => <EntryRow key={e.id + e.cal} e={e} onOpen={() => setEdit({ open: true, entry: e })} onTick={() => tick(e)} onHold={() => setHold({ e })} drag={movable(e) ? dragger : undefined} />;
  const dayList0 = shown.filter((e) => e.s && e.s <= sel && e.f >= sel).sort((p, q) => ORD[p.kind] - ORD[q.kind] || late(p, q) || p.st.localeCompare(q.st));
  // the line being dragged stays in the list even when the month turns under it (its touch lives there)
  const dayList = drag && drag.e.s && !dayList0.some((e) => e.id + e.cal == drag.e.id + drag.e.cal) ? [...dayList0, drag.e] : dayList0;
  const undated = shown.filter((e) => e.src == "device" && !e.s).sort((p, q) => +p.done - +q.done || (p.made || 0) - (q.made || 0));

  const openShare = async () => {
    const g = tag!, from = today(), to = plus(from, 183);
    setShare({ open: true, text: "", info: "일정을 모으는 중…" });
    setPage({ busy: false, msg: "", arm: false });
    try {
      const gl = (await Promise.all(G.usable(cals).filter((c) => !c.hol).map((c) => G.listEvents(c, from, to)))).flat();
      const all = gl.concat(itemsIn(getSaved().items, from, plus(to, -1)).filter((e) => e.s && !(e.todo && e.done))).filter((e) => e.tag == g);
      const L = all.filter((e) => !e.priv).sort((p, q) => p.s.localeCompare(q.s) || ORD[p.kind] - ORD[q.kind] || late(p, q) || p.st.localeCompare(q.st));
      const cut = all.length - L.length;
      const text = L.length ? `[${g}] 일정 (${dd(from)} 기준)\n\n` + L.map((e) => (e.kind == "range" ? `${dd(e.s)} → ${dd(e.f)} ${e.name}` : `${dd(e.s)} ${e.all ? "" : e.st + "–" + e.et + " "}${e.todo ? "☐ " : ""}${e.name}`)).join("\n") : "";
      setShare({ open: true, text, info: (L.length ? `오늘부터 6개월 일정 ${L.length}개` : "공유할 일정이 없어요.") + (cut ? ` (비공개 ${cut}개 제외)` : "") });
    } catch (e) { setShare({ open: true, text: "", info: G.why(e) }); }
  };

  const [y, m] = cur.split("-").map(Number);
  const big = Math.min(132, Math.max(60, width * 0.17));
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={t.isDark ? "light" : "dark"} />
      {Platform.OS == "web" && (pull > 0 || fresh) && (
        <View pointerEvents="none" style={{ position: "absolute", zIndex: 5, top: ins.top + 6 + (fresh ? 30 : pull * 0.6), left: 0, right: 0, alignItems: "center" }}>
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.bg, borderWidth: 1, borderColor: t.ink, alignItems: "center", justifyContent: "center" }}>
            {fresh ? <ActivityIndicator color={t.ink} /> : <T style={{ fontSize: 18, transform: [{ rotate: `${pull >= 60 ? 180 : 0}deg` }] }}>↓</T>}
          </View>
        </View>
      )}
      <ScrollView ref={scroll} scrollEnabled={!drag} onScroll={(v) => (scrollY.current = v.nativeEvent.contentOffset.y)} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: ins.top, paddingBottom: 110 + ins.bottom }} keyboardShouldPersistTaps="handled"
        refreshControl={Platform.OS == "web" ? undefined : <RefreshControl refreshing={fresh} onRefresh={refresh} />}>
        {/* the month name, a rule, the year */}
        {/* the month's name: pressed, back to today */}
        <Pressable onPress={goToday} accessibilityRole="header" accessibilityLabel={`${y}년 ${m}월`} accessibilityHint="누르면 오늘로 돌아가요" style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 14, paddingTop: 6 }}>
          <T style={{ fontFamily: FONT.thin, fontSize: big, lineHeight: big * 1.05, letterSpacing: -big * 0.065, marginLeft: -big * 0.04 }}>{MON[m - 1]}</T>
          <View style={{ flex: 1, height: Math.max(3, width * 0.006), backgroundColor: t.ink }} />
          <T style={{ fontFamily: FONT.thin, fontSize: big, lineHeight: big * 1.05, letterSpacing: -big * 0.065, paddingRight: big * 0.07, marginRight: -big * 0.05 }}>{"’" + String(y).slice(2)}</T>
        </Pressable>
        {searching ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, minHeight: 48 }}>
            <Mag color={t.sub} />
            <TextInput value={q} onChangeText={setQ} autoFocus placeholder="이름·태그로 검색" placeholderTextColor={t.sub} returnKeyType="search" autoCorrect={false} autoCapitalize="none" accessibilityLabel="검색"
              onKeyPress={(e: any) => e.nativeEvent?.key == "Escape" && closeSearch()}
              style={{ flex: 1, height: 40, fontSize: 16, color: t.ink, borderBottomWidth: 1, borderColor: t.ink, paddingHorizontal: 2, fontFamily: FONT.reg, outlineStyle: "none" } as any} />
            <Btn label="닫기" onPress={closeSearch} textStyle={{ fontSize: 14 }} />
          </View>
        ) : (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 4 }}>
          {todos ? (
            <Btn label="‹ 달력" onPress={() => { setTodos(false); setDoneTab(false); setPick(null); }} textStyle={{ fontSize: 16 }} />
          ) : (<>
            <Btn label="‹" onPress={() => slide(-1)} textStyle={{ fontSize: 26, fontFamily: FONT.thin }} />
            <Btn label="오늘" onPress={goToday} />
            <Btn label="›" onPress={() => slide(1)} textStyle={{ fontSize: 26, fontFamily: FONT.thin }} />
          </>)}
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => setProjOpen(true)} accessibilityRole="button" accessibilityLabel={tagSel.length ? `프로젝트 ${tagSel.length}개 고름` : "프로젝트"}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <TagIcon color={t.ink} />
            {tagSel.length > 0 && (
              <View style={{ position: "absolute", top: 5, right: 2, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: t.sunc, alignItems: "center", justifyContent: "center" }}>
                <T style={{ fontSize: 10, lineHeight: 12, fontFamily: FONT.bold, color: "#1d1d1b" }}>{tagSel.length}</T>
              </View>
            )}
          </Pressable>
          <Pressable onPress={() => { setTodos(!todos); setDoneTab(false); setPick(null); }} accessibilityRole="button" accessibilityState={{ selected: todos }} accessibilityLabel={todoLeft ? `할일 ${todoLeft}개` : "할일"}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Tick color={t.ink} bg={t.bg} on={todos} />
            {todoLeft > 0 && (
              <View style={{ position: "absolute", top: 5, right: 2, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: t.sunc, alignItems: "center", justifyContent: "center" }}>
                <T style={{ fontSize: 10, lineHeight: 12, fontFamily: FONT.bold, color: "#1d1d1b" }}>{todoLeft > 99 ? "99+" : todoLeft}</T>
              </View>
            )}
          </Pressable>
          <Pressable onPress={() => setSearching(true)} accessibilityRole="button" accessibilityLabel="검색" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Mag color={t.ink} />
          </Pressable>
        </View>
        )}
        {q.trim() ? (
          <View style={{ paddingHorizontal: 12, paddingTop: 8, minHeight: 600 }}>
            {found.busy && <T style={{ color: t.sub, fontSize: 14, paddingVertical: 8 }}>찾는 중…</T>}
            {!found.busy && found.q && !found.list.length && <T style={{ color: t.sub, fontSize: 15, paddingVertical: 12 }}>찾는 일정이 없어요.</T>}
            {found.list.map((e, i) => (
              <View key={e.src + e.cal + e.id}>
                {e.s != found.list[i - 1]?.s && (
                  <Pressable onPress={() => { setSel(e.s); setCur(e.s.slice(0, 7) + "-01"); closeSearch(); }} accessibilityRole="button" style={{ paddingTop: 14, paddingBottom: 2 }}>
                    <T style={{ fontSize: 13, color: t.sub, fontFamily: FONT.semi }}>{e.s ? `${e.s.slice(0, 4)}년 ${longDay(e.s)}` : "날짜 없는 할일"}</T>
                  </Pressable>
                )}
                <EntryRow e={e} onOpen={() => setEdit({ open: true, entry: e })} onTick={() => tick(e)} />
              </View>
            ))}
          </View>
        ) : todos ? (
          <View style={{ paddingHorizontal: 12, paddingTop: 4, minHeight: 500 }}>
            {tagSel.length > 0 && <T style={{ fontSize: 13, color: t.sub, marginTop: 8 }}>{`${tagLab}만 보는 중`}</T>}
            {!doneTab ? (<>
              {todoList.map((e, i) => {
                const n = today(), head = (x: Entry) => (!x.s ? "날짜 없음" : x.s < n ? "지난 할일" : x.s == n ? "오늘" : x.s == plus(n, 1) ? "내일" : (x.s.slice(0, 4) != n.slice(0, 4) ? `${x.s.slice(0, 4)}년 ` : "") + longDay(x.s));
                const h = head(e), ph = i ? head(todoList[i - 1]) : "";
                return (
                  <View key={e.id + e.cal}>
                    {h != ph && <T style={{ fontSize: h == "지난 할일" || h == "오늘" || h == "내일" || h == "날짜 없음" ? 22 : 18, letterSpacing: -0.8, paddingTop: 22, paddingBottom: 2, color: h == "지난 할일" ? t.red : t.ink }}>{h}</T>}
                    <EntryRow e={e} onOpen={() => setEdit({ open: true, entry: e })} onTick={() => tickLater(e)} onHold={() => setHold({ e })} onDone={() => tickLater(e)} onDelete={() => drop([e])} />
                    {h == "지난 할일" && <T style={{ fontSize: 12, color: t.sub, marginTop: -6, marginBottom: 6, fontFamily: FONT.mono }}>{md(e.s)}</T>}
                  </View>
                );
              })}
              {!todoList.length && <T style={{ color: t.sub, paddingVertical: 24, fontSize: 15 }}>남은 할일이 없어요.</T>}
              {todoList.length > 0 && <T style={{ fontSize: 12, color: t.sub, marginTop: 14, lineHeight: 18 }}>오른쪽으로 밀면 완료, 왼쪽으로 밀면 삭제할 수 있어요.</T>}
              {/* what is done stays out of the way: one quiet line at the end */}
              {doneList.length > 0 && <Btn label={`완료된 할일 ${doneList.length}개 ›`} onPress={() => { setDoneTab(true); setPick(null); setWipe({ arm: "", busy: false }); }} style={{ alignSelf: "flex-start", marginTop: 18, paddingHorizontal: 0 }} textStyle={{ fontSize: 14, color: t.sub }} />}
            </>) : (<>
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
                <T style={{ flex: 1, fontSize: 22, letterSpacing: -0.8 }}>완료된 할일</T>
                <Btn label="닫기" onPress={() => { setDoneTab(false); setPick(null); setWipe({ arm: "", busy: false }); }} textStyle={{ fontSize: 14, color: t.sub }} />
              </View>
              {doneList.length > 0 && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 10, flexWrap: "wrap" }}>
                  {pick ? (<>
                    <Btn label={pick.size == doneList.length ? "모두 해제" : "모두 고르기"} onPress={() => setPick(pick.size == doneList.length ? new Set() : new Set(doneList.map((e) => e.id + e.cal)))} textStyle={{ fontSize: 14 }} />
                    <View style={{ flex: 1 }} />
                    <Btn label="취소" onPress={() => { setPick(null); setWipe({ arm: "", busy: false }); }} textStyle={{ fontSize: 14, color: t.sub }} />
                    <Btn kind="danger" disabled={!pick.size || wipe.busy} label={wipe.busy ? "삭제하는 중…" : wipe.arm == "pick" ? `${pick.size}개 정말 삭제` : `${pick.size}개 삭제`}
                      onPress={() => (wipe.arm == "pick" ? drop(doneList.filter((e) => pick.has(e.id + e.cal))) : setWipe({ arm: "pick", busy: false }))} textStyle={{ fontSize: 14 }} />
                  </>) : (<>
                    <Btn label="선택" onPress={() => { setPick(new Set()); setWipe({ arm: "", busy: false }); }} textStyle={{ fontSize: 14 }} />
                    <View style={{ flex: 1 }} />
                    <Btn kind="danger" disabled={wipe.busy} label={wipe.busy ? "삭제하는 중…" : wipe.arm == "all" ? `${doneList.length}개 모두 삭제할까요? 한 번 더 누르기` : "전체 삭제"}
                      onPress={() => (wipe.arm == "all" ? drop(doneList) : setWipe({ arm: "all", busy: false }))} textStyle={{ fontSize: 14 }} />
                  </>)}
                </View>
              )}
              {doneList.map((e) => {
                const k = e.id + e.cal, on = !!pick?.has(k), flip = () => setPick((p) => { const m = new Set(p || []); on ? m.delete(k) : m.add(k); return m; });
                return <EntryRow key={k} e={e} picked={pick ? on : undefined} onOpen={pick ? flip : () => setEdit({ open: true, entry: e })} onTick={pick ? flip : () => tick(e)} onDone={pick ? undefined : () => tick(e)} onDelete={pick ? undefined : () => drop([e])} />;
              })}
              {!doneList.length && <T style={{ color: t.sub, paddingVertical: 24, fontSize: 15 }}>완료한 할일이 없어요.</T>}
            </>)}
          </View>
        ) : (<>
        {/* project names stay out of sight: only the ones picked in the search show, as small chips */}
        {tagSel.length > 0 && !searching && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginHorizontal: 12, marginVertical: 8 }}>
            {tagSel.map((g) => (
              <Pressable key={g} onPress={() => flipTag(g)} accessibilityRole="button" accessibilityLabel={`${g} 필터 해제`}
                style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: back(g, cur.slice(0, 7) + "-31") }}>
                <T style={{ fontSize: 13, fontFamily: FONT.semi }}>{g}</T>
                <T style={{ fontSize: 12, color: t.sub }}>✕</T>
              </Pressable>
            ))}
          </View>
        )}
        {tag && <Btn kind="line" label={`${tag} 일정 공유`} onPress={openShare} style={{ marginHorizontal: 12, marginBottom: 12 }} textStyle={{ fontFamily: FONT.bold }} />}
        {!signed && !G.googleReady() && <Note t={t}>지금은 구글 캘린더를 연결할 수 없어요.</Note>}
        {!!msg && <Note t={t} retry={boot}>{msg}</Note>}
        {/* the account has a Google calendar, connected on another device: one tap connects it here too */}
        {!!acct.me && !signed && !!saved.google.email && G.googleReady() && (Platform.OS == "web" || G.nativeReady() || !!req) && (
          <Pressable onPress={() => (Platform.OS == "web" ? G.webSignIn(false, saved.google.email) : G.nativeReady() ? gNative() : prompt())} accessibilityRole="button">
            <Note t={t}>{`다른 기기에서 연결한 구글 캘린더(${saved.google.email}) 이 기기에서도 연결하기 →`}</Note>
          </Pressable>
        )}

        <View style={{ flexDirection: "row", marginRight: 12, marginLeft: pf.weekNo ? 24 : 12, marginBottom: 6 }}>
          {(saved.weekMon ? ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] : ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]).map((d) => (
            <View key={d} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 3 }}>
              <View style={{ flex: 1, height: 1, backgroundColor: t.ink }} />
              <T style={{ fontSize: 13, letterSpacing: -0.4, paddingHorizontal: d == "SUN" || d == "SAT" ? 4 : 0, backgroundColor: d == "SUN" || d == "SAT" ? t.oval : "transparent", borderRadius: 10 }}>{d}</T>
              <View style={{ flex: 1, height: 1, backgroundColor: t.ink }} />
            </View>
          ))}
        </View>
        <View ref={gridRef} {...pan.panHandlers} style={{ overflow: "hidden" }}>
          <Animated.View style={{ transform: [{ translateX: slideX }], opacity: fade }}>
            <MonthGrid start={gs} weeks={gn} cur={cur} now={now} sel={sel} evs={shown} offs={offs} tag={tag} hit={hitRef} drop={drag?.to} onDay={(k) => { setSel(k); if (clip) setHold({ day: k }); }} />
          </Animated.View>
        </View>

        {/* the picked day (today at first), under the month */}
        <View style={{ paddingHorizontal: 12, paddingTop: 20 }}>
          <T style={{ fontSize: 24, letterSpacing: -1, marginBottom: 4 }}>{longDay(sel)}</T>
          {clip && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: t.soft, paddingLeft: 10, marginBottom: 4 }}>
              <T numberOfLines={1} style={{ flex: 1, fontSize: 13, color: t.sub }}>{`${clip.cut ? "잘라냄" : "복사함"} · ${clip.e.name}`}</T>
              <Btn label="붙여넣기" onPress={() => paste(sel)} textStyle={{ fontSize: 14, fontFamily: FONT.semi }} />
              <Btn label="취소" onPress={() => setClip(null)} textStyle={{ fontSize: 14, color: t.sub }} />
            </View>
          )}
          {dayList.map(rowOf)}
          {/* the empty space under the day's entries: pressed or held, it pastes there */}
          <Pressable onPress={() => clip && setHold({ day: sel })} onLongPress={() => setHold({ day: sel })} delayLongPress={420} accessibilityRole="button" accessibilityLabel={clip ? "이 날짜에 붙여넣기" : "빈 칸"}
            style={{ minHeight: 64, paddingVertical: 12, ...(Platform.OS == "web" ? { userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" } : null) } as any}>
            {!dayList.length && <T style={{ color: t.sub, fontSize: 15 }}>{tagSel.length ? `${tagLab} 일정 없음` : "일정 없음"}</T>}
          </Pressable>
        </View>

        </>)}
      </ScrollView>
      <Fab label={todos ? "날짜 없는 할일 추가" : "선택한 날짜에 추가"} bottom={16 + ins.bottom} onPress={() => setEdit({ open: true, entry: null, undated: todos })} />
      {/* the menu: which calendars are shown */}
      <Pressable accessibilityRole="button" accessibilityLabel="보이는 캘린더 고르기" onPress={() => setMenu(true)}
        style={{ position: "absolute", left: 16, bottom: 16 + ins.bottom, width: 60, height: 60, borderRadius: 30, backgroundColor: t.bg, borderWidth: 1, borderColor: t.ink, alignItems: "center", justifyContent: "center", gap: 5 }}>
        {[0, 1, 2].map((i) => <View key={i} style={{ width: 22, height: 1.5, backgroundColor: t.ink }} />)}
        {picked && <View style={{ position: "absolute", top: 8, right: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: t.ink }} />}
      </Pressable>
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.35)" }} onPress={() => setMenu(false)} accessibilityLabel="닫기" />
        <View style={{ position: "absolute", left: 16, bottom: 88 + ins.bottom, minWidth: 220, maxWidth: width - 32, maxHeight: "70%", backgroundColor: t.bg, borderWidth: 1, borderColor: t.ink }}>
          <ScrollView>
            {SP.shareReady() && <Btn label={acct.me ? `계정 · ${acct.me}` : "로그인 / 아이디 만들기"} onPress={() => { setMenu(false); setAcct({ ...acct, open: true, msg: "", arm: false }); }} style={{ alignSelf: "flex-start", marginLeft: 4, marginTop: 6 }} textStyle={{ fontSize: 14, fontFamily: FONT.semi }} />}
            <Pressable accessibilityRole="button" onPress={() => { setMenu(false); setVis(true); }}
              style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, marginTop: 6 }}>
              <T style={{ fontSize: 16, flex: 1 }}>보이는 캘린더</T>
              <T style={{ fontSize: 14, color: t.sub }}>{picked ? `${sources.length - picked.size}개 숨김` : "모두"}</T>
              <T style={{ fontSize: 18, color: t.sub }}>›</T>
            </Pressable>
            <T style={{ fontSize: 12, color: t.sub, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}>공유 캘린더</T>
            {Object.entries(saved.shared).map(([id, c]) => (
              <Btn key={id} label={`${c.name} · ${ROLE[c.role]}`} onPress={() => { setMenu(false); setSc({ open: true, id, name: c.name, who: "", role: "edit", busy: false, msg: "", arm: false, join: "" }); }} style={{ alignSelf: "flex-start", marginLeft: 4 }} textStyle={{ fontSize: 14 }} />
            ))}
            {SP.shareReady() && <Btn label="+ 공유 캘린더 만들기 · 참여하기" onPress={() => { setMenu(false); acct.me ? setSc({ open: true, id: "", name: "", who: "", role: "edit", busy: false, msg: "", arm: false, join: "" }) : setAcct({ ...acct, open: true, msg: "공유 캘린더는 로그인 후 쓸 수 있어요." }); }} style={{ alignSelf: "flex-start", marginLeft: 4 }} textStyle={{ fontSize: 14, color: t.sub }} />}
            <View style={{ height: 1, backgroundColor: t.line, marginHorizontal: 16, marginVertical: 4 }} />
            <Btn label="설정" onPress={() => { setMenu(false); setWid({ open: true, code: false, busy: false, msg: "", arm: false }); }} style={{ alignSelf: "flex-start", marginLeft: 4, marginBottom: 6 }} textStyle={{ fontSize: 14 }} />
          </ScrollView>
        </View>
      </Modal>

      {/* the calendars and lists shown, grouped by where they come from */}
      <Modal visible={vis} transparent animationType="slide" onRequestClose={() => setVis(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.35)" }} onPress={() => setVis(false)} accessibilityLabel="닫기" />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "88%", backgroundColor: t.bg, paddingBottom: ins.bottom + 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 10 }}>
            <Btn label="×" onPress={() => setVis(false)} textStyle={{ fontSize: 24, lineHeight: 26 }} />
            <T style={{ flex: 1, textAlign: "center", fontSize: 17, fontFamily: FONT.semi }}>보이는 캘린더</T>
            <Btn label="모두 보기" disabled={!picked} onPress={() => save({ only: [] })} textStyle={{ fontSize: 13, color: picked ? t.ink : t.sub }} />
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
            {(() => {
              const name = new Map(cals.map((c) => [c.id, c.name]));
              const ids = (f: (c: G.Cal) => boolean) => cals.filter((c) => !c.hol && f(c)).map((c) => c.id);
              const groups: [string, string, string[]][] = [
                ["NongdamTime", "", ["device", "days", "todo"]],
                ["공유 캘린더", "", Object.keys(saved.shared).map((x) => "sc:" + x)],
                ["구글 캘린더", G.account(), ids((c) => !IOS.isIos(c.id) && !G.isGt(c.id))],
                ["구글 할일", G.account(), ids((c) => G.isGt(c.id))],
                [IOS.PHONE + " 캘린더", "", ids((c) => IOS.isIos(c.id) && !IOS.isRem(c.id))],
                ["아이폰 미리 알림", "", ids((c) => IOS.isRem(c.id))],
              ];
              const label = new Map(sources);
              return groups.filter((g) => g[2].length).map(([h, sub, list]) => (
                <View key={h} style={{ paddingTop: 14 }}>
                  <View style={{ paddingBottom: 6, borderBottomWidth: 1, borderColor: t.line, marginHorizontal: 20 }}>
                    <T style={{ fontSize: 14, color: t.sub, fontFamily: FONT.semi }}>{h}</T>
                    {!!sub && <T style={{ fontSize: 12, color: t.sub }} numberOfLines={1}>{sub}</T>}
                  </View>
                  {list.map((id) => {
                    const on = !picked || picked.has(id);
                    const n = id == "device" ? "내 캘린더" : id == "days" ? "휴일·기념일" : id == "todo" ? "할일" : id.startsWith("sc:") ? saved.shared[id.slice(3)]?.name || "" : name.get(id) || label.get(id) || id;
                    return (
                      <Pressable key={id} accessibilityRole="switch" accessibilityState={{ checked: on }} onPress={() => flip(id)}
                        style={{ minHeight: 50, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 28 }}>
                        <View style={{ width: 22, height: 22, borderWidth: 1.5, borderColor: on ? t.ink : t.sub, backgroundColor: on ? t.ink : "transparent", alignItems: "center", justifyContent: "center" }}>
                          {on && <T style={{ color: t.bg, fontSize: 14, lineHeight: 18 }}>✓</T>}
                        </View>
                        <T style={{ fontSize: 16, color: on ? t.ink : t.sub, flexShrink: 1 }} numberOfLines={1}>{n}</T>
                      </Pressable>
                    );
                  })}
                </View>
              ));
            })()}
            <Btn label="+ 외부 캘린더 연결" onPress={() => { setVis(false); setExt({ open: true, msg: "" }); }} style={{ alignSelf: "flex-start", marginLeft: 12, marginTop: 10 }} textStyle={{ fontSize: 14, color: t.sub }} />
          </ScrollView>
        </View>
      </Modal>

      {/* this month's projects: pick one or several to see only them */}
      <Modal visible={projOpen} transparent animationType="slide" onRequestClose={() => setProjOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.35)" }} onPress={() => setProjOpen(false)} accessibilityLabel="닫기" />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "75%", backgroundColor: t.bg, paddingBottom: ins.bottom + 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14 }}>
            <T style={{ flex: 1, fontSize: 22, letterSpacing: -0.8 }}>이번 달 프로젝트</T>
            {tagSel.length > 0 && <Btn label="모두 해제" onPress={() => setTagSel([])} textStyle={{ fontSize: 13, color: t.sub }} />}
            <Btn label="닫기" onPress={() => setProjOpen(false)} textStyle={{ fontSize: 14 }} />
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6 }}>
            {!tagList.length && <T style={{ fontSize: 14, color: t.sub, paddingVertical: 10 }}>이번 달에는 프로젝트가 없어요.</T>}
            {tagList.map((g) => {
              const on = tagSel.includes(g);
              return (
                <Pressable key={g} onPress={() => flipTag(g)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, borderTopWidth: 1, borderColor: t.hair }}>
                  <View style={{ width: 14, height: 14, backgroundColor: back(g, cur.slice(0, 7) + "-31") }} />
                  <T style={{ flex: 1, fontSize: 16, fontFamily: on ? FONT.semi : FONT.reg }}>{g}</T>
                  <View style={{ width: 20, height: 20, borderWidth: 1.5, borderColor: t.ink, backgroundColor: on ? t.ink : "transparent", alignItems: "center", justifyContent: "center" }}>
                    {on && <T style={{ fontSize: 12, lineHeight: 14, color: t.bg }}>✓</T>}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Modal>

      {/* a shared calendar: make or join one, or run one (people, roles, invite links) */}
      <Modal visible={sc.open} transparent animationType="slide" onRequestClose={() => setSc({ ...sc, open: false })}>
        <KeyboardAvoidingView behavior={Platform.OS == "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)" }} onPress={() => setSc({ ...sc, open: false })} accessibilityLabel="닫기" />
        <View style={{ maxHeight: "90%", backgroundColor: t.bg, paddingBottom: ins.bottom }}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
            {(() => {
              const c = sc.id ? saved.shared[sc.id] : null;
              const field = { minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg } as const;
              if (!c) return (
                <>
                  <T style={{ fontSize: 22, letterSpacing: -0.8 }}>공유 캘린더</T>
                  <TextInput value={sc.name} onChangeText={(v) => setSc({ ...sc, name: v, msg: "" })} placeholder="새 캘린더 이름" placeholderTextColor={t.sub} maxLength={40} style={field} />
                  <Btn kind="solid" label={sc.busy ? "잠시만…" : "만들기"} disabled={sc.busy || !sc.name.trim()} style={{ alignSelf: "flex-start" }} onPress={async () => {
                    const id = await scRun(() => SP.makeShared(sc.name), "만들었어요.");
                    if (id) setSc((o) => ({ ...o, id, name: "" }));
                  }} />
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
                    <TextInput value={sc.join} onChangeText={(v) => setSc({ ...sc, join: v, msg: "" })} placeholder="초대 링크 붙여넣기" placeholderTextColor={t.sub} autoCapitalize="none" autoCorrect={false} style={[field, { flex: 1 }]} />
                    <Btn kind="line" label="참여" disabled={sc.busy || !SP.isJoin(sc.join)} onPress={() => scRun(() => SP.joinLink(sc.join), "참여했어요.")} />
                  </View>
                </>
              );
              const owner = c.role == "owner";
              return (
                <>
                  <T style={{ fontSize: 22, letterSpacing: -0.8 }}>{c.name}</T>
                  <T style={{ fontSize: 13, color: t.sub }}>{`내 권한: ${ROLE[c.role]}`}{c.role == "view" ? " · 보기 전용" : ""}</T>
                  {owner && (
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TextInput value={sc.name} onChangeText={(v) => setSc({ ...sc, name: v, msg: "" })} placeholder="새 이름" placeholderTextColor={t.sub} maxLength={40} style={[field, { flex: 1 }]} />
                      <Btn label="이름 바꾸기" disabled={sc.busy || !sc.name.trim() || sc.name.trim() == c.name} onPress={() => scRun(() => SP.renameShared(sc.id, sc.name), "바꿨어요.")} />
                    </View>
                  )}
                  <T style={{ fontSize: 12, color: t.sub, marginTop: 6 }}>함께 쓰는 사람</T>
                  {Object.entries(c.people).sort((a, b) => (a[1].role == "owner" ? -1 : b[1].role == "owner" ? 1 : a[1].id.localeCompare(b[1].id))).map(([uid, p]) => (
                    <View key={uid} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, borderBottomWidth: 1, borderColor: t.hair }}>
                      <T style={{ fontSize: 15, flex: 1, fontFamily: FONT.mono }}>{p.id}{uid == SP.myUid() ? " (나)" : ""}</T>
                      {owner && p.role != "owner" ? (
                        <>
                          <Seg items={[["edit", "편집"], ["view", "보기만"]]} on={(r) => r == p.role} pick={(r) => r != p.role && scRun(() => SP.setRole(sc.id, uid, r as any), "바꿨어요.")} />
                          <Btn kind="danger" label="빼기" disabled={sc.busy} onPress={() => scRun(() => SP.setRole(sc.id, uid, null), `${p.id} 님을 내보냈어요.`)} textStyle={{ fontSize: 13 }} />
                        </>
                      ) : <T style={{ fontSize: 13, color: t.sub }}>{ROLE[p.role]}</T>}
                    </View>
                  ))}
                  {owner && (
                    <>
                      <T style={{ fontSize: 12, color: t.sub, marginTop: 10 }}>초대하기</T>
                      <Seg items={[["edit", "편집 가능"], ["view", "보기만"]]} on={(r) => r == sc.role} pick={(r) => setSc({ ...sc, role: r as any })} />
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <TextInput value={sc.who} onChangeText={(v) => setSc({ ...sc, who: v.toLowerCase().replace(/\s/g, ""), msg: "" })} placeholder="상대 아이디" placeholderTextColor={t.sub} autoCapitalize="none" autoCorrect={false} style={[field, { flex: 1, fontFamily: FONT.mono }]} />
                        <Btn kind="solid" label="아이디로 초대" disabled={sc.busy || !sc.who} onPress={async () => { if (await scRun(() => SP.inviteId(sc.id, sc.who, sc.role), `${sc.who} 님을 초대했어요.`) !== undefined) setSc((o) => ({ ...o, who: "" })); }} />
                      </View>
                      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                        <Btn kind="line" label={`${sc.role == "edit" ? "편집" : "보기"} 초대 링크 복사`} disabled={sc.busy} onPress={async () => {
                          const url = await scRun(() => SP.makeLink(sc.id, sc.role), "");
                          if (url) { await Clipboard.setStringAsync(url); setSc((o) => ({ ...o, msg: `링크를 복사했어요. (${sc.role == "edit" ? "편집" : "보기"} 권한)` })); if (Platform.OS != "web") Share.share({ message: url }); }
                        }} />
                        {Object.keys(c.links).length > 0 && <Btn label="링크 모두 끄기" disabled={sc.busy} onPress={() => scRun(() => SP.dropLinks(sc.id), "초대 링크를 껐어요.")} textStyle={{ fontSize: 13, color: t.sub }} />}
                      </View>
                    </>
                  )}
                  <View style={{ height: 8 }} />
                  {owner ? (
                    <Btn kind="danger" label={sc.arm ? "삭제할까요? 모두에게서 사라집니다" : "캘린더 지우기"} disabled={sc.busy} style={{ alignSelf: "flex-start" }} onPress={async () => {
                      if (!sc.arm) return setSc({ ...sc, arm: true });
                      if ((await scRun(() => SP.deleteShared(sc.id), "삭제했어요.")) !== undefined) setSc((o) => ({ ...o, id: "" }));
                    }} />
                  ) : (
                    <Btn kind="danger" label={sc.arm ? "나갈까요?" : "이 캘린더에서 나가기"} disabled={sc.busy} style={{ alignSelf: "flex-start" }} onPress={async () => {
                      if (!sc.arm) return setSc({ ...sc, arm: true });
                      if ((await scRun(() => SP.leaveShared(sc.id), "나왔어요.")) !== undefined) setSc((o) => ({ ...o, id: "" }));
                    }} />
                  )}
                </>
              );
            })()}
            {!!sc.msg && <T selectable style={{ fontSize: 14, color: t.blue }}>{sc.msg}</T>}
            <Btn label="닫기" onPress={() => setSc({ ...sc, open: false })} style={{ alignSelf: "flex-end" }} />
          </ScrollView>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* the app's own account: an id and a password; Google is only an extra */}
      <Modal visible={acct.open} transparent animationType="slide" onRequestClose={() => setAcct({ ...acct, open: false })}>
        <KeyboardAvoidingView behavior={Platform.OS == "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)" }} onPress={() => setAcct({ ...acct, open: false })} accessibilityLabel="닫기" />
        <View style={{ backgroundColor: t.bg, padding: 16, paddingBottom: 16 + ins.bottom, gap: 10 }}>
          <T style={{ fontSize: 22, letterSpacing: -0.8 }}>{acct.me ? "내 계정" : "로그인"}</T>
          {acct.me ? (
            <>
              <T style={{ fontSize: 15 }}>아이디 <T style={{ fontFamily: FONT.mono }}>{acct.me}</T></T>
              <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{"같은 아이디로 로그인하면 어느 기기에서나 같은 달력이 보여요."}</T>
              {SP.recoverReady() && (!acct.mailEdit ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <T style={{ fontSize: 15 }}>복구 이메일 <T style={{ color: acct.mail ? t.ink : t.sub }}>{acct.mail || "없음"}</T></T>
                  <Btn label={acct.mail ? "변경" : "등록"} disabled={acct.busy} textStyle={{ fontSize: 14, textDecorationLine: "underline" }} onPress={() => setAcct({ ...acct, mailEdit: true, email: "", msg: "" })} />
                </View>
              ) : (
                <>
                  <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{"비밀번호를 잊었을 때 이 주소로 재설정 링크를 보내 드려요."}</T>
                  <TextInput value={acct.email} onChangeText={(v) => setAcct({ ...acct, email: v.replace(/\s/g, ""), msg: "" })} placeholder="복구 이메일" placeholderTextColor={t.sub} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" autoComplete="email"
                    style={{ minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg }} />
                  <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                    <Btn kind="solid" label={acct.busy ? "저장하는 중…" : "저장"} disabled={acct.busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acct.email)} onPress={async () => {
                      setAcct({ ...acct, busy: true, msg: "" });
                      try { const mail = await SP.setRecoveryMail(acct.email); setAcct((o) => ({ ...o, busy: false, mail, mailEdit: false, email: "", msg: "복구 이메일을 저장했어요." })); }
                      catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "저장하지 못했어요." })); }
                    }} />
                    {!!acct.mail && <Btn kind="line" label="삭제" disabled={acct.busy} onPress={async () => {
                      setAcct({ ...acct, busy: true, msg: "" });
                      try { await SP.setRecoveryMail(""); setAcct((o) => ({ ...o, busy: false, mail: "", mailEdit: false, msg: "복구 이메일을 지웠어요." })); }
                      catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "지우지 못했어요." })); }
                    }} />}
                    <Btn label="그만두기" disabled={acct.busy} onPress={() => setAcct({ ...acct, mailEdit: false, email: "", msg: "" })} />
                  </View>
                </>
              ))}
              <Btn kind="danger" label={acct.arm ? "로그아웃할까요?" : "로그아웃"} disabled={acct.busy} style={{ alignSelf: "flex-start" }} onPress={async () => {
                if (!acct.arm) return setAcct({ ...acct, arm: true });
                try { await SP.logOut(); accDone("로그아웃했어요."); } catch (e: any) { setAcct((o) => ({ ...o, arm: false, msg: "로그아웃하지 못했어요. 인터넷 연결을 확인해 주세요." })); }
              }} />
              {!acct.pwEdit ? (
                <Btn label="비밀번호 변경" disabled={acct.busy} style={{ alignSelf: "flex-start" }} textStyle={{ fontSize: 14, textDecorationLine: "underline" }} onPress={() => setAcct({ ...acct, pwEdit: true, del: false, pw: "", pw2: "", msg: "" })} />
              ) : (
                <>
                  <TextInput value={acct.pw} onChangeText={(v) => setAcct({ ...acct, pw: v, msg: "" })} placeholder="현재 비밀번호" placeholderTextColor={t.sub} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="password" autoComplete="password"
                    style={{ minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg }} />
                  <TextInput value={acct.pw2} onChangeText={(v) => setAcct({ ...acct, pw2: v, msg: "" })} placeholder="새 비밀번호 (6글자 이상)" placeholderTextColor={t.sub} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" autoComplete="new-password"
                    style={{ minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg }} />
                  <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                    <Btn kind="solid" label={acct.busy ? "바꾸는 중…" : "변경"} disabled={acct.busy || !acct.pw || acct.pw2.length < 6} onPress={async () => {
                      setAcct({ ...acct, busy: true, msg: "" });
                      try { await SP.changePassword(acct.pw, acct.pw2); setAcct((o) => ({ ...o, busy: false, pwEdit: false, pw: "", pw2: "", msg: "비밀번호를 바꿨어요." })); }
                      catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "바꾸지 못했어요." })); }
                    }} />
                    <Btn label="그만두기" disabled={acct.busy} onPress={() => setAcct({ ...acct, pwEdit: false, pw: "", pw2: "", msg: "" })} />
                  </View>
                </>
              )}
              {!acct.del ? (
                <Btn label="계정 삭제" disabled={acct.busy} style={{ alignSelf: "flex-start" }} textStyle={{ color: t.sub, fontSize: 14 }} onPress={() => setAcct({ ...acct, del: true, pwEdit: false, pw: "", msg: "" })} />
              ) : (
                <>
                  <T style={{ fontSize: 13, color: t.red, lineHeight: 19 }}>{"계정과 저장된 모든 일정이 삭제되며 되돌릴 수 없어요. 구글 캘린더 일정은 그대로 남습니다."}</T>
                  <TextInput value={acct.pw} onChangeText={(v) => setAcct({ ...acct, pw: v, msg: "" })} placeholder="비밀번호" placeholderTextColor={t.sub} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="password" autoComplete="password"
                    style={{ minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg }} />
                  <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                    <Btn kind="danger" label={acct.busy ? "지우는 중…" : "계정 영구 삭제"} disabled={acct.busy || !acct.pw} onPress={async () => {
                      setAcct({ ...acct, busy: true, msg: "" });
                      try {
                        await SP.deleteAccount(acct.pw);
                        await G.signOut().catch(() => {});
                        setAcct((o) => ({ ...o, del: false }));
                        accDone("계정을 삭제했어요.");
                      } catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "삭제하지 못했어요." })); }
                    }} />
                    <Btn label="그만두기" disabled={acct.busy} onPress={() => setAcct({ ...acct, del: false, pw: "", msg: "" })} />
                  </View>
                </>
              )}
            </>
          ) : (
            <>
              <TextInput value={acct.id} onChangeText={(v) => setAcct({ ...acct, id: v.toLowerCase().replace(/\s/g, ""), msg: "" })} placeholder="아이디 (영어·숫자 4~20글자)" placeholderTextColor={t.sub} autoCapitalize="none" autoCorrect={false} textContentType="username" autoComplete="username"
                style={{ minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg }} />
              <TextInput value={acct.pw} onChangeText={(v) => setAcct({ ...acct, pw: v, msg: "" })} placeholder="비밀번호 (6글자 이상)" placeholderTextColor={t.sub} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="password" autoComplete="password"
                style={{ minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.reg }} />
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Btn kind="solid" label={acct.busy ? "잠시만…" : "로그인"} disabled={acct.busy} onPress={async () => {
                  if (!acct.id.trim() || !acct.pw) return setAcct({ ...acct, msg: "아이디와 비밀번호를 입력해 주세요." });
                  setAcct({ ...acct, busy: true, msg: "" });
                  try { await SP.logIn(acct.id, acct.pw); accDone("로그인했어요."); } catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "로그인하지 못했어요." })); }
                }} />
                <Btn kind="line" label="아이디 만들기" disabled={acct.busy} onPress={async () => {
                  if (!SP.idOk(acct.id.trim())) return setAcct({ ...acct, msg: "아이디는 영어 소문자·숫자·.·_·- 4~20자" });
                  if (acct.pw.length < 6) return setAcct({ ...acct, msg: "비밀번호는 6자 이상" });
                  setAcct({ ...acct, busy: true, msg: "" });
                  try { await SP.signUp(acct.id, acct.pw); accDone("아이디를 만들었어요. 비밀번호를 잊을 때를 대비해 복구 이메일을 등록해 두세요."); } catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "만들지 못했어요." })); }
                }} />
                {SP.recoverReady() && <Btn label="비밀번호 찾기" disabled={acct.busy} textStyle={{ fontSize: 14, color: t.sub, textDecorationLine: "underline" }} onPress={async () => {
                  if (!acct.id.trim()) return setAcct({ ...acct, msg: "아이디를 입력한 뒤 눌러 주세요." });
                  setAcct({ ...acct, busy: true, msg: "" });
                  try { const to = await SP.resetPassword(acct.id); setAcct((o) => ({ ...o, busy: false, pw: "", msg: `재설정 메일을 보냈어요 (${to}). 메일의 링크에서 새 비밀번호를 정한 뒤 로그인해 주세요.` })); }
                  catch (e: any) { setAcct((o) => ({ ...o, busy: false, msg: e?.message || "메일을 보내지 못했어요." })); }
                }} />}
              </View>
            </>
          )}
          {!!acct.msg && <T style={{ fontSize: 14, color: t.blue }}>{acct.msg}</T>}
          <Btn label="닫기" onPress={() => setAcct({ ...acct, open: false })} style={{ alignSelf: "flex-end" }} />
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* the same calendar on a computer or another phone: the link (or code) of this one */}
      <Modal visible={lnk.open} transparent animationType="slide" onRequestClose={() => setLnk({ ...lnk, open: false })}>
        <KeyboardAvoidingView behavior={Platform.OS == "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)" }} onPress={() => setLnk({ ...lnk, open: false })} accessibilityLabel="닫기" />
        <View style={{ backgroundColor: t.bg, padding: 16, paddingBottom: 16 + ins.bottom, gap: 10 }}>
          <T style={{ fontSize: 22, letterSpacing: -0.8 }}>다른 기기에서도 쓰기</T>
          <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{"이 링크를 다른 기기에서 열면 같은 달력을 쓸 수 있어요. 다른 사람에게는 보내지 마세요."}</T>
          {SP.linkInfo.code ? (
            <>
              <T selectable style={{ fontSize: 16, fontFamily: FONT.mono, letterSpacing: 1, padding: 12, backgroundColor: t.soft }}>{SP.linkInfo.code.match(/.{4}/g)!.join(" ")}</T>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Btn kind="solid" label="링크 복사" onPress={async () => { await Clipboard.setStringAsync(`${SP.SITE}/?link=${SP.linkInfo.code}`); setLnk({ ...lnk, msg: "복사했어요." }); }} />
                {Platform.OS != "web" && <Btn label="공유" onPress={() => Share.share({ message: `${SP.SITE}/?link=${SP.linkInfo.code}` })} />}
              </View>
            </>
          ) : (
            <T style={{ fontSize: 14, color: t.sub }}>준비하는 중…</T>
          )}
          <T style={{ fontSize: 13, color: t.sub, marginTop: 6 }}>다른 기기의 코드 입력</T>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput value={lnk.text} onChangeText={(v) => setLnk({ ...lnk, text: v, msg: "" })} placeholder="코드 또는 링크 붙여넣기" placeholderTextColor={t.sub} autoCapitalize="none" autoCorrect={false}
              style={{ flex: 1, minHeight: 44, fontSize: 15, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, fontFamily: FONT.mono }} />
            <Btn kind="solid" label={lnk.busy ? "연결 중…" : "연결"} disabled={lnk.busy || !SP.cleanCode(lnk.text)} onPress={async () => {
              setLnk({ ...lnk, busy: true });
              try { await SP.joinCode(lnk.text); setLnk({ open: true, busy: false, text: "", msg: "연결했어요." }); }
              catch (e: any) { setLnk({ ...lnk, busy: false, msg: e?.message || "연결하지 못했어요." }); }
            }} />
          </View>
          {!!lnk.msg && <T style={{ fontSize: 14, color: t.blue }}>{lnk.msg}</T>}
          <Btn label="닫기" onPress={() => setLnk({ ...lnk, open: false })} style={{ alignSelf: "flex-end" }} />
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* other calendars to show and write to: Google's, and Apple's on an iPhone */}
      <Modal visible={ext.open} transparent animationType="fade" onRequestClose={() => setExt({ ...ext, open: false })}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)", justifyContent: "center", padding: 24 }} onPress={() => setExt({ ...ext, open: false })} accessibilityLabel="닫기">
          <Pressable onPress={() => {}} style={{ backgroundColor: t.bg, borderWidth: 1, borderColor: t.ink, padding: 16, gap: 12, maxWidth: 420, width: "100%", alignSelf: "center" }}>
            <T style={{ fontSize: 20, letterSpacing: -0.6 }}>외부 캘린더 연결</T>
            {(["cal", "tasks"] as const).map((w) => {
              const on = signed && saved.gParts[w];
              return (
                <View key={w} style={{ gap: 6 }}>
                  <T style={{ fontSize: 16, fontFamily: FONT.semi }}>{w == "cal" ? "구글 캘린더" : "구글 할일"}</T>
                  {on ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <T style={{ fontSize: 14, color: t.sub, flexShrink: 1 }}>{"연결됨" + (G.account() ? " · " + G.account() : "")}</T>
                      <Btn kind="danger" label="연결 끊기" onPress={() => gOff(w)} textStyle={{ fontSize: 14 }} />
                    </View>
                  ) : G.googleReady() ? (
                    <>
                      {w == "tasks" && <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{"구글 할일(Tasks)의 목록을 할일 목록에서 함께 보고, 체크하거나 추가할 수 있어요."}</T>}
                      <Btn kind="solid" label={w == "cal" ? "구글 캘린더 연결" : "구글 할일 연결"} disabled={!signed && Platform.OS != "web" && !req} style={{ alignSelf: "flex-start" }} onPress={() => gOn(w)} />
                    </>
                  ) : (
                    <T style={{ fontSize: 14, color: t.sub }}>지금은 구글을 연결할 수 없어요.</T>
                  )}
                  {on && w == "tasks" && !!G.tasksWhy && <T style={{ fontSize: 13, color: t.blue, lineHeight: 19 }}>{G.tasksWhy}</T>}
                </View>
              );
            })}
            <View style={{ height: 1, backgroundColor: t.line }} />
            <View style={{ gap: 6 }}>
              <T style={{ fontSize: 16, fontFamily: FONT.semi }}>{Platform.OS == "android" ? "휴대폰 캘린더" : "애플 캘린더"}</T>
              {!IOS.iosReady() ? (
                <T style={{ fontSize: 14, color: t.sub, lineHeight: 20 }}>휴대폰 앱에서 연결할 수 있어요.</T>
              ) : saved.ios ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <T style={{ fontSize: 14, color: t.sub }}>연결됨 · 이 {IOS.PHONE}의 캘린더</T>
                  <Btn kind="danger" label="연결 끊기" onPress={appleOff} textStyle={{ fontSize: 14 }} />
                </View>
              ) : (
                <>
                  <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{Platform.OS == "android" ? "휴대폰 캘린더 앱의 일정(삼성 캘린더 등)을 함께 보고 추가할 수 있어요." : "아이폰 캘린더 앱의 일정(iCloud 등)을 함께 보고 추가할 수 있어요."}</T>
                  <Btn kind="solid" label={Platform.OS == "android" ? "휴대폰 캘린더 연결" : "애플 캘린더 연결"} style={{ alignSelf: "flex-start" }} onPress={appleOn} />
                </>
              )}
            </View>
            {IOS.remReady() && <>
              <View style={{ height: 1, backgroundColor: t.line }} />
              <View style={{ gap: 6 }}>
                <T style={{ fontSize: 16, fontFamily: FONT.semi }}>아이폰 미리 알림</T>
                {saved.iosRem ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <T style={{ fontSize: 14, color: t.sub }}>연결됨 · 할일로 보여요</T>
                    <Btn kind="danger" label="연결 끊기" onPress={remOff} textStyle={{ fontSize: 14 }} />
                  </View>
                ) : (
                  <>
                    <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{"미리 알림 앱의 할일을 할일 목록에서 함께 보고, 체크하거나 추가할 수 있어요. 캘린더와 따로 연결돼요."}</T>
                    <Btn kind="solid" label="미리 알림 연결" style={{ alignSelf: "flex-start" }} onPress={remOn} />
                  </>
                )}
              </View>
            </>}
            {!!ext.msg && <T style={{ fontSize: 14, color: t.blue, lineHeight: 20 }}>{ext.msg}</T>}
            <Btn label="닫기" onPress={() => setExt({ ...ext, open: false })} style={{ alignSelf: "flex-end" }} />
          </Pressable>
        </Pressable>
      </Modal>

      {/* the settings: where a new event goes, and the code the widgets read this account's calendar with */}
      <Modal visible={wid.open} transparent animationType="slide" onRequestClose={() => (setRow ? setSetRow("") : setWid({ ...wid, open: false }))}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)" }} onPress={() => { setSetRow(""); setWid({ ...wid, open: false }); }} accessibilityLabel="닫기" />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "92%", backgroundColor: t.bg, paddingBottom: ins.bottom }}>
          {(() => {
            const calOpts: [string, string][] = [["device", "내 캘린더"], ...Object.entries(saved.shared).filter(([, c]) => c.role != "view").map(([id, c]) => ["sc:" + id, "공유 · " + c.name] as [string, string]), ...cals.filter((c) => !c.hol && c.write && !G.isTaskList(c.id)).map((c) => [c.id, (IOS.isIos(c.id) ? "애플 · " : "구글 · ") + c.name] as [string, string])];
            const calCur = calOpts.some(([id]) => id == saved.defCal?.id) ? saved.defCal.id : "device";
            type Pick = { label: string; opts: [any, string][]; cur: any; pick: (v: any) => void; note?: string };
            const picks: Record<string, Pick> = {
              cal: { label: "기본 캘린더", opts: calOpts, cur: calCur, pick: (v) => save({ defCal: { id: v, t: Date.now() } }), note: "새 일정을 만들 때 먼저 선택되는 캘린더예요. 할일과 기념일은 앱에 저장됩니다." + (!signed && !saved.ios ? " 외부 캘린더를 연결하면 그 캘린더도 고를 수 있어요." : "") },
              todo: { label: "기본 할일 목록", opts: [["device", "내 캘린더"], ...Object.entries(saved.shared).filter(([, c]) => c.role != "view").map(([id, c]) => ["sc:" + id, "공유 · " + c.name] as [string, string]), ...cals.filter((c) => c.write && G.isTaskList(c.id)).map((c) => [c.id, c.full] as [string, string])], cur: pf.todoCal, pick: (v) => setPref({ todoCal: v }), note: (IOS.remReady() ? "새 할일이 먼저 들어가는 곳이에요. 구글 할일이나 아이폰 미리 알림을 고르면 그 앱에도 바로 저장돼요." : "새 할일이 먼저 들어가는 곳이에요. 구글 할일을 고르면 그 앱에도 바로 저장돼요.") + (G.tasksWhy ? " " + G.tasksWhy : "") },
              week: { label: "주 시작 요일", opts: [[0, "일요일"], [1, "월요일"]], cur: saved.weekMon ? 1 : 0, pick: (v) => save({ weekMon: !!v }) },
              start: { label: "시작 화면", opts: [["month", "달력"], ["todo", "할일"]], cur: pf.start, pick: (v) => setPref({ start: v }) },
              theme: { label: "테마", opts: [["auto", "시스템 설정"], ["light", "밝게"], ["dark", "어둡게"]], cur: pf.theme, pick: (v) => setPref({ theme: v }) },
              size: { label: "달력 글자 크기", opts: [[0, "작게"], [1, "보통"], [2, "크게"]], cur: pf.size, pick: (v) => setPref({ size: v }) },
              lunar: { label: "음력 표시", opts: [[0, "끔"], [1, "1일·15일만"], [2, "매일"]], cur: pf.lunar, pick: (v) => setPref({ lunar: v }) },
              weekNo: { label: "주 번호 표시", opts: [[0, "끔"], [1, "켬"]], cur: pf.weekNo ? 1 : 0, pick: (v) => setPref({ weekNo: !!v }) },
              sat: { label: "토요일 날짜 색", opts: [[0, "기본"], [1, "파란색"]], cur: pf.sat ? 1 : 0, pick: (v) => setPref({ sat: !!v }) },
              line: { label: "주 사이 선", opts: [[0, "없음"], [1, "연하게"], [2, "진하게"]], cur: pf.line, pick: (v) => setPref({ line: v }) },
              alarm: { label: "기본 알림 · 시간 일정", opts: [[-1, "없음"], ...TIMED], cur: pf.alarm, pick: (v) => { setPref({ alarm: v }); if (v >= 0) askAlarms(); }, note: "새 일정을 만들 때 미리 켜지는 알림이에요." },
              alarmAll: { label: "기본 알림 · 종일·할일", opts: [[-1, "없음"], ...ALL_DAY], cur: pf.alarmAll, pick: (v) => { setPref({ alarmAll: v }); if (v >= 0) askAlarms(); }, note: "종일 일정과 할일을 만들 때 미리 켜지는 알림이에요." },
              badge: { label: "앱 아이콘 배지", opts: [[0, "끔"], [1, "켬"]], cur: pf.badge ? 1 : 0, note: "오늘까지 남은 할일 개수를 앱 아이콘에 표시해요.", pick: async (v) => {
                if (v && !(await askAlarms())) return setLockMsg("알림이 꺼져 있어서 배지를 표시할 수 없어요. 설정 > NongdamTime > 알림");
                setLockMsg(""); setPref({ badge: !!v });
              } },
              lock: { label: BIO + " 잠금", opts: [[0, "끔"], [1, "켬"]], cur: pf.lock ? 1 : 0, note: BIO == "Face ID" ? "앱을 열 때 Face ID로 잠금을 풀어요." : "앱을 열 때 지문이나 얼굴로 잠금을 풀어요.", pick: async (v) => {
                if (!v) { setLockMsg(""); return setPref({ lock: false }); }
                const why = await canLock();
                setLockMsg(why);
                if (!why) setPref({ lock: true });
              } },
            };
            const native = Platform.OS != "web";
            const close = () => { setSetRow(""); setLockMsg(""); setWid({ ...wid, open: false }); };
            const P = setRow ? picks[setRow] : null;
            const head = (title: string, left: React.ReactNode) => (
              <View style={{ height: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", borderBottomWidth: 1, borderColor: t.hair }}>
                <View style={{ position: "absolute", left: 4, top: 0, bottom: 0, justifyContent: "center" }}>{left}</View>
                <T style={{ fontSize: 17, fontFamily: FONT.semi }}>{title}</T>
              </View>
            );
            const row = (key: string, label: string, value: string, onPress?: () => void, arrow = true) => (
              <Pressable key={key} onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 20, backgroundColor: pressed ? t.soft : "transparent" })}>
                <T style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>{label}</T>
                {!!value && <T style={{ fontSize: 15, color: t.sub, maxWidth: "55%", marginLeft: 12 }} numberOfLines={1}>{value}</T>}
                {arrow && !!onPress && <T style={{ fontSize: 18, color: t.sub, marginLeft: 10 }}>›</T>}
              </Pressable>
            );
            const sec = (title: string) => <T key={"h" + title} style={{ fontSize: 13, color: t.sub, paddingHorizontal: 20, marginTop: 26, marginBottom: 4 }}>{title}</T>;
            const choice = (k: string) => { const q = picks[k]; return row(k, q.label, q.opts.find(([v]) => v == q.cur)?.[1] || "", () => { setLockMsg(""); setSetRow(k); }); };
            if (P)
              return (
                <>
                  {head(P.label, <Btn label="‹ 설정" onPress={() => { setSetRow(""); }} textStyle={{ fontSize: 16 }} />)}
                  <ScrollView contentContainerStyle={{ paddingVertical: 10 }}>
                    {P.opts.map(([v, n]) => (
                      <Pressable key={String(v)} onPress={async () => { await P.pick(v); if (setRow != "badge" && setRow != "lock") setSetRow(""); }} accessibilityRole="radio" accessibilityState={{ selected: P.cur == v }}
                        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 20, backgroundColor: pressed ? t.soft : "transparent" })}>
                        <T style={{ fontSize: 16, flex: 1, fontFamily: P.cur == v ? FONT.semi : FONT.reg }} numberOfLines={1}>{n}</T>
                        {P.cur == v && <T style={{ fontSize: 17, color: t.ink }}>✓</T>}
                      </Pressable>
                    ))}
                    {!!P.note && <T style={{ fontSize: 13, color: t.sub, lineHeight: 19, paddingHorizontal: 20, marginTop: 12 }}>{P.note}</T>}
                    {!!lockMsg && <T style={{ fontSize: 14, color: t.blue, paddingHorizontal: 20, marginTop: 10 }}>{lockMsg}</T>}
                  </ScrollView>
                </>
              );
            return (
              <>
                {head("설정", <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="닫기" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><T style={{ fontSize: 26, lineHeight: 30 }}>×</T></Pressable>)}
                <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
                  {sec("달력")}
                  {choice("cal")}
                  {choice("todo")}
                  {choice("week")}
                  {choice("start")}
                  {sec("화면")}
                  {choice("theme")}
                  {choice("size")}
                  {choice("lunar")}
                  {choice("weekNo")}
                  {choice("sat")}
                  {choice("line")}
                  {sec("알림")}
                  {choice("alarm")}
                  {choice("alarmAll")}
                  {native && choice("badge")}
                  {lockAvailable() && sec("보안")}
                  {lockAvailable() && choice("lock")}
                  {sec("연결")}
                  {row("ext", "외부 캘린더", signed || saved.ios || saved.iosRem ? "연결됨" : "", () => { close(); setExt({ open: true, msg: "" }); })}
                  {row("imp", "생일·기념일 한꺼번에 넣기", "", () => { close(); setImp({ open: true, text: "", msg: "" }); })}
                  {SP.shareReady() && row("wid", "위젯 코드", saved.widget ? "만들어짐" : "", () => setWid({ ...wid, code: true, arm: false, msg: "" }))}
                  {sec("앱 정보")}
                  {row("ver", "버전", Constants.expoConfig?.version || "", undefined, false)}
                  {row("about", "소개", "", () => Linking.openURL("https://cal.nongdam.work/about/"))}
                  {row("privacy", "개인정보 처리방침", "", () => Linking.openURL("https://cal.nongdam.work/privacy/"))}
                </ScrollView>
              </>
            );
          })()}
        </View>
        <Modal visible={wid.code} transparent animationType="fade" onRequestClose={() => setWid({ ...wid, code: false })}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)", justifyContent: "center", padding: 24 }} onPress={() => setWid({ ...wid, code: false, arm: false })} accessibilityLabel="닫기">
            <Pressable onPress={() => {}} style={{ backgroundColor: t.bg, borderWidth: 1, borderColor: t.ink, padding: 16, gap: 10, maxWidth: 420, width: "100%", alignSelf: "center" }}>
              <T style={{ fontSize: 20, letterSpacing: -0.6 }}>위젯 코드</T>
              <T style={{ fontSize: 13, color: t.sub, lineHeight: 19 }}>{"홈 화면 위젯용 코드예요. 다른 사람에게는 보내지 마세요."}</T>
              {saved.widget ? (
                <>
                  <T selectable style={{ fontSize: 18, fontFamily: FONT.mono, letterSpacing: 1, padding: 12, backgroundColor: t.soft }}>{saved.widget}</T>
                  <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                    <Btn kind="solid" label="코드 복사" onPress={async () => { await Clipboard.setStringAsync(saved.widget); setWid({ ...wid, msg: "복사했어요." }); }} />
                    <Btn kind="danger" label={wid.arm ? "끊을까요?" : "연결 끊기"} disabled={wid.busy} onPress={async () => {
                      if (!wid.arm) return setWid({ ...wid, arm: true });
                      setWid({ ...wid, busy: true });
                      try { await SP.closeWidget(); setWid({ ...wid, busy: false, arm: false, msg: "위젯 연결을 끊었어요." }); }
                      catch (e: any) { setWid({ ...wid, busy: false, arm: false, msg: e?.message || "끊지 못했어요." }); }
                    }} />
                  </View>
                </>
              ) : (
                <Btn kind="solid" label={wid.busy ? "만드는 중…" : "코드 만들기"} disabled={wid.busy} style={{ alignSelf: "flex-start" }} onPress={async () => {
                  setWid({ ...wid, busy: true });
                  try { await SP.openWidget(cals); setWid({ ...wid, busy: false, arm: false, msg: "" }); }
                  catch (e: any) { setWid({ ...wid, busy: false, msg: e?.message || "만들지 못했어요." }); }
                }} />
              )}
              {!!wid.msg && <T style={{ fontSize: 14, color: t.blue }}>{wid.msg}</T>}
              <Btn label="닫기" onPress={() => setWid({ ...wid, code: false, arm: false })} style={{ alignSelf: "flex-end" }} />
            </Pressable>
          </Pressable>
        </Modal>
      </Modal>

      {/* many anniversaries at once, pasted as lines */}
      <Modal visible={imp.open} transparent animationType="slide" onRequestClose={() => setImp({ ...imp, open: false })}>
        <KeyboardAvoidingView behavior={Platform.OS == "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)" }} onPress={() => setImp({ ...imp, open: false })} accessibilityLabel="닫기" />
        <View style={{ maxHeight: "90%", backgroundColor: t.bg, padding: 16, paddingBottom: 16 + ins.bottom, gap: 10 }}>
          <T style={{ fontSize: 22, letterSpacing: -0.8 }}>생일·기념일 한꺼번에 넣기</T>
          {CT.contactsAvailable() && (
            <Btn kind="line" label="폰 연락처에서 생일·기념일 불러오기" style={{ alignSelf: "flex-start" }} onPress={async () => {
              if (!(await CT.askContacts())) return setImp((o) => ({ ...o, msg: "연락처 접근이 꺼져 있어요. 설정 > NongdamTime > 연락처" }));
              const n = await CT.syncContacts();
              if (n > 0) { reveal("days"); SP.syncSoon(); }
              setImp((o) => ({ ...o, msg: n > 0 ? `연락처의 생일·기념일 ${n}개를 불러왔어요. (음력 생일 ${CT.lunarCount()}개${!CT.lunarCount() ? ` · 읽은 음력 정보: ${CT.seen.length ? [...new Set(CT.seen)].join(", ") : "없음"}` : ""})` : "연락처에 생일·기념일이 없어요." }));
            }} />
          )}
          {Platform.OS == "web" && (
            <Btn kind="line" label="연락처 파일에서 가져오기 (.vcf)" style={{ alignSelf: "flex-start" }} onPress={() => {
              const i = document.createElement("input");
              i.type = "file"; i.accept = ".vcf,text/vcard,text/x-vcard"; i.multiple = true;
              i.onchange = async () => {
                const L = (await Promise.all([...(i.files || [])].map((f) => f.text()))).flatMap(vcardLines);
                setImp((o) => ({ open: true, text: [o.text.trim(), ...L].filter(Boolean).join("\n"), msg: L.length ? `${L.length}개를 찾았어요. 확인 후 넣기를 눌러 주세요.` : "이 파일에는 생일·기념일이 없어요." }));
              };
              i.click();
            }} />
          )}
          <TextInput multiline value={imp.text} onChangeText={(v) => setImp({ ...imp, text: v, msg: "" })} placeholder="여기에 붙여넣기" placeholderTextColor={t.sub} autoCorrect={false}
            style={{ minHeight: 160, maxHeight: 320, fontSize: 15, lineHeight: 22, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, padding: 12, fontFamily: FONT.reg, textAlignVertical: "top" }} />
          {!!imp.msg && <T style={{ fontSize: 14, color: t.blue }}>{imp.msg}</T>}
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
            <Btn label="닫기" onPress={() => setImp({ ...imp, open: false })} />
            <Btn kind="solid" label="넣기" disabled={!imp.text.trim()} onPress={() => {
              const { out, bad, same } = readAnns(imp.text, getSaved().anns);
              if (out.length) { addAnns(out); reveal("days"); }
              setImp({ open: true, text: bad.join("\n"), msg: `${out.length}개 넣었어요.` + (same ? ` (이미 있는 ${same}개 제외)` : "") + (bad.length ? ` 읽지 못한 ${bad.length}줄은 남겨뒀어요.` : "") });
            }} />
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* a held entry: copy or cut it; a day, with something copied: paste it there */}
      <Modal visible={!!hold} transparent animationType="fade" onRequestClose={() => setHold(null)}>
        {/* a phone's browser sends a click right after the finger lifts: it must not shut the menu it opened */}
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)", justifyContent: "center", padding: 24 }} onPress={() => Date.now() - holdAt.current > 500 && setHold(null)} accessibilityLabel="닫기">
          <Pressable onPress={() => {}} style={{ backgroundColor: t.bg, borderWidth: 1, borderColor: t.ink, padding: 16, gap: 4, maxWidth: 360, width: "100%", alignSelf: "center" }}>
            <T numberOfLines={2} style={{ fontSize: 18, letterSpacing: -0.6, marginBottom: 6 }}>{hold?.e ? hold.e.name : hold?.day ? longDay(hold.day) : ""}</T>
            {hold?.e ? (
              <>
                <Btn kind="line" label="복사" onPress={() => { setClip({ e: hold.e!, cut: false }); setHold(null); setTodos(false); }} />
                {movable(hold.e) && <Btn kind="line" label="잘라내기" onPress={() => { setClip({ e: hold.e!, cut: true }); setHold(null); setTodos(false); }} />}
                {clip && !!hold.e.s && <Btn kind="line" label="이 날짜에 붙여넣기" onPress={() => paste(hold.e!.s)} />}
              </>
            ) : clip && hold?.day ? (
              <>
                <T numberOfLines={1} style={{ fontSize: 13, color: t.sub, marginBottom: 4 }}>{`${clip.cut ? "잘라낸" : "복사한"} 일정 · ${clip.e.name}`}</T>
                <Btn kind="solid" label="붙여넣기" onPress={() => paste(hold.day!)} />
                <Btn kind="line" label={clip.cut ? "잘라내기 취소" : "복사 취소"} onPress={() => { setClip(null); setHold(null); }} />
              </>
            ) : (
              <T style={{ fontSize: 14, color: t.sub, lineHeight: 20 }}>일정을 꾹 눌러 복사하거나 잘라낸 뒤 붙여넣을 수 있어요.</T>
            )}
            <Btn label="닫기" onPress={() => setHold(null)} style={{ alignSelf: "flex-end", marginTop: 4 }} />
          </Pressable>
        </Pressable>
      </Modal>
      {drag && (() => {
        // the entry as it looks in the list, in its own colours
        const c = ink(drag.e), e = drag.e, plain = e.todo || e.kind == "range" || !!e.ann || e.hol;
        return (
          <View pointerEvents="none" style={{ position: "absolute", top: drag.y - 44, maxWidth: 280, flexDirection: "row", alignItems: "center", gap: 4, ...(drag.x > width / 2 ? { right: Math.max(4, width - drag.x - 20), flexDirection: "row-reverse" } : { left: Math.max(4, drag.x - 20) }) }}>
            <View style={{ flexShrink: 1, backgroundColor: plain ? t.bg : c.b, borderWidth: plain ? 1.5 : 0, borderColor: e.todo ? t.ink : c.c, paddingHorizontal: 8, paddingVertical: 4, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 }}>
              <T numberOfLines={1} style={{ fontSize: 15, color: e.todo ? t.ink : plain ? c.c : c.tx }}>{(e.tag ? `[${e.tag}] ` : "") + (!plain && !e.all ? "· " : "") + e.name}</T>
            </View>
            {(drag.flip || drag.to) && <T style={{ fontSize: 12, fontFamily: FONT.mono, color: t.bg, backgroundColor: t.ink, paddingHorizontal: 5, paddingVertical: 2 }}>{drag.flip ? (drag.flip > 0 ? "다음 달 ›" : "‹ 지난 달") : `→ ${+drag.to!.slice(5, 7)}/${+drag.to!.slice(8)}`}</T>}
          </View>
        );
      })()}

      {/* the day sheet */}
      <Modal visible={dayOpen} transparent animationType="slide" onRequestClose={() => setDayOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)" }} onPress={() => setDayOpen(false)} accessibilityLabel="닫기" />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, minHeight: "46%", maxHeight: "80%", backgroundColor: t.bg, padding: 16, paddingBottom: 96 + ins.bottom }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <T style={{ flex: 1, fontSize: 24, letterSpacing: -1 }}>{longDay(sel)}</T>
            <Btn label="×" onPress={() => setDayOpen(false)} textStyle={{ fontSize: 30, fontFamily: FONT.thin }} />
          </View>
          <ScrollView>
            {dayList.map((e) => <EntryRow key={e.id + e.cal} e={e} onOpen={() => setEdit({ open: true, entry: e })} onTick={() => tick(e)} />)}
            {!dayList.length && <T style={{ color: t.sub, paddingVertical: 12, fontSize: 15 }}>{tagSel.length ? `${tagLab} 일정 없음` : "일정 없음"}</T>}
          </ScrollView>
          <Fab label="이 날짜에 추가" bottom={16 + ins.bottom} onPress={() => setEdit({ open: true, entry: null })} />
        </View>
        <EditSheet open={edit.open && dayOpen} entry={edit.entry} sel={sel} tag={tag} cals={cals} onClose={() => setEdit({ open: false, entry: null })} onSaved={(k, src) => after(k, src)} />
      </Modal>
      <EditSheet open={edit.open && !dayOpen} undated={edit.undated} entry={edit.entry} sel={sel} tag={tag} cals={cals} onClose={() => setEdit({ open: false, entry: null })} onSaved={(k, src) => after(k, src)} />

      {/* sharing one project */}
      <Modal visible={share.open} transparent animationType="fade" onRequestClose={() => setShare({ ...share, open: false })}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)", justifyContent: "center", padding: 16 }}>
          <View style={{ backgroundColor: t.bg, padding: 20 }}>
            <T style={{ fontSize: 28, letterSpacing: -1.2 }}>{tag} 일정 공유</T>
            <T style={{ fontSize: 16, fontFamily: FONT.semi, marginTop: 18, marginBottom: 4 }}>공유 페이지</T>
            {!SP.shareReady() ? (
              <T style={{ fontSize: 14, color: t.sub }}>지금은 공유 페이지를 만들 수 없어요.</T>
            ) : tag && saved.shares[tag] ? (
              <>
                <T selectable style={{ fontSize: 14, color: t.blue, marginBottom: 8 }}>{SP.pageUrl(saved.shares[tag])}</T>
                <T style={{ fontSize: 13, color: t.sub, marginBottom: 8 }}>링크가 있으면 누구나 볼 수 있어요. 비공개 일정은 보이지 않아요.</T>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Btn kind="solid" label="링크 복사" onPress={async () => { await Clipboard.setStringAsync(SP.pageUrl(saved.shares[tag!])); setPage({ ...page, msg: "링크를 복사했어요." }); }} />
                  {(Platform.OS != "web" || typeof navigator.share == "function") && <Btn kind="line" label="링크 보내기" onPress={() => Share.share({ message: `${tag} 일정\n${SP.pageUrl(saved.shares[tag!])}` })} />}
                  <Btn kind="line" label="열기" onPress={() => Linking.openURL(SP.pageUrl(saved.shares[tag!]))} />
                  <Btn kind="danger" label={page.arm ? "끌까요?" : "페이지 끄기"} disabled={page.busy}
                    onPress={async () => {
                      if (!page.arm) return setPage({ ...page, arm: true });
                      setPage({ busy: true, msg: "", arm: false });
                      try { await SP.closePage(tag!); setPage({ busy: false, msg: "페이지를 껐어요.", arm: false }); }
                      catch (e: any) { setPage({ busy: false, msg: e?.message || "페이지를 끄지 못했어요.", arm: false }); }
                    }} />
                </View>
              </>
            ) : (
              <>
                <T style={{ fontSize: 13, color: t.sub, marginBottom: 8 }}>{tag} 일정을 달력과 목록으로 보여주는 웹 페이지를 만들어. 링크는 그대로 두고 내용만 자동으로 바뀌어.</T>
                <Btn kind="solid" label={page.busy ? "만드는 중…" : "공유 페이지 만들기"} disabled={page.busy} style={{ alignSelf: "flex-start" }}
                  onPress={async () => {
                    setPage({ busy: true, msg: "", arm: false });
                    try { await SP.openPage(tag!, cals); setPage({ busy: false, msg: "", arm: false }); }
                    catch (e: any) { setPage({ busy: false, msg: e?.message || G.why(e), arm: false }); }
                  }} />
              </>
            )}
            {!!page.msg && <T style={{ fontSize: 14, color: page.msg.includes("복사") ? t.blue : t.red, marginTop: 8 }}>{page.msg}</T>}
            <T style={{ fontSize: 16, fontFamily: FONT.semi, marginTop: 22 }}>글로 보내기</T>
            <T style={{ fontSize: 14, color: t.sub, marginVertical: 10 }}>{share.info}</T>
            <TextInput editable={false} multiline value={share.text} style={{ maxHeight: 280, minHeight: 120, fontSize: 15, lineHeight: 24, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: t.line, padding: 12, fontFamily: FONT.reg }} />
            <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
              <View style={{ flex: 1 }} />
              <Btn label="닫기" onPress={() => setShare({ ...share, open: false })} />
              <Btn kind="line" label="복사" disabled={!share.text} onPress={async () => { await Clipboard.setStringAsync(share.text); setShare({ ...share, info: "복사했어요." }); }} />
              <Btn kind="solid" label="보내기" disabled={!share.text} onPress={() => Share.share({ message: share.text })} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );

  function after(k: string, src: string) {
    if (src) reveal(src);
    // on the to-do page the month stays where it was
    if (k && !todos) { setSel(k); if (k.slice(0, 7) != cur.slice(0, 7)) setCur(k.slice(0, 7) + "-01"); }
    if (G.ready()) { setCache((c) => ({ [cur]: c[cur] })); load(k && k.slice(0, 7) != cur.slice(0, 7) ? k.slice(0, 7) + "-01" : cur); }
    SP.syncSoon(cals, 2500);
    if (src && src != "todo" && src != "days" && src != "device") save({ calLast: src });
  }
}

function Note({ t, children, retry }: { t: ReturnType<typeof useTheme>; children: React.ReactNode; retry?: () => void }) {
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 12, padding: 12, backgroundColor: t.soft, flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
      <T style={{ fontSize: 14, flexShrink: 1 }}>{children}</T>
      {retry && <Btn label="다시 시도" onPress={retry} style={{ minHeight: 32, paddingHorizontal: 6 }} textStyle={{ fontSize: 14, textDecorationLine: "underline" }} />}
    </View>
  );
}

/** a magnifier, drawn: a ring and a handle */
/** a ticked box: the to-do page; filled while it is open */
function Tick({ color, bg, on }: { color: string; bg: string; on: boolean }) {
  return (
    <View style={{ width: 18, height: 18, borderWidth: 1.6, borderColor: color, backgroundColor: on ? color : "transparent", alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 9, height: 5, marginTop: -3, borderLeftWidth: 1.6, borderBottomWidth: 1.6, borderColor: on ? bg : color, transform: [{ rotate: "-45deg" }] }} />
    </View>
  );
}

function TagIcon({ color }: { color: string }) {
  // a folder: a tab on top of a box
  return (
    <View style={{ width: 20, height: 20 }}>
      <View style={{ position: "absolute", left: 1, top: 3, width: 8, height: 4.5, borderWidth: 1.6, borderBottomWidth: 0, borderColor: color, borderTopLeftRadius: 1.5, borderTopRightRadius: 1.5 }} />
      <View style={{ position: "absolute", left: 1, top: 6, width: 18, height: 12, borderWidth: 1.6, borderColor: color, borderRadius: 1.5 }} />
    </View>
  );
}

function Mag({ color }: { color: string }) {
  return (
    <View style={{ width: 20, height: 20 }}>
      <View style={{ position: "absolute", left: 1, top: 1, width: 13, height: 13, borderRadius: 7, borderWidth: 1.6, borderColor: color }} />
      <View style={{ position: "absolute", left: 12.5, top: 14, width: 7, height: 1.8, backgroundColor: color, transform: [{ rotate: "45deg" }] }} />
    </View>
  );
}
