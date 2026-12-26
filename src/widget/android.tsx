// The Android home-screen widgets: the same three as the iPhone's (targets/widget/Widgets.swift),
// drawn by the app's own JavaScript through react-native-android-widget.
// They read the feed the app leaves in its storage (shelf.android.ts) and, with the widget code,
// the copy on the server, for changes made on other devices.
import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FlexWidget, TextWidget, requestWidgetUpdate } from "react-native-android-widget";
import type { WidgetInfo, WidgetTaskHandlerProps } from "react-native-android-widget";

const WKEY = "widget:"; // as in shelf.android.ts
const SHARES = "https://firestore.googleapis.com/v1/projects/nongdam-calender/databases/(default)/documents/shares/";
// as named in app.json (the widget classes the plugin makes)
export const NAMES = ["TodayWidget", "ListWidget", "MonthWidget"] as const;
type Name = (typeof NAMES)[number];

type Item = { k?: string; n?: string; t?: string; s?: string; f?: string; st?: string; et?: string; d?: 1; h?: 1; b?: 1; c?: string; note?: string; i?: string };
type Feed = { at?: number; items: Item[]; slots?: Record<string, number> };
type State = { feed: Feed | null; ticks: Record<string, string>; view: number };

// ---- the item, as the Swift widget reads it ----
const kind = (x: Item) => x.k || "event";
const nm = (x: Item) => x.n || "";
const tag = (x: Item) => x.t || "";
const start = (x: Item) => x.s || "";
const end = (x: Item) => x.f || start(x);
const timed = (x: Item) => !!x.st;
const done = (x: Item) => x.d == 1;
const bday = (x: Item) => x.b == 1 || (x.h == 1 && nm(x).includes("생일"));
const on = (x: Item, day: string) => start(x) <= day && day <= end(x);

// ---- dates ----
const WD = [..."일월화수목금토"];
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const p2 = (n: number) => String(n).padStart(2, "0");
const key = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const md = (k: string) => (k.length == 10 ? `${+k.slice(5, 7)}/${+k.slice(8)}` : k);
const wdOf = (k: string) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8)).getDay();
const hm = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;

// ---- the app's colours, light and dark ----
type Hex = `#${string}`;
type Theme = { BG: Hex; INK: Hex; GRAY: Hex; MUTED: Hex; RED: Hex; ACC: Hex; NOBG: Hex; PAL: Hex[]; BAND: Hex[]; dark: boolean };
const SUN: Hex = "#EFDC6C";
const rgb = (h: string) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const isDark = (h: string) => { const c = rgb(h); return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 135; };
const mix = (a: string, b: string, t: number): Hex => { const x = rgb(a), y = rgb(b); return ("#" + x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, "0")).join("")) as Hex; };
const LIGHT: Theme = {
  dark: false, BG: "#FBFAF5", INK: "#1D1D1B", GRAY: "#1D1D1BB3", MUTED: "#1D1D1B9E", RED: "#A8321F", ACC: "#5145A3", NOBG: "#dad5c3",
  PAL: ["#5145A3", "#AC3A22", "#56640F", "#963A5C", "#2F529F", "#75600C"],
  BAND: ["#B9B1E4", "#F59A87", "#CAD573", "#E2B0C2", "#A5BCEC", "#EEDF82"],
};
const DARK: Theme = {
  dark: true, BG: "#17171A", INK: "#F2F0E8", GRAY: "#F2F0E8B3", MUTED: "#F2F0E89E", RED: "#FF9C86", ACC: "#B9B0F0", NOBG: "#3a3b42",
  PAL: ["#B9B0F0", "#FF9C86", "#C6D26A", "#EAA9C0", "#9DB5F2", "#E8D66E"],
  BAND: ["#4C4585", "#8C3D2C", "#57621F", "#7B3F56", "#34508F", "#6B5C18"],
};
const slot = (t: string, slots: Record<string, number>) => (slots[t] ?? [...t].reduce((a, c) => a + c.codePointAt(0)!, 0)) % 6;
/** an own colour (from Google) first, then the project's, then the plain band */
function look(x: Item, slots: Record<string, number>, T: Theme): { bg: Hex | null; fg: Hex } {
  if (x.h == 1) return { bg: null, fg: bday(x) ? T.PAL[3] : T.RED };
  if (kind(x) == "todo") return { bg: null, fg: T.INK };
  if (x.c && x.c.length == 7) return { bg: x.c as Hex, fg: isDark(x.c) ? "#FFFFFF" : "#1d1d1b" };
  return { bg: tag(x) ? T.BAND[slot(tag(x), slots)] : T.NOBG, fg: T.INK };
}
function lineInk(x: Item, slots: Record<string, number>, T: Theme): Hex {
  if (x.c && x.c.length == 7) return T.dark ? mix(x.c, "#f0ecdf", 0.62) : mix(x.c, "#1d1d1b", 0.62);
  return tag(x) ? T.PAL[slot(tag(x), slots)] : T.INK;
}
const ord = (x: Item) => (kind(x) == "ann" ? -1 : kind(x) == "todo" ? 1 : kind(x) == "range" ? 2 : 0);
// as the app's lists: by kind, whole-day events before those with a time, then by time
const late = (a: Item, b: Item) => (kind(a) == "event" && kind(b) == "event" ? +timed(a) - +timed(b) : 0);
const order = (a: Item, b: Item) => ord(a) - ord(b) || late(a, b) || (a.st || "").localeCompare(b.st || "");
const days = (x: Item) => Math.round((+new Date(end(x)) - +new Date(start(x))) / 864e5);
// as the app's month (MonthGrid): holidays, then kind, then the earlier start, the longer one, the time
const gridOrder = (a: Item, b: Item) => (b.h ? 1 : 0) - (a.h ? 1 : 0) || ord(a) - ord(b) || start(a).localeCompare(start(b)) || late(a, b) || days(b) - days(a) || (a.st || "").localeCompare(b.st || "");

