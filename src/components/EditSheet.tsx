import React, { useEffect, useRef, useState } from "react";
import { Dimensions, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as IOS from "../lib/ios";
import { Scope, Vals, own, remove, saveEntry, seriesOf, alarmOf } from "../lib/actions";
import { ALL_DAY, TIMED, alarmText, askAlarms } from "../lib/notify";
import { DAY, dow, key, longDay, plus, span, today } from "../lib/date";
import { quick } from "../lib/quick";
import { Cal, isTaskList, label, why } from "../lib/google";
import { Entry, KIND, Kind, annOn } from "../lib/model";
import { DW, ORDK, Rule, UNIT, buildR, days, first, isLast, newR, nth, parseR } from "../lib/rrule";
import { getSaved, newRun, nextSlot, save, useSaved } from "../lib/store";
import { FONT, HEX, PALS, SW, isDarkHex, useTheme } from "../lib/theme";
import { useBack } from "./ink";
import { Btn, Field, Label, Seg, T, When } from "./ui";

const HINT: Record<Kind, string> = { ann: "기념일 이름", range: "기간 일정 이름", todo: "할일 이름", event: "일정 이름" };
type Ask = { title: string; opts: Partial<Record<Scope, string>>; run: (w: Scope) => Promise<void> } | null;

export function EditSheet({ open, entry, sel, tag, cals, onClose, onSaved, undated }: { open: boolean; entry: Entry | null; sel: string; undated?: boolean; tag: string | null; cals: Cal[]; onClose: () => void; onSaved: (k: string, src: string) => void }) {
  const t = useTheme();
  const ins = useSafeAreaInsets();
  const back = useBack();
  const { tags, shared, defCal, tagUse } = useSaved();
  // events go to calendars, to-dos also to the Reminders' lists
  const write = cals.filter((c) => !c.hol && c.write && !isTaskList(c.id));
  const remW = cals.filter((c) => c.write && isTaskList(c.id));
  // where a new one goes: events to the default calendar, to-dos to the default to-do list (each if still there)
  const evDef = () => (defCal && (local(defCal.id) || write.some((c) => c.id == defCal.id)) ? defCal.id : "device");
  const todoDef = () => { const id = getSaved().prefs.todoCal; return local(id) || remW.some((c) => c.id == id) ? id : "device"; };
  // the app's own places: the person's calendar and the shared ones they may change
  const mine = [["device", "내 캘린더"], ...Object.entries(shared).filter(([, c]) => c.role != "view").map(([id, c]) => ["sc:" + id, "공유 · " + c.name])];
  const local = (c: string) => mine.some(([id]) => id == c);
  const [kind, setKind] = useState<Kind>("event");
  const [name, setName] = useState("");
  const [tg, setTg] = useState("");
  const [s, setS] = useState(sel);
  const [f, setF] = useState(sel);
  const [all, setAll] = useState(false);
  const [st, setSt] = useState("10:00");
  const [et, setEt] = useState("11:00");
  const lastSt = useRef("10:00"); // the last start that was a whole time
  const [priv, setPriv] = useState(false);
  const [alarm, setAlarm] = useState<number | null>(null);
  const [cal, setCal] = useState("device");
  const [col, setCol] = useState("");
  const [R, setR] = useState<Rule>(newR());
  const [R0, setR0] = useState("");
  const [an, setAn] = useState({ m: 1, d: 1, y: 0, lunar: false, leap: false });
  const [bad, setBad] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [loc, setLoc] = useState("");
  const [note, setNote] = useState("");
  const [timeFocus, setTimeFocus] = useState(false);
  // beyond the basics, a part shows once it has something or is added from "항목 추가"
  const [more, setMore] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  // the color and calendar pills under the title open their pickers in place
  const [pop, setPop] = useState<"" | "color" | "cal">("");
  const [tone, setTone] = useState("base"), [hexIn, setHexIn] = useState("");
  // project tags are not listed (a client may be watching): typing shows the ones that match
  const [tagTyped, setTagTyped] = useState(false);
  // "+ 새 색으로": the same project name starts again as a new project from this day
  const [fresh, setFresh] = useState(false);
  // a new event's or to-do's title that says when ("내일 3시 회의") sets the day and time, unless turned off
  const [qOff, setQOff] = useState("");
  const [arm, setArm] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [series, setSeries] = useState<Awaited<ReturnType<typeof seriesOf>> | null>(null);
  const turn = useRef(0);
  // the keyboard: on an iPhone the sheet starts below the top of the screen, so the space it leaves is measured,
  // and a field it would cover is scrolled up into sight
  const [sheetTop, setSheetTop] = useState(0);
  const sv = useRef<any>(null), sy = useRef(0), footH = useRef(70);
  // room under the fields as tall as the keyboard: whatever it covers can always be scrolled up into sight
  const [kb, setKb] = useState(0);
  useEffect(() => {
    if (Platform.OS != "ios") return;
    const a = Keyboard.addListener("keyboardWillShow", (e) => setKb(e.endCoordinates.height));
    const b = Keyboard.addListener("keyboardWillHide", () => setKb(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  const reveal = (e: any) => {
    if (Platform.OS != "ios") return;
    const n = e?.currentTarget || e?.target;
    setTimeout(() => n?.measureInWindow?.((_x: number, y: number, _w: number, h: number) => {
      const k = Keyboard.metrics(), limit = (k ? k.screenY : Dimensions.get("window").height) - footH.current - 12;
      if (y + h > limit) sv.current?.scrollTo({ y: sy.current + y + h - limit, animated: true });
    }), 350);
  };
  const x = entry;
  // a new entry's reminder follows the settings (종일 or not) until it is changed by hand
  const autoAl = useRef(false);
  const defAl = (allDay: boolean) => { const p = getSaved().prefs, v = allDay ? p.alarmAll : p.alarm; return v >= 0 ? v : null; };
  const ro = !!x && ((x.hol && !x.ann) || x.locked);

  useEffect(() => {
    if (!open) return;
    const my = ++turn.current;
    setBad(""); setErr(""); setArm(false); setBusy(false); setSeries(null); setAsk(null);
    const e = x;
    // a new entry goes to the calendar picked in the settings (내 캘린더 unless another was picked), if it can still be written to
    const dc = defCal && (local(defCal.id) || write.some((c) => c.id == defCal.id)) ? defCal.id : "device";
    setKind(e?.kind || "event"); setName(e?.name == "(제목 없음)" ? "" : e?.name || ""); setTg(e ? e.tag : tag || "");
    setQOff(""); setS(e ? e.s : sel); setF(e ? (e.all ? e.f : e.re) : sel); setAll(e ? e.all : true);
    // a new one starts at the next full hour and lasts an hour
    const h = Math.min(23, new Date().getHours() + 1), hh = (n: number) => String(n % 24).padStart(2, "0") + ":00";
    setSt(e?.st || hh(h)); lastSt.current = e?.st || hh(h); setEt(e?.et || hh(h + 1)); setLoc(e?.loc || ""); setNote(e?.note || ""); setTimeFocus(false); setPriv(e ? e.priv : false); setAlarm(e ? alarmOf(e) : null); autoAl.current = !e;
    setCal(e ? e.cal || "device" : dc); setCol(e ? own(e) : "");
    const a = e?.ann || { m: +(e?.s || sel).slice(5, 7), d: +(e?.s || sel).slice(8), y: 0, lunar: false, leap: false };
    setAn({ m: a.m, d: a.d, y: a.y, lunar: a.lunar, leap: a.leap });
    // from the to-do page: a to-do with no day
    if (!e && undated) { setKind("todo"); setS(""); setAll(true); setPriv(true); setCal(todoDef()); }
    const r = e?.rec ? newR() : parseR(e?.recur, e?.s || sel);
    const m: string[] = [];
    if (e ? e.tag : tag) m.push("tag");
    if (e && (e.rec || r.f)) m.push("rep");
    if (e && alarmOf(e) != null) m.push("alarm");
    if (e?.loc) m.push("loc");
    if (e?.note) m.push("note");
    if (e && e.priv != (e.kind == "todo")) m.push("priv");
    if (e && own(e)) m.push("color");
    setMore(m); setAdding(false); setPop(""); setTagTyped(false); setFresh(false);
    setR(r); setR0(e && !e.rec && e.s ? buildR(e.s, e.all, r) : "");
    if (e?.rec && !((e.hol && !e.ann) || e.locked))
      seriesOf(e).then((m) => {
        if (turn.current != my) return;
        setSeries(m); setR({ ...m.o, d: [...m.o.d] }); setR0(buildR(e.s, e.all, m.o));
      }).catch(() => {});
  }, [open, x]);

  // a new start time takes the end along, keeping how long it was (an hour when that was nothing)
  // the end follows the start, as long as it was: only once the start typed is a time (half typed, it waits)
  const moveStart = (v: string) => {
    setSt(v);
    const a = clock(v);
    if (!a) return;
    const was = clock(lastSt.current), e0 = clock(et);
    lastSt.current = a;
    let len = was && e0 ? mins(e0) - mins(was) : 60;
    if (len <= 0) len += 1440;
    if (len <= 0 || len >= 1440) len = 60;
    const e = (mins(a) + len) % 1440;
    setEt(`${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`);
  };
  const pickKind = (k: Kind) => {
    setKind(k);
    if (!x) { setAll(true); setPriv(k == "todo"); setCal(k == "todo" ? todoDef() : evDef()); }
    if (k == "range" && !(f > s) && s) setF(plus(s, 1));
    if (k != "todo" && !s) setS(sel);
  };
  const isTodo = kind == "todo", isAnn = kind == "ann";
  useEffect(() => {
    if (!open || !autoAl.current || isAnn) return;
    const v = defAl(isTodo || all);
    setAlarm(v);
    if (v != null) setMore((m) => (m.includes("alarm") ? m : [...m, "alarm"]));
  }, [open, all, kind]);
  // an event can last several days too (a holiday): an end day after the start makes it a range, kept in the calendar picked
  const many = kind == "event" && !!s && f > s;
  const vals = (): Vals => ({ kind, name: name.trim(), tag: tg.replace(/[\[\]]/g, "").trim(), s, f: kind == "range" || many ? f : !all && (clock(et) || et) <= (clock(st) || st) ? plus(s, 1) : s, all: isTodo || all, st: clock(st) || st, et: clock(et) || et, priv, cal: isTodo ? (local(cal) || isTaskList(cal) ? cal : "device") : isTaskList(cal) ? "device" : cal, color: col, R, ann: an, alarm: isAnn ? null : alarm, loc: isAnn || isTodo ? "" : loc.trim(), note: isAnn ? "" : note.trim() });

  const q = !x && (kind == "event" || kind == "todo") && name != qOff ? quick(name, today()) : null;
  const qUse = q && (kind == "event" ? q : q.s ? q : null);
  const qText = qUse ? [qUse.s && longDay(qUse.s), kind == "event" && qUse.st && `${qUse.st}–${qUse.et}`].filter(Boolean).join(" ") : "";
  // "[엣하트] 연출미팅": what is in brackets becomes the project, the rest the title (not for anniversaries)
  const pull = (v: string) => {
    if (isAnn) return null;
    const m = v.match(/\[([^\[\]]+)\]/);
    const g = m?.[1].trim();
    return g ? { tag: g, name: (v.slice(0, m!.index) + v.slice(m!.index! + m![0].length)).replace(/\s{2,}/g, " ").replace(/^\s+/, "") } : null;
  };
  const fail = (id: string) => { setBad(id); setErr(""); };
  const run = async (fn: () => Promise<void>, z: string, src: string) => {
    setBusy(true); setErr("");
    try {
      await fn();
      const g = tg.replace(/[\[\]]/g, "").trim();
      if (g && fresh) newRun(g, (qUse?.s) || s || today());
      if (g) save({ tagUse: { ...getSaved().tagUse, [g]: Date.now() } });
      onSaved(z, src); onClose();
    }
    catch (e: any) { setErr(e?.message == "keep" ? "이 반복 일정은 구글 캘린더에서 수정해 주세요." : why(e)); }
    finally { setBusy(false); }
  };

  const submit = () => {
    const V = vals();
    if (qUse) {
      V.name = qUse.name;
      if (qUse.s) { V.s = V.f = qUse.s; if (kind == "event") V.kind = "event"; }
      if (kind == "event" && qUse.st) { V.all = false; V.st = qUse.st; V.et = qUse.et; V.f = qUse.et <= qUse.st ? plus(V.s, 1) : V.s; }
    }
    if (!V.name) return fail("name");
    if (isAnn) {
      if (an.y && !(an.y >= 1900 && an.y <= 2100)) return fail("year");
      return run(() => saveEntry(x, V), "", "days");
    }
    if (!s && (!isTodo || R.f)) return fail("start");
    if ((kind == "event" || kind == "range") && !all && !qUse?.st && (!clock(st) || !clock(et))) return fail("time");
    if (!local(V.cal) && ![...write, ...remW].some((c) => c.id == V.cal)) return setErr("저장할 캘린더가 없어요.");
    if (kind == "event" && f && s && f < s) return fail("end");
    if (many && !all && +new Date(`${f}T${V.et}`) <= +new Date(`${s}T${V.st}`)) return fail("end");
    if (kind == "range" && (!(V.f > s) || (!all && +new Date(`${V.f}T${V.et}`) - +new Date(`${s}T${V.st}`) < 864e5))) return fail("end");
    if (R.f && R.f != "KEEP") {
      if (R.e == "until" && !(R.until >= s)) return fail("until");
      const d = days(s, R);
      const gap = R.f == "DAILY" ? R.n : R.f == "WEEKLY" ? (d.length > 1 ? Math.min(...d.map((v, i) => (i ? v - d[i - 1] : v + 7 * R.n - d[d.length - 1]))) : 7 * R.n) : R.f == "MONTHLY" ? 28 * R.n : 365;
      if (kind == "range" && span(s, V.f) >= gap) return fail("n");
    }
    const src = isTodo ? "todo" : V.cal;
    if (!x?.rec) return run(() => saveEntry(x, V, "one", R0), V.s, src);
    // one day of a series: ask which part the change is for
    const ch = { name: V.name != x.name, g: V.tag != x.tag, all: V.all != x.all, pv: priv != x.priv, col: col != own(x), c: V.cal != (x.cal || "device"), s: s != x.s,
      len: span(s, V.f) != span(x.s, x.all ? x.f : x.re), time: !V.all && (st != x.st || et != x.et), kind: kind != x.kind, rule: buildR(x.s, x.all, R) != R0, al: alarm != alarmOf(x) };
    if (!Object.values(ch).some(Boolean)) return onClose();
    const keep = series?.o.f == "KEEP", w = isTodo || x.src == "device" ? "할일" : "일정";
    setAsk({
      title: `반복 ${w} 수정`,
      opts: { ...(ch.rule ? {} : { one: "" }), ...(keep ? {} : { from: "" }), all: ch.rule || ch.s ? "따로 수정한 날짜는 원래대로 돌아갑니다" : "" },
      run: (w) => run(() => saveEntry(x, V, w, R0), V.s, src),
    });
  };
  const del = () => {
    if (!x) return;
    if (x.rec)
      return setAsk({ title: `반복 ${x.todo ? "할일" : "일정"} 삭제`, opts: { one: "", ...(series?.o.f == "KEEP" ? {} : { from: "" }), all: "" }, run: (w) => run(() => remove(x, w), x.s, "") });
    if (!arm) return setArm(true);
    run(() => remove(x), x.s, "");
  };

  // ---- repeat ----
  const rs = s || sel;
  const rset = (p: Partial<Rule>) => setR((r) => {
    const n = { ...r, ...p };
    if (n.m == "nth" && nth(rs) > 4) n.m = "last";
    if (n.m == "last" && !isLast(rs)) n.m = "nth";
    return n;
  });
  const rsum = () => {
    if (!s) return "";
    if (R.f == "KEEP") return "구글에서 만든 반복 방식을 유지합니다.";
    if (!R.f) return "";
    const ev = R.n == 1 ? { DAILY: "매일", WEEKLY: "매주", MONTHLY: "매월", YEARLY: "매년" }[R.f] : `${R.n}${UNIT[R.f]}마다`, w = DAY[dow(s)] + "요일";
    const on = R.f == "WEEKLY" ? " " + days(s, R).map((i) => DAY[i]).join("·") : R.f == "MONTHLY" ? " " + (R.m == "day" ? +s.slice(8) + "일" : (R.m == "last" ? "마지막" : ORDK[nth(s)]) + " " + w) : R.f == "YEARLY" ? ` ${+s.slice(5, 7)}월 ${+s.slice(8)}일` : "";
    const to = R.e == "count" ? `, 모두 ${R.count}번` : R.e == "until" && R.until ? `, ${+R.until.slice(0, 4)}년 ${+R.until.slice(5, 7)}월 ${+R.until.slice(8)}일까지` : ", 계속";
    const fs = first(s, R);
    return ev + on + to + (fs != s ? ` (첫 일정 ${+fs.slice(5, 7)}/${+fs.slice(8)} ${DAY[dow(fs)]})` : "") + (R.f == "MONTHLY" && R.m == "day" && +s.slice(8) > 28 ? ` (${+s.slice(8)}일이 없는 달 제외)` : "");
  };
  const showRep = !isAnn && !!s && !(x?.rec && !series);

  // ---- anniversary ----
  const annNext = () => {
    const t0 = key(new Date()), y = +t0.slice(0, 4);
    const k = [y - 1, y, y + 1, y + 2].map((y) => annOn(an, y)).find((k) => k && k >= t0);
    return k ? `다음 날짜는 ${+k.slice(0, 4)}년 ${+k.slice(5, 7)}월 ${+k.slice(8)}일 ${DAY[dow(k)]}요일` : "";
  };
  const dmax = an.lunar ? 30 : [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][an.m - 1];

  // ---- parts behind "항목 추가" ----
  const has = (k: string) => more.includes(k);
  const tq = tg.replace(/[\[\]]/g, "").trim().toLowerCase();
  const tagHits = !tagTyped || !tq ? [] : Object.keys(tags)
    .filter((g) => g.toLowerCase().includes(tq))
    // most recently used first; ones never picked here, newest made first
    .sort((p, q) => (tagUse?.[q] || 0) - (tagUse?.[p] || 0) || tags[q] - tags[p]);
  const tagDay = s || today();
  const same = tagTyped && tq ? Object.keys(tags).find((g) => g.toLowerCase() == tq) : undefined;
  const newBack = t.bgs[nextSlot() % t.bgs.length];
  const tagBack = fresh ? newBack : back(tg in tags ? tg : "", tagDay);
  const calOk = !isAnn && (!isTodo || mine.length > 1 || remW.length > 0);
  const calName = [...mine, ...[...write, ...remW].map((c) => [c.id, label(c)])].find(([id]) => id == cal)?.[1] || "";
  const extra = ([
    ["rep", "반복", "", showRep], ["alarm", "알림", "", !isAnn], ["loc", "장소", "", !isAnn && !isTodo],
    ["note", "메모", "", !isAnn], ["priv", "비공개", "", !isAnn],
  ] as [string, string, string, boolean][]).filter(([k, , , ok]) => ok && !has(k));
  const addPart = (k: string) => {
    setMore((m) => [...m, k]); setAdding(false);
    // repeat, alarm and private are picked, not typed: the keyboard goes, and the new part is scrolled to
    if (k != "loc" && k != "note") Keyboard.dismiss();
    setTimeout(() => sv.current?.scrollToEnd({ animated: true }), 300);
    if (k == "alarm" && alarm == null) { autoAl.current = false; setAlarm(defAl(isTodo || all) ?? (isTodo || all ? 0 : 10)); askAlarms(); }
    if (k == "priv") setPriv(true);
  };

  const box = { borderColor: t.red, borderWidth: 2 };
  return (
    <Modal visible={open} animationType="slide" presentationStyle={Platform.OS == "ios" ? "pageSheet" : undefined} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS == "ios" ? "padding" : undefined} keyboardVerticalOffset={sheetTop} style={{ flex: 1, backgroundColor: t.bg }}
        onLayout={(e) => setSheetTop(Math.max(0, Dimensions.get("screen").height - e.nativeEvent.layout.height))}>
        <ScrollView ref={sv} onScroll={(e) => { sy.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={32} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: Platform.OS == "ios" ? 24 : ins.top + 16, paddingBottom: 20 + kb }}>
          <T style={{ fontSize: 28, letterSpacing: -1.2, marginBottom: 12 }}>{ro ? x!.title : x ? KIND[x.kind] + " 수정" : "추가"}</T>
          {ro ? (
            <T style={{ fontSize: 14, color: t.sub }}>{x!.src == "device" && x!.cal.startsWith("sc:") ? "보기 전용 공유 캘린더 일정이에요." : x!.bday ? "구글 연락처의 생일은 연락처에서 수정해 주세요." : x!.hol ? "휴일 일정은 수정할 수 없어요." : x!.cal.startsWith("ios:") ? "이 일정은 " + IOS.PHONE + " 캘린더 앱에서 수정해 주세요." : "이 일정은 구글 캘린더에서 수정해 주세요."}</T>
          ) : (
            <>
              {!x?.ann && (
                <Seg items={(x?.rec ? ["event", "range", "todo"] : ["event", "range", "todo", "ann"]).map((k) => [k as Kind, KIND[k as Kind]])} on={(k) => k == kind} pick={pickKind} />
              )}
              <Label>제목</Label>
              <Field onFocus={reveal} bad={bad == "name"} value={name} onChangeText={(v) => { setBad(""); const g = pull(v); if (g) { setName(g.name); setTg(g.tag); setTagTyped(false); setFresh(false); } else setName(v); }} placeholder={x ? HINT[kind] : kind == "event" ? "예: 내일 오후 3시 회의" : kind == "todo" ? "예: 금요일 보고서 내기" : HINT[kind]} autoFocus={!x} returnKeyType="done" onSubmitEditing={() => qUse && submit()} />
              {!!qUse && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6, backgroundColor: t.soft, paddingLeft: 10 }}>
                  <T style={{ flex: 1, fontSize: 13, color: t.ink, lineHeight: 18, paddingVertical: 8 }}>{`→ ${qText} · ${qUse.name}`}</T>
                  <Btn label="그대로 두기" onPress={() => setQOff(name)} textStyle={{ fontSize: 13, color: t.sub }} />
                </View>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                <Pill label="색" on={pop == "color"} onPress={() => { setPop(pop == "color" ? "" : "color"); setTone(toneOf(col)); setHexIn(col); }} fill={col || tagBack} />
                {calOk && <Pill label={calName || "캘린더"} on={pop == "cal"} onPress={() => setPop(pop == "cal" ? "" : "cal")} />}
              </View>
              {pop == "color" && (
                <View style={{ marginTop: 10, gap: 8 }}>
                  {/* colours by tone, as tabs; the first are the app's own, one for each of Google's colours */}
                  <Seg wrap items={TONES.map(([k, l]) => [k, l] as [string, string])} on={(k) => k == tone} pick={(k) => { setTone(k); if (k == "code") setHexIn(col); }} />
                  {tone == "code" ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ width: 44, height: 44, backgroundColor: HEX.test(hexIn) ? hexIn : "transparent", borderWidth: 1, borderColor: t.line }} />
                      <View style={{ flex: 1 }}>
                        <Field onFocus={reveal} value={hexIn} placeholder="#5145a3" accessibilityLabel="색 코드" autoCapitalize="none" autoCorrect={false} maxLength={7}
                          onChangeText={(v) => { const h = (v.startsWith("#") ? v : "#" + v).toLowerCase(); setHexIn(v ? h : ""); if (HEX.test(h)) setCol(h); }} />
                      </View>
                    </View>
                  ) : (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {/* every tone starts with the project's own colour */}
                      {<Pressable accessibilityLabel="기본 색" onPress={() => { setCol(""); setPop(""); }} style={[sw, { backgroundColor: tagBack }, !col && { borderWidth: 2, borderColor: t.ink }]}><T style={{ fontSize: 13 }}>기본</T></Pressable>}
                      {(PALS[tone] || SW).map((h, i) => <Pressable key={h} accessibilityLabel={`색 ${i + 1}`} onPress={() => { setCol(h); setPop(""); }} style={[sw, { backgroundColor: h }, col == h && { borderWidth: 3, borderColor: t.ink }]} />)}
                    </View>
                  )}
                  {tone != "base" && !local(cal) && <T style={{ fontSize: 13, color: t.sub }}>{tone == "code" ? "이 앱에서는 고른 색 그대로, 구글 캘린더에서는 가장 비슷한 색으로 보여요." : tone == "grey" ? "이 앱에서는 고른 색 그대로, 구글 캘린더에서는 회색으로 보여요." : "이 앱에서는 고른 색 그대로, 구글 캘린더에서는 같은 자리의 구글 색으로 보여요."}</T>}
                </View>
              )}
              {pop == "cal" && calOk && (
                <View style={{ gap: 6, marginTop: 10 }}>
                  {[...mine, ...(isTodo ? remW : write).map((c) => [c.id, label(c)])].map(([id, n]) => (
                    <Pressable key={id} onPress={() => { setCal(id); setPop(""); }} accessibilityRole="radio" accessibilityState={{ selected: cal == id }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, paddingHorizontal: 12, borderWidth: 1, borderColor: cal == id ? t.ink : t.line, backgroundColor: cal == id ? t.soft : "transparent" }}>
                      <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: t.ink, alignItems: "center", justifyContent: "center" }}>{cal == id && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.ink }} />}</View>
                      <T style={{ fontSize: 15, flex: 1, fontFamily: cal == id ? FONT.semi : FONT.reg }}>{n}</T>
                    </Pressable>
                  ))}
                </View>
              )}
              {isAnn ? (
                <>
                  <Seg style={{ marginTop: 14 }} items={[[0, "양력"], [1, "음력"]]} on={(v) => !!v == an.lunar} pick={(v) => setAn({ ...an, lunar: !!v, d: Math.min(an.d, v ? 30 : an.d) })} />
                  <Label>월</Label>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <Chip key={m} on={an.m == m} label={`${m}`} onPress={() => setAn({ ...an, m, d: Math.min(an.d, an.lunar ? 30 : [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]) })} w="15%" />)}
                  </View>
                  <Label>일</Label>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                    {Array.from({ length: dmax }, (_, i) => i + 1).map((d) => <Chip key={d} on={an.d == d} label={`${d}`} onPress={() => setAn({ ...an, d })} w="12.5%" />)}
                  </View>
                  {an.lunar && <Check label="윤달" value={an.leap} set={(v) => setAn({ ...an, leap: v })} />}
                  <Label>태어난 해, 시작한 해</Label>
                  <Field onFocus={reveal} bad={bad == "year"} keyboardType="number-pad" value={an.y ? String(an.y) : ""} onChangeText={(v) => setAn({ ...an, y: parseInt(v) || 0 })} placeholder="선택" />
                  <T style={{ fontSize: 14, color: t.sub, marginTop: 10 }}>{annNext()}</T>
                </>
              ) : (
                <>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Label>{kind == "range" || kind == "event" ? "시작일" : "날짜"}</Label>
                      {isTodo && !s ? <Btn label="날짜 정하기" kind="line" onPress={() => setS(sel)} /> : <When label="날짜" mode="date" value={s} bad={bad == "start"} onChange={(v) => { setS(v); setBad(""); if (kind == "range") setF(s && f > s ? plus(f, span(s, v)) : plus(v, 1)); else if (kind == "event") setF(s && f > s ? plus(f, span(s, v)) : v); }} />}
                    </View>
                    {(kind == "range" || kind == "event") && (
                      <View style={{ flex: 1 }}>
                        <Label>종료일</Label>
                        <When label="종료일" mode="date" value={f} bad={bad == "end"} onChange={(v) => { setF(v); setBad(""); }} />
                      </View>
                    )}
                  </View>
                  {isTodo && !!s && !x?.rec && <Btn label="날짜 없이 두기" onPress={() => { setS(""); setR(newR()); }} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} textStyle={{ color: t.blue, fontSize: 14 }} />}
                  {!isTodo && <Check label="종일" value={all} set={(v) => { setAll(v); setTimeFocus(!v); }} />}
                  {!isTodo && !all && (
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <View style={{ flex: 1 }}><Label>시작 시간</Label><When label="시작 시간" mode="time" value={st} bad={bad == "time" && !clock(st)} onChange={(v) => { setBad(""); moveStart(v); }} focus={timeFocus} /></View>
                      <View style={{ flex: 1 }}><Label>종료 시간</Label><When label="종료 시간" mode="time" value={et} bad={bad == "time" && !clock(et)} onChange={(v) => { setBad(""); setEt(v); }} /></View>
                    </View>
                  )}
                  <Label>프로젝트 태그</Label>
                  <Field onFocus={reveal} value={tg} onChangeText={(v) => { setTg(v); setTagTyped(true); setFresh(false); }} placeholder="선택" accessibilityLabel="프로젝트 태그" autoCorrect={false} autoCapitalize="none" />
                  {fresh && !tagTyped && <T style={{ fontSize: 13, color: t.sub, marginTop: 6 }}>새 태그로 시작해요. 이 날짜부터 새 색으로 보이고, 예전 일정은 그대로예요.</T>}
                  {tagHits.length > 0 && (
                    <View style={{ borderWidth: 1, borderTopWidth: 0, borderColor: t.line }}>
                      {tagHits.map((g, i) => (
                        <Pressable key={g} onPress={() => { setTg(g); setTagTyped(false); setFresh(false); }} accessibilityRole="button"
                          style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 12, borderTopWidth: i ? 1 : 0, borderColor: t.hair }}>
                          <View style={{ width: 12, height: 12, backgroundColor: back(g, tagDay) }} />
                          <T style={{ fontSize: 15, flex: 1 }} numberOfLines={1}>{g}</T>
                        </Pressable>
                      ))}
                      {!!same && (
                        <Pressable onPress={() => { setTg(same); setTagTyped(false); setFresh(true); }} accessibilityRole="button"
                          style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 12, borderTopWidth: 1, borderColor: t.hair }}>
                          <View style={{ width: 12, height: 12, backgroundColor: newBack }} />
                          <T style={{ fontSize: 15, flex: 1, color: t.blue }} numberOfLines={1}>+ {same} 새 태그로</T>
                        </Pressable>
                      )}
                    </View>
                  )}
                  {!isTodo && has("loc") && (
                    <>
                      <Label>장소</Label>
                      <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                        <Field onFocus={reveal} style={{ flex: 1 }} value={loc} onChangeText={setLoc} placeholder="선택" accessibilityLabel="장소" />
                        {!!loc.trim() && <Btn label="지도" kind="line" onPress={() => openMap(loc.trim())} style={{ minHeight: 46 }} textStyle={{ fontSize: 14 }} />}
                      </View>
                    </>
                  )}
                  {has("note") && <Label>메모</Label>}
                  {has("note") && <Field onFocus={reveal} value={note} onChangeText={setNote} placeholder="선택" multiline accessibilityLabel="메모" style={{ height: undefined, minHeight: 80, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" }} />}
                  {showRep && has("rep") && (
                    <>
                      <Label>반복</Label>
                      <Seg items={[...(R.f == "KEEP" || R0 == "KEEP" ? [["KEEP", "그대로"]] : []), ["", "안 함"], ["DAILY", "매일"], ["WEEKLY", "매주"], ["MONTHLY", "매월"], ["YEARLY", "매년"]] as [Rule["f"], string][]}
                        on={(v) => R.f == v} pick={(v) => rset({ f: v })} />
                      {R.f && R.f != "KEEP" ? (
                        <View style={{ gap: 8, marginTop: 8 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <Field onFocus={reveal} bad={bad == "n"} style={{ width: 74, textAlign: "center" }} keyboardType="number-pad" value={String(R.n)} onChangeText={(v) => rset({ n: Math.min(99, Math.max(1, parseInt(v) || 1)) })} accessibilityLabel="반복 간격" />
                            <T>{UNIT[R.f]}마다</T>
                          </View>
                          {R.f == "WEEKLY" && (
                            <>
                              <Seg items={[...DAY].map((l, i) => [i, l] as [number, string])} on={(i) => days(rs, R).includes(i)}
                                pick={(i) => { let d = [...days(rs, R)]; d = d.includes(i) ? d.filter((v) => v != i) : [...d, i].sort(); if (d.length) rset({ d, auto: false }); }} />
                              <Seg items={[[5, "평일만"], [2, "주말만"]]} on={(v) => days(rs, R).join() == (v == 5 ? "1,2,3,4,5" : "0,6")} pick={(v) => rset({ d: v == 5 ? [1, 2, 3, 4, 5] : [0, 6], auto: false })} />
                            </>
                          )}
                          {R.f == "MONTHLY" && (
                            <Seg items={[["day", +rs.slice(8) + "일"], ...(nth(rs) < 5 ? [["nth", `${ORDK[nth(rs)]} ${DAY[dow(rs)]}요일`]] : []), ...(isLast(rs) ? [["last", `마지막 ${DAY[dow(rs)]}요일`]] : [])] as [Rule["m"], string][]}
                              on={(v) => R.m == v} pick={(m) => rset({ m })} />
                          )}
                          <Seg items={[["never", "계속"], ["until", "날짜까지"], ["count", "횟수만큼"]]} on={(v) => R.e == v}
                            pick={(e) => rset({ e: e as Rule["e"], ...(e == "until" && !R.until ? { until: plus(rs, R.f == "DAILY" ? 30 : R.f == "WEEKLY" ? 90 : 365) } : {}) })} />
                          {R.e == "until" && <When label="반복 종료일" mode="date" value={R.until} bad={bad == "until"} onChange={(until) => rset({ until })} />}
                          {R.e == "count" && (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                              <Field onFocus={reveal} style={{ width: 74, textAlign: "center" }} keyboardType="number-pad" value={String(R.count)} onChangeText={(v) => rset({ count: Math.min(500, Math.max(1, parseInt(v) || 1)) })} accessibilityLabel="반복 횟수" />
                              <T>번</T>
                            </View>
                          )}
                        </View>
                      ) : null}
                      {!!rsum() && <T style={{ fontSize: 14, color: t.sub, marginTop: 10, lineHeight: 20 }}>{rsum()}</T>}
                    </>
                  )}
                  {has("alarm") && <Check label="알림" value={alarm != null} set={(v) => { autoAl.current = false; setAlarm(v ? defAl(isTodo || all) ?? (isTodo || all ? 0 : 10) : null); if (v) askAlarms(); }} />}
                  {has("alarm") && alarm != null && (
                    <>
                      <Seg items={(isTodo || all ? ALL_DAY : TIMED) as [number, string][]} on={(v) => alarm == v} pick={(v) => { autoAl.current = false; setAlarm(v); }} />
                      {!(isTodo || all ? ALL_DAY : TIMED).some(([v]) => v == alarm) && <T style={{ fontSize: 13, color: t.sub, marginTop: 6 }}>{alarmText(alarm, isTodo || all)}</T>}
                      {Platform.OS == "web" && <T style={{ fontSize: 13, color: t.sub, marginTop: 6 }}>알림은 휴대폰 앱에서 울려요.</T>}
                    </>
                  )}
                  {has("priv") && <Check label="비공개" value={priv} set={setPriv} />}
                </>
              )}
              {kind == "range" && !(x?.src == "google" && x.kind == "range") && <T style={{ fontSize: 14, color: t.sub, marginTop: 10 }}>기간 일정은 앱에만 저장됩니다.</T>}
              {x && x.src == "google" && (isTodo || isAnn) && <T style={{ fontSize: 14, color: t.sub, marginTop: 10 }}>{KIND[kind]}로 바꾸면 앱에 저장되고 {x.cal.startsWith("ios:") ? "애플" : "구글"} 캘린더에서는 지워져요.</T>}
              {extra.length > 0 && (
                <Pressable onPress={() => setAdding(true)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 50, marginTop: 18, borderTopWidth: 1, borderColor: t.hair }}>
                  <T style={{ fontSize: 20, color: t.sub, lineHeight: 22 }}>⊕</T>
                  <T style={{ fontSize: 16, color: t.sub }}>항목 추가</T>
                </Pressable>
              )}
            </>
          )}
          {x?.link?.startsWith("https://") && <Btn label="구글 캘린더에서 열기" onPress={() => Linking.openURL(x.link!)} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} textStyle={{ color: t.blue }} />}
          <View style={{ height: 24 }} />
        </ScrollView>
        <View onLayout={(e) => { footH.current = e.nativeEvent.layout.height; }} style={{ borderTopWidth: 1, borderColor: t.hair, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12 + ins.bottom, backgroundColor: t.bg }}>
          {!!err && <T accessibilityRole="alert" style={{ fontSize: 14, color: t.red, marginBottom: 8 }}>{err}</T>}
          <View style={{ flexDirection: "row", gap: 8 }}>
            {x && !ro && <Btn kind="danger" label={arm ? "삭제할까요?" : "삭제"} onPress={del} disabled={busy} style={{ paddingLeft: 0 }} />}
            <View style={{ flex: 1 }} />
            <Btn label="닫기" onPress={onClose} />
            {!ro && <Btn kind="solid" label={busy ? "처리 중…" : "저장"} onPress={submit} disabled={busy} style={{ minWidth: 76 }} />}
          </View>
        </View>
        {adding && (
          <Pressable onPress={() => setAdding(false)} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,.35)", justifyContent: "flex-end" }}>
            <Pressable style={{ backgroundColor: t.bg, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 + ins.bottom }}>
              <T style={{ fontSize: 14, color: t.sub, marginBottom: 6 }}>항목 추가</T>
              {extra.map(([k, l, sub]) => (
                <Pressable key={k} onPress={() => addPart(k)} style={{ flexDirection: "row", alignItems: "center", minHeight: 52, borderTopWidth: 1, borderColor: t.hair }}>
                  <T style={{ fontSize: 17, flex: 1 }}>{l}</T>
                  {!!sub && <T style={{ fontSize: 14, color: t.sub }}>{sub}</T>}
                </Pressable>
              ))}
              <Btn label="취소" onPress={() => setAdding(false)} style={{ borderTopWidth: 1, borderColor: t.hair }} textStyle={{ color: t.sub }} />
            </Pressable>
          </Pressable>
        )}
      </KeyboardAvoidingView>
      <Modal visible={!!ask} transparent animationType="fade" onRequestClose={() => setAsk(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.5)", alignItems: "center", justifyContent: "center" }} onPress={() => setAsk(null)}>
          <Pressable style={{ width: 320, backgroundColor: t.bg, padding: 20, paddingBottom: 8 }}>
            <T style={{ fontSize: 24, letterSpacing: -1, marginBottom: 8 }}>{ask?.title}</T>
            {ask && (Object.keys(ask.opts) as Scope[]).map((w) => {
              const n = x?.todo ? "할일" : "일정";
              const l = { one: `이 ${n}에만`, from: `이 ${n}부터 전부`, all: `${n} 전부` }[w];
              return (
                <Pressable key={w} onPress={() => { const a = ask; setAsk(null); a.run(w); }} style={{ minHeight: 54, paddingVertical: 8, borderTopWidth: 1, borderColor: t.hair, justifyContent: "center" }}>
                  <T style={{ fontSize: 17 }}>{l}</T>
                  {!!ask.opts[w] && <T style={{ fontSize: 13, color: t.sub }}>{ask.opts[w]}</T>}
                </Pressable>
              );
            })}
            <Btn label="취소" onPress={() => setAsk(null)} style={{ borderTopWidth: 1, borderColor: t.hair }} textStyle={{ color: t.sub }} />
          </Pressable>
        </Pressable>
      </Modal>
    </Modal>
  );
}

