import React from "react";
import { Pressable, View } from "react-native";
import { md } from "../lib/date";
import { Entry, annDay, annNote } from "../lib/model";
import { FONT, useTheme } from "../lib/theme";
import { Lock, useInk } from "./ink";
import { T } from "./ui";

/** one line of the day sheet: a tick for a to-do, then when and what */
export function EntryRow({ e, onOpen, onTick }: { e: Entry; onOpen: () => void; onTick: () => void }) {
  const t = useTheme();
  const c = useInk()(e);
  const n = (e.tag ? `[${e.tag}] ` : "") + e.name;
  const lock = e.priv && e.tag ? <Lock color={e.kind == "range" ? c.c : c.tx} /> : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderColor: t.hair }}>
      {e.todo ? (
        <Pressable onPress={onTick} accessibilityRole="checkbox" accessibilityState={{ checked: e.done }} accessibilityLabel={`${n} 완료`} style={{ width: 44, height: 44, marginLeft: -11, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 22, height: 22, borderWidth: 2, borderColor: c.c, backgroundColor: e.done ? c.c : "transparent", alignItems: "center", justifyContent: "center" }}>
            {e.done ? <T style={{ color: t.bg, fontFamily: FONT.bold, fontSize: 14, lineHeight: 16 }}>✓</T> : null}
          </View>
        </Pressable>
      ) : null}
      <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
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
        </View>
      </Pressable>
    </View>
  );
}