// ---- what is kept: the feed, the ticks made here, the month shown ----
const get = (k: string) => AsyncStorage.getItem(WKEY + k);
const set = (k: string, v: string) => AsyncStorage.setItem(WKEY + k, v);
const json = <T,>(raw: string | null, or: T): T => { try { return raw ? JSON.parse(raw) : or; } catch { return or; } };
async function load(): Promise<State> {
  const [f, t, v] = await Promise.all([get("feed"), get("ticks"), get("view")]);
  return { feed: json<Feed | null>(f, null), ticks: json(t, {}), view: +(v || 0) || 0 };
}
/** the server's copy, when it is newer than the one here */
async function pull() {
  const code = await get("code");
  if (!code) return;
  try {
    const r = await fetch(SHARES + code + "?quotaUser=w" + Math.floor(Date.now() / 3e5));
    if (!r.ok) return;
    const raw = (await r.json())?.fields?.json?.stringValue;
    const got = json<Feed | null>(raw, null), have = json<Feed | null>(await get("feed"), null);
    if (got && (got.at ?? 0) > (have?.at ?? 0)) await set("feed", raw);
  } catch {
    // next time
  }
}
const ticked = (x: Item, st: State) => (x.i && st.ticks[x.i] != null ? st.ticks[x.i] == "1" : done(x));
/** tick or untick a to-do: shown at once, kept for the app ("pending") and written beside the feed (checks/<code>) */
async function tick(id: string, was: boolean) {
  const ticks = json<Record<string, string>>(await get("ticks"), {});
  const v = (ticks[id] ?? (was ? "1" : "0")) == "1" ? "0" : "1";
  ticks[id] = v;
  await set("ticks", JSON.stringify(ticks));
  const pending = json<Record<string, string>>(await get("pending"), {});
  pending[id] = v;
  await set("pending", JSON.stringify(pending));
  const code = await get("code");
  if (code)
    await fetch(SHARES.replace("/shares/", "/checks/") + code + "?updateMask.fieldPaths=" + id, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: { [id]: { stringValue: v } } }),
    }).catch(() => {});
}