/** the phone's map app (or Google Maps on the web) at a place */
function openMap(q: string) {
  const e = encodeURIComponent(q);
  Linking.openURL(Platform.OS == "ios" ? `maps://?q=${e}` : Platform.OS == "android" ? `geo:0,0?q=${e}` : `https://www.google.com/maps/search/?api=1&query=${e}`).catch(() => {});
}

/** a time as typed ("14:00", "1400", "14", "9:30") in its whole form ("14:00"); null while it is not one yet */
const clock = (x: string) => {
  const m = x.trim().match(/^(\d{1,2})(?::?(\d{2}))?$/);
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return null;
  return m[1].padStart(2, "0") + ":" + (m[2] || "00");
};
const mins = (x: string) => +x.slice(0, 2) * 60 + +x.slice(3, 5);
/** the colour tabs (the colours: PALS in theme.ts); or any colour as a code */
const TONES: [string, string][] = [["base", "기본"], ["pastel", "파스텔"], ["vivid", "선명"], ["muted", "차분"], ["grey", "무채색"], ["code", "직접"]];
/** the tab a colour is found in ("code" for one typed) */
const toneOf = (h: string) => (!h ? "base" : Object.keys(PALS).find((k) => PALS[k].includes(h)) || "code");
function Pill({ label, on, onPress, fill }: { label: string; on: boolean; onPress: () => void; fill?: string }) {
  const t = useTheme();
  // the label in white on a dark colour, in near black on a light one (a colour picked keeps it readable in either theme)
  const ink = fill && /^#[0-9a-f]{6}$/i.test(fill) ? (isDarkHex(fill) ? "#ffffff" : "#1d1d1b") : undefined;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: on }}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? t.ink : t.line, backgroundColor: fill || "transparent" }}>
      <T style={{ fontSize: 14, fontFamily: FONT.semi, ...(ink ? { color: ink } : null) }} numberOfLines={1}>{label}</T>
      <T style={{ fontSize: 10, color: ink || t.sub }}>{on ? "▲" : "▼"}</T>
    </Pressable>
  );
}
const sw = { width: 44, height: 44, alignItems: "center" as const, justifyContent: "center" as const };

function Chip({ on, label, onPress, w }: { on: boolean; label: string; onPress: () => void; w: `${number}%` }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={{ width: w, minHeight: 38, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.ink : t.soft }}>
      <T style={{ fontSize: 14, color: on ? t.bg : t.ink }}>{label}</T>
    </Pressable>
  );
}
function Check({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, marginTop: 6 }}>
      <T>{label}</T>
      <Switch value={value} onValueChange={set} trackColor={{ true: t.ink, false: t.hair }} thumbColor={Platform.OS == "android" ? t.bg : undefined} accessibilityLabel={label} />
    </View>
  );
}
