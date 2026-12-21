import React, { useRef, useState } from "react";
import { Animated, GestureResponderEvent, Platform, Pressable, View } from "react-native";
import { md } from "../lib/date";
import { Entry, annDay, annNote } from "../lib/model";
import { FONT, useTheme } from "../lib/theme";
import { Lock, useInk } from "./ink";
import { T } from "./ui";

/** one line of the day sheet: a tick for a to-do, then when and what */
export type Drag = { begin: (e: Entry, x: number, y: number) => void; move: (x: number, y: number) => void; end: (x: number, y: number) => void; cancel: () => void };
const row = { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 } as const;
const fine = Platform.OS == "web" && typeof matchMedia == "function" && matchMedia("(pointer: fine)").matches;
// on a phone's browser a held finger must not scroll the page while it drags
let holding = false, pressing = false;
if (Platform.OS == "web" && typeof document != "undefined") {
  document.addEventListener("touchmove", (v) => holding && v.cancelable && v.preventDefault(), { passive: false });
  // nor open the browser's own long-press menu
  document.addEventListener("contextmenu", (v) => pressing && v.preventDefault());
}

/** one line of the day sheet: a tick for a to-do, then when and what.
 *  A long press opens onHold; held and moved, the line is dragged (drag) */
export function EntryRow({ e, onOpen, onTick, onHold, drag, onDone, onDelete, picked }: {
  e: Entry; onOpen: () => void; onTick: () => void; onHold?: () => void; drag?: Drag;
  /** swiped right: done; swiped left: a delete button shows */
  onDone?: () => void; onDelete?: () => void;
  /** choosing lines: a round mark in place of the tick, and a press picks the line */
  picked?: boolean;
}) {
  const t = useTheme();
  const [down, setDown] = useState(false);
  const [open, setOpen] = useState(false);
  const tx = useRef(new Animated.Value(0)).current;
  const g = useRef({ x: 0, y: 0, held: false, moving: false, gone: false, swipe: false, timer: 0 as any });
  const swipes = !!(onDone || onDelete) && picked == null;
  const settle = (to: number) => { setOpen(to < 0); Animated.spring(tx, { toValue: to, useNativeDriver: Platform.OS != "web", bounciness: 0, speed: 20 }).start(); };
  const pt = (v: GestureResponderEvent) => [v.nativeEvent.pageX, v.nativeEvent.pageY] as const;
  const grab = (x: number, y: number) => {
    const s = g.current;
    s.held = true;
    holding = true;
    if (drag) drag.begin(e, x, y);
  };
  const stop = () => { clearTimeout(g.current.timer); holding = false; setTimeout(() => (pressing = false), 50); setDown(false); };
  const hold = onHold || drag || swipes ? {
    onStartShouldSetResponder: () => true,
    onResponderGrant: (v: GestureResponderEvent) => {
      const [x, y] = pt(v), s = g.current;
      Object.assign(s, { x, y, held: false, moving: false, gone: false, swipe: false });
      setDown(true);
      pressing = true;
      if (onHold || drag) s.timer = setTimeout(() => grab(s.x, s.y), 420);
    },
    onResponderMove: (v: GestureResponderEvent) => {
      const [x, y] = pt(v), s = g.current, far = Math.hypot(x - s.x, y - s.y) > 8, dx = x - s.x;
      // sideways before the hold: the line slides
      if (!s.held && !s.swipe && swipes && Math.abs(dx) > 10 && Math.abs(dx) > 1.5 * Math.abs(y - s.y)) { s.swipe = true; clearTimeout(s.timer); setDown(false); }
      if (s.swipe) {
        const base = open ? -88 : 0, v2 = base + dx;
        tx.setValue(Math.max(onDelete ? -140 : 0, Math.min(onDone ? 140 : 0, v2)));
        return;
      }
      if (!s.held) {
        if (!far) return;
        // a mouse drags at once; a finger that moves before the hold scrolls
        if (fine && drag) grab(s.x, s.y);
        else { s.gone = true; stop(); return; }
      }
      if (far || s.moving) { s.moving = true; drag?.move(x, y); }
    },
    onResponderRelease: (v: GestureResponderEvent) => {
      const [x, y] = pt(v), s = g.current;
      stop();
      if (s.swipe) {
        const v2 = (open ? -88 : 0) + x - s.x;
        if (v2 > 80 && onDone) { settle(0); onDone(); }
        else if (v2 < -50 && onDelete) settle(-88);
        else settle(0);
        return;
      }
      // a slid-open line closes on a press
      if (open) { settle(0); return; }
      if (s.moving && drag) drag.end(x, y);
      else {
        if (s.held) drag?.cancel();
        if (s.gone) return;
        if (s.held) onHold?.();
        else onOpen();
      }
    },
    onResponderTerminationRequest: () => !g.current.held && !g.current.swipe,
    // a browser that opens its own long-press menu takes the touch away: a hold still opens ours
    onResponderTerminate: () => { const s = g.current; stop(); if (s.swipe) return settle(open ? -88 : 0); if (s.held) { drag?.cancel(); if (!s.moving) onHold?.(); } },
  } : null;
  const c = useInk()(e);
  const n = (e.tag ? `[${e.tag}] ` : "") + e.name;
  const lock = e.priv && e.tag ? <Lock color={e.kind == "range" ? c.c : c.tx} /> : null;
  const front = (
    <Animated.View style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.bg, transform: [{ translateX: tx }] }}>
      {picked != null ? (
        <Pressable onPress={onTick} accessibilityRole="checkbox" accessibilityState={{ checked: picked }} accessibilityLabel={`${n} 고르기`} style={{ width: 44, height: 44, marginLeft: -11, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: picked ? t.red : t.sub, backgroundColor: picked ? t.red : "transparent", alignItems: "center", justifyContent: "center" }}>
            {picked ? <T style={{ color: t.bg, fontFamily: FONT.bold, fontSize: 13, lineHeight: 15 }}>✓</T> : null}
          </View>
        </Pressable>
      ) : e.todo ? (
        <Pressable onPress={onTick} accessibilityRole="checkbox" accessibilityState={{ checked: e.done }} accessibilityLabel={`${n} 완료`} style={{ width: 44, height: 44, marginLeft: -11, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 22, height: 22, borderWidth: 2, borderColor: c.c, backgroundColor: e.done ? c.c : "transparent", alignItems: "center", justifyContent: "center" }}>
            {e.done ? <T style={{ color: t.bg, fontFamily: FONT.bold, fontSize: 14, lineHeight: 16 }}>✓</T> : null}
          </View>
        </Pressable>
      ) : null}
      {React.createElement(hold ? View : Pressable, {
        ...(hold || { onPress: onOpen }),
        accessibilityRole: "button",
        accessibilityActions: onHold ? [{ name: "longpress", label: "복사·잘라내기" }] : undefined,
        onAccessibilityAction: (a: any) => a.nativeEvent.actionName == "longpress" && onHold?.(),
        style: hold
          ? { ...row, opacity: down ? 0.6 : 1, ...(Platform.OS == "web" ? { cursor: "pointer", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", touchAction: "pan-y" } : null) }
          : ({ pressed }: { pressed: boolean }) => ({ ...row, opacity: pressed ? 0.6 : 1 }),
      } as any, <>
        {!e.todo && (
          <T style={{ width: 98, fontFamily: FONT.mono, fontSize: 13, color: t.sub, letterSpacing: -0.5 }}>
            {e.ann ? annNote(e) : e.kind == "range" ? `${md(e.s)} → ${md(e.f)}` : e.all ? "종일" : `${e.st}–${e.et}`}
          </T>
        )}
        <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
          {e.todo ? (
            <T style={{ color: e.done ? t.sub : t.ink, textDecorationLine: e.done ? "line-through" : "none" }}>{lock}{n}</T>
          ) : e.kind == "range" || e.ann ? (
            <T style={{ color: c.c }}>{lock}{n}{annDay(e) ? <T style={{ fontSize: 13, color: t.sub }}>{"  " + annDay(e)}</T> : null}</T>
          ) : e.hol ? (
            <T style={{ color: c.c }}>{n}</T>
          ) : (
            <T style={{ color: c.tx, backgroundColor: c.b, paddingHorizontal: 8, paddingVertical: 3 }}>{!e.all ? "· " : ""}{lock}{n}</T>
          )}
          {!!e.loc && <T numberOfLines={1} style={{ width: "100%", fontSize: 12, color: t.sub, marginTop: 3 }}>{e.loc}</T>}
        </View>
      </>)}
    </Animated.View>
  );
  if (!swipes) return <View style={{ borderBottomWidth: 1, borderColor: t.hair }}>{front}</View>;
  return (
    <View style={{ borderBottomWidth: 1, borderColor: t.hair, overflow: "hidden" }}>
      {/* behind the line: done on the left as it slides right, delete on the right as it slides left */}
      <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row" }}>
        <View style={{ flex: 1, backgroundColor: e.done ? t.soft : t.ink, justifyContent: "center", paddingLeft: 16 }}>
          <T style={{ color: e.done ? t.ink : t.bg, fontFamily: FONT.semi, fontSize: 14 }}>{e.done ? "되돌리기" : "완료"}</T>
        </View>
        <View style={{ flex: 1, backgroundColor: t.red }} />
        <Pressable onPress={() => { settle(0); onDelete?.(); }} accessibilityRole="button" accessibilityLabel={`${n} 삭제`}
          style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 88, alignItems: "center", justifyContent: "center" }}>
          <T style={{ color: "#fff", fontFamily: FONT.semi, fontSize: 14 }}>삭제</T>
        </Pressable>
      </View>
      {front}
    </View>
  );
}