// ---- pieces ----
const E = 11; // every item's text
const Txt = (p: { text: string; size?: number; color: Hex; bold?: boolean | "semi" | "medium"; mono?: boolean; w?: number | "match_parent"; align?: "left" | "center" | "right"; bg?: Hex | null; px?: number; h?: number }) => (
  <TextWidget
    text={p.text}
    maxLines={1}
    style={{
      fontSize: p.size ?? E, color: p.color,
      fontWeight: p.bold === true ? "700" : p.bold == "semi" ? "600" : p.bold == "medium" ? "500" : "400",
      ...(p.mono ? { fontFamily: "monospace" } : {}),
      ...(p.w != null ? { width: p.w } : {}), ...(p.h != null ? { height: p.h } : {}),
      ...(p.align ? { textAlign: p.align } : {}),
      ...(p.bg ? { backgroundColor: p.bg } : {}), ...(p.px ? { paddingHorizontal: p.px } : {}),
    }}
  />
);
const Rule = ({ color, h = 1.5, w }: { color: Hex; h?: number; w?: number }) => <FlexWidget style={{ height: h, ...(w ? { width: w } : { flex: 1 }), backgroundColor: color }} />;
const Btn = ({ glyph, action, data, T, hidden, label }: { glyph: string; action: string; data?: Record<string, unknown>; T: Theme; hidden?: boolean; label: string }) => (
  <FlexWidget clickAction={hidden ? undefined : action} clickActionData={data} accessibilityLabel={label}
    style={{ width: 32, height: 32, justifyContent: "center", alignItems: "center" }}>
    <TextWidget text={hidden ? " " : glyph} style={{ fontSize: 17, color: T.GRAY }} />
  </FlexWidget>
);
const name = (x: Item) => (tag(x) ? tag(x) + " " : "") + nm(x);
const head = (now: Date) => ({ day: now.getDate(), month: now.getMonth() + 1, wd: WD[now.getDay()] });

// ---- today, small ----
function TodayView({ st, now, T }: { st: State; now: Date; T: Theme }) {
  const today = key(now), slots = st.feed?.slots ?? {}, items = st.feed?.items ?? [], h = head(now);
  const late = items.filter((x) => kind(x) == "todo" && !done(x) && !ticked(x, st) && nm(x) && start(x) && end(x) < today).sort((a, b) => start(a).localeCompare(start(b)));
  const isDone = (x: Item) => kind(x) == "todo" && ticked(x, st);
  const all = late.concat(items.filter((x) => nm(x) && on(x, today)).sort((a, b) => (isDone(a) != isDone(b) ? (isDone(a) ? 1 : -1) : order(a, b))));
  const shown = all.slice(0, 4), more = all.length - shown.length;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ width: "match_parent", height: "match_parent", backgroundColor: T.BG, borderRadius: 22, padding: 12, flexDirection: "column" }}>
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", height: 36, width: "match_parent" }}>
        <Txt text={String(h.day)} size={30} color={T.INK} />
        <FlexWidget style={{ flexDirection: "column", marginLeft: 6 }}>
          <Txt text={h.month + "월"} size={11} color={T.GRAY} />
          <Txt text={h.wd + "요일"} size={13} color={T.INK} bold="semi" />
        </FlexWidget>
      </FlexWidget>
      <FlexWidget style={{ height: 1.5, width: "match_parent", backgroundColor: T.INK, marginBottom: 3 }} />
      {!shown.length && <FlexWidget style={{ marginTop: 4 }}><Txt text={st.feed ? "오늘 일정 없음" : "앱을 열어 주세요"} size={13} color={T.GRAY} bold="semi" /></FlexWidget>}
      {shown.map((x, i) => {
        const o = look(x, slots, T), d = isDone(x), todo = kind(x) == "todo", plain = todo || timed(x) || !o.bg;
        return (
          <FlexWidget key={i} style={{ flexDirection: "row", alignItems: "center", height: 22, width: "match_parent" }}>
            {todo && x.i ? (
              <FlexWidget clickAction="tick" clickActionData={{ id: x.i, done: done(x) }} accessibilityLabel={d ? "체크 해제" : "체크"} style={{ width: 20, height: 22, justifyContent: "center" }}>
                <TextWidget text={d ? "☑" : "☐"} style={{ fontSize: 14, color: d ? T.ACC : T.GRAY }} />
              </FlexWidget>
            ) : timed(x) ? <FlexWidget style={{ marginRight: 4 }}><Txt text={x.st || ""} size={10} color={T.GRAY} bold="medium" mono /></FlexWidget> : null}
            {todo && end(x) < today && !d && <FlexWidget style={{ marginRight: 4 }}><Txt text={md(start(x))} size={10} color={T.RED} bold="medium" mono /></FlexWidget>}
            <Txt text={name(x)} color={d ? T.GRAY : plain ? T.INK : o.fg} bold="semi" bg={plain ? null : o.bg} px={plain ? 0 : 4} />
          </FlexWidget>
        );
      })}
      {more > 0 && <Txt text={"+" + more} size={10} color={T.GRAY} bold="semi" />}
    </FlexWidget>
  );
}

