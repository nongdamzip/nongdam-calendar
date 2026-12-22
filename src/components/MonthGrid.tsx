import React, { useMemo, useRef } from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import { D, plus, span } from "../lib/date";
import { Entry, ORD, late } from "../lib/model";
import { lunarOf } from "../lib/lunar";
import { usePref } from "../lib/store";
import { FONT, useTheme } from "../lib/theme";
import { Lock, useInk } from "./ink";
import { T } from "./ui";

// a name too long for its cell is cut at the edge, with no "…": as many letters as fit
const CUT = { numberOfLines: 1, ellipsizeMode: "clip" as const }, CUTW: any = { textOverflow: "clip" };
const MAX = 5, HEAD = 26, ZOOM = [0.9, 1, 1.15];
/** the ISO week number of a day */
export const weekNo = (k: string) => {
  const d = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8)));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((+d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
};
/** the lunar date shown under the settings: 1 only on the 1st and 15th, 2 every day (the month on each 1st) */
const lunarLabel = (k: string, mode: number) => {
  const l = mode ? lunarOf(k) : null;
  if (!l || (mode == 1 && l.d != 1 && l.d != 15)) return "";
  return (l.leap ? "윤" : "") + (l.d == 1 || mode == 1 ? `${l.m}.${l.d}` : `${l.d}`);
};

/** the month: weeks of seven days with each entry drawn across the days it covers */
export type Hit = { measure: () => void; at: (x: number, y: number) => string | null; side: (x: number, y: number) => -1 | 0 | 1 };

/** the month: weeks of seven days with each entry drawn across the days it covers.
 *  hit finds the day under a point on the screen (for dropping); drop is the day marked as the place it would go */
export function MonthGrid({ start, weeks, cur, now, sel, evs, offs, tag, onDay, hit, drop }: { start: string; weeks: number; cur: string; now: string; sel: string; evs: Entry[]; offs: Set<string>; tag: string | null; onDay: (k: string) => void; hit?: React.MutableRefObject<Hit | null>; drop?: string | null }) {
  // times only on a computer's wide window; a phone's cells are too narrow
  const width = useWindowDimensions().width;
  const wide = Platform.OS == "web" && width >= 600 && typeof matchMedia == "function" && matchMedia("(hover: hover) and (pointer: fine)").matches;
  const t = useTheme();
  const ink = useInk();
  const z = ZOOM[usePref("size")], ONE = Math.round(17 * z), RANGE = Math.round(17 * z), fs = Math.round(11 * z * 2) / 2, lh = Math.round(15 * z);
  const lunar = usePref("lunar"), wk = usePref("weekNo"), sat = usePref("sat"), line = usePref("line");
  const W = useMemo(() => {
    return Array.from({ length: weeks }, (_, w) => {
      const a = plus(start, w * 7), z = plus(a, 6);
      const occ: number[][] = [], more = Array(7).fill(0), placed: { e: Entry; r: number; i: number; j: number }[] = [];
      evs
        .filter((e) => e.s && e.s <= z && e.f >= a)
        .sort((p, q) => +q.hol - +p.hol || ORD[p.kind] - ORD[q.kind] || p.s.localeCompare(q.s) || late(p, q) || span(q.s, q.f) - span(p.s, p.f) || p.st.localeCompare(q.st))
        .forEach((e) => {
          const i = Math.max(0, span(a, e.s)), j = Math.min(6, span(a, e.f));
          // a to-do goes under what its day already has; a range under everything on all its days
          const below = (a: number, b: number) => occ.reduce((m, o, x) => (o.slice(a, b + 1).some(Boolean) ? x + 1 : m), 0);
          let r = e.kind == "range" ? below(i, j) : e.todo ? below(i, i) : 0;
          while ((occ[r] ||= Array(7).fill(0)).slice(i, j + 1).some(Boolean)) r++;
          for (let x = i; x <= j; x++) occ[r][x] = 1;
          if (r >= MAX) {
            for (let x = i; x <= j; x++) more[x]++;
            return;
          }
          placed.push({ e, r, i, j });
        });
      const rows = Math.min(MAX, occ.length);
      const h = Array.from({ length: rows }, (_, r) => (placed.some((p) => p.r == r && p.e.kind == "range") ? RANGE : ONE));
      const top = h.map((_, r) => HEAD + h.slice(0, r).reduce((s, x) => s + x, 0));
      const height = Math.max(92, HEAD + h.reduce((s, x) => s + x, 0) + (more.some(Boolean) ? ONE : 0) + 8);
      return { a, z, placed, more, top, height, bottom: HEAD + h.reduce((s, x) => s + x, 0) };
    });
  }, [start, weeks, evs, z]);

  const box = useRef<any>(null), rect = useRef({ x: 0, y: 0, w: 0 });
  if (hit)
    hit.current = {
      measure: () => box.current?.measureInWindow((x: number, y: number, w: number) => (rect.current = { x, y, w })),
      at: (x, y) => {
        const r = rect.current;
        if (!r.w || x < r.x || x >= r.x + r.w) return null;
        let top = r.y;
        for (let w = 0; w < W.length; w++) {
          if (y >= top && y < top + W[w].height) return plus(W[w].a, Math.min(6, Math.floor(((x - r.x) / r.w) * 7)));
          top += W[w].height;
        }
        return null;
      },
      // at the month's left or right edge (or past it): the month before or after
      side: (x, y) => {
        const r = rect.current, h = W.reduce((n, w) => n + w.height, 0);
        if (!r.w || y < r.y || y > r.y + h) return 0;
        return x < r.x + 26 ? -1 : x > r.x + r.w - 26 ? 1 : 0;
      },
    };

  const pct = (n: number) => `${(n / 7) * 100}%` as const;
  return (
    <View ref={box} style={{ marginRight: 12, marginLeft: wk ? 24 : 12 }}>
      {W.map(({ a, z, placed, more, top, height, bottom }) => (
        <View key={a} style={{ height, ...(line ? { borderTopWidth: 1, borderColor: line == 1 ? t.hair : t.line } : null) }}>
          {wk && <T pointerEvents="none" style={{ position: "absolute", left: -22, width: 18, top: 4, textAlign: "right", fontFamily: FONT.mono, fontSize: 9, color: t.sub }}>{weekNo(plus(a, 3))}</T>}
          {Array.from({ length: 7 }, (_, i) => {
            const k = plus(a, i), out = k.slice(0, 7) != cur.slice(0, 7), red = D(k).getDay() == 0 || offs.has(k), blue = sat && !red && D(k).getDay() == 6;
            const lun = lunarLabel(k, lunar);
            return (
              <Pressable key={k} onPress={() => onDay(k)} accessibilityRole="button" accessibilityLabel={`${+k.slice(5, 7)}월 ${+k.slice(8)}일`}
                style={{ position: "absolute", top: 0, bottom: 0, left: pct(i), width: pct(1), paddingTop: 3, paddingLeft: 4, backgroundColor: k == sel || k == drop ? t.soft : "transparent", ...(k == drop ? { borderWidth: 2, borderColor: t.ink } : null) }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={k == now ? { width: 22, height: 22, borderRadius: 11, backgroundColor: t.sunc, alignItems: "center", justifyContent: "center", marginTop: -2, marginLeft: -2 } : null}>
                  <T style={{ fontFamily: FONT.mono, fontSize: 12, lineHeight: 18, color: k == now ? "#1d1d1b" : red ? t.red : blue ? t.blue : t.ink, opacity: out ? 0.45 : 1 }}>{k.slice(8)}</T>
                </View>
                {!!lun && <T numberOfLines={1} style={{ flexShrink: 1, fontSize: 9, letterSpacing: -0.3, color: t.sub, marginLeft: k == now ? 3 : 2, opacity: out ? 0.45 : 1 }}>{lun}</T>}
                </View>
              </Pressable>
            );
          })}
          {placed.map(({ e, r, i, j }) => {
            const c = ink(e), from = e.s < a, to = e.f > z;
            const box = { position: "absolute" as const, top: top[r], left: pct(i), width: pct(j - i + 1), paddingHorizontal: 1 };
            const lab = (
              <>
                {e.kind == "event" && !e.all ? (wide && e.st ? <T style={{ fontSize: 10, letterSpacing: -0.5, color: e.hol ? c.c : c.tx, opacity: 0.75 }}>{e.st.replace(/^0/, "")} </T> : "· ") : null}
                {e.tag && (!tag || !e.name) ? <T style={{ fontFamily: FONT.bold, fontSize: fs, color: e.hol || e.todo || e.kind == "range" ? c.c : c.tx }}>{e.tag} </T> : null}
                {e.name}
              </>
            );
            if (e.kind == "range")
              return (
                <View key={e.id + e.cal} pointerEvents="none" style={[box, { flexDirection: "row", alignItems: "center", height: lh, paddingLeft: from ? 0 : 3, paddingRight: to ? 0 : 4 }]}>
                  {/* the name sits on the line where it starts; the line runs on after it */}
                  {from && <View style={{ width: 6, height: 1.5, backgroundColor: c.c }} />}
                  <T {...CUT} style={{ ...CUTW, flexShrink: 1, fontSize: fs, lineHeight: lh, letterSpacing: -0.4, color: c.c, paddingHorizontal: 3, paddingLeft: from ? 3 : 0 }}>
                    {e.priv && e.tag ? <Lock color={c.c} /> : null}{lab}
                  </T>
                  <View style={{ flex: 1, minWidth: 8, height: 8, justifyContent: "center" }}>
                    <View style={{ height: 1.5, backgroundColor: c.c }} />
                    {!to && <View style={{ position: "absolute", right: 1, top: 0.6, width: 7, height: 7, borderTopWidth: 1.5, borderRightWidth: 1.5, borderColor: c.c, transform: [{ rotate: "45deg" }] }} />}
                  </View>
                </View>
              );
            if (e.todo)
              return (
                <View key={e.id + e.cal} pointerEvents="none" style={[box, { flexDirection: "row", alignItems: "center", height: lh, marginTop: 1 }]}>
                  <View style={{ width: 9, height: 9, borderWidth: 1.5, borderColor: c.c, backgroundColor: e.done ? c.c : "transparent", marginLeft: 2, marginRight: 2 }} />
                  <T {...CUT} style={{ ...CUTW, flex: 1, fontSize: fs, lineHeight: lh - 1, letterSpacing: -0.6, color: e.done ? t.sub : t.ink, textDecorationLine: e.done ? "line-through" : "none" }}>{lab}</T>
                </View>
              );
            return (
              <View key={e.id + e.cal} pointerEvents="none" style={box}>
                <T {...CUT} style={{ ...CUTW, fontSize: fs, lineHeight: lh, letterSpacing: -0.6, paddingLeft: e.hol ? 0 : 2, color: e.hol ? c.c : c.tx, backgroundColor: e.hol ? "transparent" : c.b, overflow: "hidden" }}>
                  {e.priv && e.tag ? <Lock color={c.tx} /> : null}{lab}
                </T>
              </View>
            );
          })}
          {more.map((n, i) =>
            n ? (
              <T key={i} pointerEvents="none" style={{ position: "absolute", top: bottom, left: pct(i), width: pct(1), textAlign: "center", fontSize: 11, color: t.sub }}>+{n}</T>
            ) : null,
          )}
        </View>
      ))}
    </View>
  );
}