// ---- what is coming up ----
type Row = { item: Item; day: string };
function ahead(st: State, now: Date): Row[] {
  const today = key(now), t = hm(now);
  return (st.feed?.items ?? [])
    .filter((x) => (!done(x) || kind(x) == "todo") && nm(x) && end(x) >= today)
    .map((x) => ({ item: x, day: start(x) > today ? start(x) : today }))
    .filter((r) => !(r.day == today && kind(r.item) == "event" && timed(r.item) && (r.item.et || "99") <= t && end(r.item) == start(r.item)))
    .sort((a, b) => a.day.localeCompare(b.day) || order(a.item, b.item));
}
function detail(x: Item) {
  switch (kind(x)) {
    case "range": return md(end(x)) + "까지";
    case "todo": return "할일";
    case "ann": return x.note || "기념일";
    default: return x.h == 1 ? (nm(x).includes("생일") ? "생일" : "휴일") : timed(x) ? `${x.st}–${x.et || ""}` : "종일";
  }
}
function ListView({ st, now, T, info }: { st: State; now: Date; T: Theme; info: WidgetInfo }) {
  const today = key(now), h = head(now), slots = st.feed?.slots ?? {}, large = info.height >= 220;
  const top = large ? 60 : 40, big = large ? 48 : 34, dw = large ? 56 : 40;
  const room = info.height - 32 - top - 8, rowH = large ? 36 : 34;
  const all = ahead(st, now);
  const gap = !!st.feed && all[0]?.day != today;
  const rows = all.slice(0, Math.max(gap ? 0 : 1, Math.floor((room + 2) / (rowH + 2)) - (gap ? 1 : 0)));
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ width: "match_parent", height: "match_parent", backgroundColor: T.BG, borderRadius: 22, padding: 16, flexDirection: "column" }}>
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", height: top, width: "match_parent" }}>
        <Txt text={String(h.day)} size={big} color={T.INK} />
        <FlexWidget style={{ flex: 1, height: 2, backgroundColor: T.INK, marginHorizontal: 10 }} />
        <FlexWidget style={{ flexDirection: "column", alignItems: "flex-end" }}>
          <Txt text={h.month + "월"} size={13} color={T.GRAY} />
          <Txt text={h.wd + "요일"} size={15} color={T.INK} bold="semi" />
        </FlexWidget>
        <Btn glyph="⟳" action="refresh" T={T} label="새로고침" />
      </FlexWidget>
      {gap && (
        <FlexWidget style={{ flexDirection: "row", alignItems: "center", height: rowH, width: "match_parent", marginTop: 2 }}>
          <Txt text={large ? "오늘 " + h.wd : "오늘"} color={T.ACC} bold="semi" w={dw} />
          <Txt text="더 이상 일정 없음" color={T.GRAY} bold="semi" px={6} />
        </FlexWidget>
      )}
      {!all.length && !gap && (
        <FlexWidget style={{ flexDirection: "column", marginTop: 8 }}>
          <Txt text="앱을 열어 주세요" size={17} color={T.INK} bold="semi" />
          <Txt text="앱을 열면 일정이 표시됩니다" size={13} color={T.GRAY} />
        </FlexWidget>
      )}
      {rows.map((r, i) => {
        const x = r.item, o = look(x, slots, T), d = kind(x) == "todo" && ticked(x, st), first = i == 0 || rows[i - 1].day != r.day, next = i == 0 && !gap;
        const day = r.day == today ? "오늘" : md(r.day);
        return (
          <FlexWidget key={i} style={{ flexDirection: "row", alignItems: "center", height: rowH, width: "match_parent", marginTop: 2 }}>
            <Txt text={first ? (large ? day + " " + WD[wdOf(r.day)] : day) : ""} color={next ? T.ACC : T.INK} bold="semi" w={dw} />
            {kind(x) == "todo" && x.i && (
              <FlexWidget clickAction="tick" clickActionData={{ id: x.i, done: done(x) }} accessibilityLabel={d ? "체크 해제" : "체크"} style={{ width: 34, height: rowH, justifyContent: "center", alignItems: "center" }}>
                <TextWidget text={d ? "☑" : "☐"} style={{ fontSize: 18, color: d ? T.ACC : T.GRAY }} />
              </FlexWidget>
            )}
            <FlexWidget style={{ flex: 1, flexDirection: "row", alignItems: "center", height: rowH - 2, paddingHorizontal: 6, ...(o.bg ? { backgroundColor: o.bg } : {}) }}>
              {!!tag(x) && <FlexWidget style={{ marginRight: 6 }}><Txt text={tag(x)} color={o.bg ? o.fg : lineInk(x, slots, T)} bold /></FlexWidget>}
              <FlexWidget style={{ flex: 1 }}><Txt text={nm(x)} color={d ? T.GRAY : o.fg} bold="semi" /></FlexWidget>
              <Txt text={d ? "끝냄" : detail(x)} color={d ? T.GRAY : o.fg} />
            </FlexWidget>
          </FlexWidget>
        );
      })}
    </FlexWidget>
  );
}

// ---- the month ----
type Day = { key: string; n: number; inMonth: boolean; wd: number };
function monthOf(y: number, m: number): Day[][] {
  const first = new Date(y, m, 1), lead = first.getDay(), count = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: Math.ceil((lead + count) / 7) }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => {
      const x = new Date(y, m, 1 - lead + w * 7 + i);
      return { key: key(x), n: x.getDate(), inMonth: x.getMonth() == m, wd: i };
    }));
}
type Placed = { x: Item; i: number; j: number };
/** a week as the app lays it out: each item on the first row free across all its days (a to-do under
 *  what its day has, a range under everything on its days); rows past max are counted, per day, as more */
function layout(week: Day[], all: Item[], max: number) {
  const a = week[0].key, z = week[6].key, occ: boolean[][] = [], more = Array(7).fill(0), rows: Placed[][] = [];
  for (const x of all.filter((x) => start(x) && start(x) <= z && end(x) >= a).sort(gridOrder)) {
    const i = Math.max(0, week.findIndex((d) => d.key >= start(x))), j = week.map((d) => d.key <= end(x)).lastIndexOf(true);
    const below = (p: number, q: number) => occ.reduce((m, o, r) => (o.slice(p, q + 1).some(Boolean) ? r + 1 : m), 0);
    let r = kind(x) == "range" ? below(i, j) : kind(x) == "todo" ? below(i, i) : 0;
    while ((occ[r] ||= Array(7).fill(false)).slice(i, j + 1).some(Boolean)) r++;
    for (let k = i; k <= j; k++) occ[r][k] = true;
    if (r >= max) { for (let k = i; k <= j; k++) more[k]++; continue; }
    (rows[r] ||= []).push({ x, i, j });
  }
  return { rows: Array.from(rows, (r) => r || []), more };
}
function MonthView({ st, now, T, info }: { st: State; now: Date; T: Theme; info: WidgetInfo }) {
  const shown = new Date(now.getFullYear(), now.getMonth() + st.view, 1), today = key(now), slots = st.feed?.slots ?? {};
  const weeks = monthOf(shown.getFullYear(), shown.getMonth());
  const all = (st.feed?.items ?? []).filter((x) => (!done(x) || kind(x) == "todo") && nm(x));
  const headH = 36, wdH = 16, DH = 15, RH = 14, MH = 12;
  const W = info.width - 24, cw = Math.floor(W / 7);
  const wh = Math.floor((info.height - 18 - headH - wdH) / weeks.length) - 1;
  const fit = Math.max(0, Math.floor((wh - DH - 2) / (RH + 1))), fitMore = Math.max(0, Math.floor((wh - DH - 2 - MH) / (RH + 1)));
  return (
    // a tap opens the app at the month shown here
    <FlexWidget clickAction="OPEN_URI" clickActionData={{ uri: `nongdam://month/${shown.getFullYear()}-${p2(shown.getMonth() + 1)}` }} style={{ width: "match_parent", height: "match_parent", backgroundColor: T.BG, borderRadius: 22, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, flexDirection: "column" }}>
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", height: headH, width: "match_parent" }}>
        <FlexWidget clickAction="step" clickActionData={{ by: 0 }} accessibilityLabel="이번 달">
          <Txt text={MON[shown.getMonth()]} size={24} color={T.INK} />
        </FlexWidget>
        <FlexWidget style={{ flex: 1, height: 1.5, backgroundColor: T.INK, marginHorizontal: 8 }} />
        <Txt text={"’" + String(shown.getFullYear()).slice(2)} size={24} color={T.INK} />
        <Btn glyph="‹" action="step" data={{ by: -1 }} T={T} hidden={st.view <= -1} label="이전 달" />
        <Btn glyph="›" action="step" data={{ by: 1 }} T={T} hidden={st.view >= 2} label="다음 달" />
        <Btn glyph="⟳" action="refresh" T={T} label="새로고침" />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "row", height: wdH, width: "match_parent" }}>
        {WD.map((w, i) => <Txt key={i} text={w} color={i == 0 ? T.RED : T.GRAY} w={cw} />)}
      </FlexWidget>
      {weeks.map((week, wi) => {
        let L = layout(week, all, fit);
        if (L.more.some(Boolean)) L = layout(week, all, fitMore);
        return (
          <FlexWidget key={wi} style={{ flexDirection: "column", width: "match_parent", height: wh + 1, overflow: "hidden" }}>
            <FlexWidget style={{ height: 0.5, width: cw * 7, backgroundColor: T.MUTED }} />
            <FlexWidget style={{ flexDirection: "row", height: DH + 1 }}>
              {week.map((day, di) => {
                const red = day.wd == 0 || all.some((x) => on(x, day.key) && x.h == 1 && !bday(x)), num = p2(day.n);
                return (
                  <FlexWidget key={di} style={{ width: cw, height: DH + 1 }}>
                    {day.key == today ? (
                      <FlexWidget style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: SUN, justifyContent: "center", alignItems: "center", marginLeft: 1 }}>
                        <Txt text={num} size={10} color="#1D1D1B" bold mono />
                      </FlexWidget>
                    ) : (
                      <FlexWidget style={{ height: DH, paddingLeft: 2 }}><Txt text={num} size={10} color={!day.inMonth ? T.MUTED : red ? T.RED : T.INK} mono /></FlexWidget>
                    )}
                  </FlexWidget>
                );
              })}
            </FlexWidget>
            {L.rows.map((row, ri) => rowOf(row, week, st, slots, T, cw, RH, ri))}
            {L.more.some(Boolean) && (
              <FlexWidget style={{ flexDirection: "row", height: MH }}>
                {L.more.map((n, i) => <Txt key={i} text={n ? "…" : " "} color={T.GRAY} w={cw - 2} align="right" h={MH} />)}
              </FlexWidget>
            )}
          </FlexWidget>
        );
      })}
    </FlexWidget>
  );
}
/** one row of a week: each item across the days it covers, with empty room between */
function rowOf(row: Placed[], week: Day[], st: State, slots: Record<string, number>, T: Theme, cw: number, RH: number, ri: number) {
  let at = 0;
  const parts = [...row].sort((p, q) => p.i - q.i).flatMap((p, k) => {
    const gap = p.i - at;
    at = p.j + 1;
    return [...(gap ? [<FlexWidget key={"g" + k} style={{ width: gap * cw, height: RH }} />] : []), piece(p, week, st, slots, T, (p.j - p.i + 1) * cw, RH, k)];
  });
  return <FlexWidget key={ri} style={{ flexDirection: "row", height: RH, marginTop: 1 }}>{parts}</FlexWidget>;
}
/** an item across its days: an event's band, a to-do with its box, or a range's line (its name, an arrow where it ends) */
function piece({ x }: Placed, week: Day[], st: State, slots: Record<string, number>, T: Theme, w: number, RH: number, k: number) {
  if (kind(x) == "range") {
    const c = lineInk(x, slots, T), from = start(x) < week[0].key, to = end(x) > week[6].key;
    return (
      <FlexWidget key={k} style={{ flexDirection: "row", alignItems: "center", width: w, height: RH, paddingLeft: from ? 0 : 2, paddingRight: to ? 0 : 2, overflow: "hidden" }}>
        {from && <FlexWidget style={{ width: 5, height: 1.5, backgroundColor: c, marginRight: 3 }} />}
        <Txt text={name(x)} color={c} bold="medium" />
        <FlexWidget style={{ flex: 1, height: 1.5, backgroundColor: c, marginLeft: 3 }} />
        {!to && <TextWidget text="›" style={{ fontSize: 12, color: c }} />}
      </FlexWidget>
    );
  }
  const o = look(x, slots, T), mark = kind(x) == "todo" ? (ticked(x, st) ? "☑ " : "☐ ") : kind(x) == "event" && timed(x) ? "· " : "";
  return (
    <FlexWidget key={k} style={{ width: w, height: RH, flexDirection: "row" }}>
      <FlexWidget style={{ width: w - 1.5, height: RH, paddingLeft: 2, overflow: "hidden", ...(o.bg ? { backgroundColor: o.bg } : {}) }}>
        <Txt text={mark + name(x)} color={o.fg} bold="medium" />
      </FlexWidget>
    </FlexWidget>
  );
}

// ---- drawing ----
function view(n: Name, st: State, info: WidgetInfo, T: Theme) {
  const now = new Date();
  if (n == "MonthWidget") return <MonthView st={st} now={now} T={T} info={info} />;
  if (n == "ListWidget") return <ListView st={st} now={now} T={T} info={info} />;
  return <TodayView st={st} now={now} T={T} />;
}
const draw = (n: Name, st: State, info: WidgetInfo) => ({ light: view(n, st, info, LIGHT), dark: view(n, st, info, DARK) });
/** every widget on the home screen, drawn again from what is kept (after the app leaves a new feed) */
export async function redrawAll(except?: Name) {
  const st = await load();
  await Promise.all(NAMES.filter((n) => n != except).map((n) => requestWidgetUpdate({ widgetName: n, renderWidget: (info) => draw(n, st, info) })));
}

/** what the phone asks of the widgets: to draw one (added, resized, every half hour), or a tap on a button */
export async function widgetTask({ widgetInfo, widgetAction, clickAction, clickActionData, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetAction == "WIDGET_DELETED") return;
  const n = (NAMES as readonly string[]).includes(widgetInfo.widgetName) ? (widgetInfo.widgetName as Name) : "TodayWidget";
  if (widgetAction == "WIDGET_CLICK") {
    const d = (clickActionData || {}) as any;
    if (clickAction == "tick" && d.id) {
      await tick(String(d.id), !!d.done);
      renderWidget(draw(n, await load(), widgetInfo));
      return void (await redrawAll(n).catch(() => {}));
    }
    if (clickAction == "step") {
      const v = +(d.by ?? 0) == 0 ? 0 : Math.max(-1, Math.min(2, (await load()).view + +d.by));
      await set("view", String(v));
    }
    if (clickAction == "refresh") await pull();
  } else {
    // drawn at once from what is kept, then again if the server has something newer
    renderWidget(draw(n, await load(), widgetInfo));
    await pull();
  }
  renderWidget(draw(n, await load(), widgetInfo));
}

/** for a picture of the widgets off the phone (scripts, tests) */
export const preview = (n: Name, st: State, info: WidgetInfo, dark = false) => view(n, st, info, dark ? DARK : LIGHT);
