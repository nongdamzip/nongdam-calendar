import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import React from "react";
import { Platform, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextProps, TextStyle, View, ViewStyle } from "react-native";
import { D, addMonths, hm, key, longDay, plus, today } from "../lib/date";
import { FONT, Theme, useTheme } from "../lib/theme";

// On the web, Korean letters are not in Inter Tight and come from the system's font: it needs the weight too,
// or Latin shows bold while Hangul does not. Inter Tight's own faces are already that weight (no fake bolding: see below).
const WEIGHT: Record<string, "300" | "600" | "700"> = { [FONT.thin]: "300", [FONT.semi]: "600", [FONT.bold]: "700" };
if (Platform.OS == "web" && typeof document != "undefined") {
  const st = document.createElement("style");
  st.textContent = "*{font-synthesis:none}";
  document.head.appendChild(st);
}
export const T = ({ style, ...p }: TextProps) => {
  const t = useTheme();
  const w = Platform.OS == "web" ? WEIGHT[(StyleSheet.flatten(style) as any)?.fontFamily] : undefined;
  return <Text {...p} style={[{ color: t.ink, fontFamily: FONT.reg, fontSize: 16 }, style, w ? { fontWeight: w } : null]} />;
};

/** a row of buttons where one (or some) is picked */
export function Seg<V extends string | number>({ items, on, pick, style, wrap }: { items: [V, string][]; on: (v: V) => boolean; pick: (v: V) => void; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: "row", gap: 3, padding: 3, backgroundColor: t.soft, flexWrap: wrap ? "wrap" : "nowrap" }, style]}>
      {items.map(([v, l]) => {
        const sel = on(v);
        return (
          <Pressable key={String(v)} accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={() => pick(v)}
            style={{ ...(wrap ? { flexGrow: 1, flexBasis: "30%" } : { flex: 1 }), minHeight: 40, alignItems: "center", justifyContent: "center", backgroundColor: sel ? t.ink : "transparent" }}>
            <T style={{ fontSize: 14, color: sel ? t.bg : t.sub, fontFamily: sel ? FONT.semi : FONT.reg }}>{l}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export const Label = ({ children }: { children: React.ReactNode }) => {
  const t = useTheme();
  return <T style={{ fontSize: 14, color: t.sub, marginTop: 14, marginBottom: 6 }}>{children}</T>;
};

export const Field = ({ bad, style, ...p }: React.ComponentProps<typeof TextInput> & { bad?: boolean }) => {
  const t = useTheme();
  return (
    <TextInput placeholderTextColor={t.line} {...p}
      style={[{ height: 46, fontSize: 16, color: t.ink, backgroundColor: t.soft, borderWidth: 1, borderColor: bad ? t.red : t.line, paddingHorizontal: 10, fontFamily: FONT.reg }, style]} />
  );
};

/** a date or a time; the phone's own picker opens on tap */
export function When({ mode, value, onChange, bad, label, focus }: { mode: "date" | "time"; value: string; onChange: (v: string) => void; bad?: boolean; label: string; focus?: boolean }) {
  const t = useTheme();
  const d = mode == "date" ? (value ? D(value) : new Date()) : new Date(`2000-01-01T${value || "10:00"}:00`);
  const set = (x?: Date) => x && onChange(mode == "date" ? key(x) : hm(x));
  const shown = mode == "date" ? (value ? `${value.slice(0, 4)}. ${longDay(value)}` : "날짜 없음") : value;
  if (Platform.OS == "web" && mode == "date") return <WebDay value={value} onChange={onChange} bad={bad} label={label} />;
  if (Platform.OS == "web")
    return <Field bad={bad} accessibilityLabel={label} value={value} onChangeText={onChange} autoFocus={focus} selectTextOnFocus placeholder={mode == "date" ? "2026-12-31" : "10:00"}
      // a time typed short ("1400", "9", "930") is written out whole once the field is left
      onBlur={() => { const m = value.trim().match(/^(\d{1,2})(?::?(\d{2}))?$/); if (mode == "time" && m && +m[1] < 24 && +(m[2] || 0) < 60) { const w = m[1].padStart(2, "0") + ":" + (m[2] || "00"); if (w != value) onChange(w); } }} />;
  if (Platform.OS == "ios")
    return (
      <View style={[st.when, { backgroundColor: t.soft, borderColor: bad ? t.red : t.line, alignItems: "flex-start", justifyContent: "center" }]}>
        <DateTimePicker accessibilityLabel={label} value={d} mode={mode} display="compact" locale="ko-KR" minuteInterval={5} onChange={(_, x) => set(x)} themeVariant={t.isDark ? "dark" : "light"} />
      </View>
    );
  return (
    <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={() => DateTimePickerAndroid.open({ value: d, mode, is24Hour: true, onChange: (e, x) => e.type == "set" && set(x) })}
      style={[st.when, { backgroundColor: t.soft, borderColor: bad ? t.red : t.line }]}>
      <T>{shown}</T>
    </Pressable>
  );
}

/** the web's date field: tap it for a small month to pick the day from (typing it is still possible) */
function WebDay({ value, onChange, bad, label }: { value: string; onChange: (v: string) => void; bad?: boolean; label: string }) {
  const t = useTheme();
  const [open, setOpen] = React.useState(false);
  const [mon, setMon] = React.useState((value || today()).slice(0, 8) + "01");
  React.useEffect(() => { if (open) setMon((value || today()).slice(0, 8) + "01"); }, [open]);
  const first = D(mon), lead = first.getDay(), days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(""), ...Array.from({ length: days }, (_, i) => plus(mon, i))];
  const pick = (k: string) => { onChange(k); setOpen(false); };
  const now = today();
  return (
    <View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Field bad={bad} accessibilityLabel={label} value={value} onChangeText={onChange} placeholder="2026-12-31" style={{ flex: 1 }} onFocus={() => setOpen(true)} />
        <Pressable accessibilityRole="button" accessibilityLabel="달력에서 고르기" onPress={() => setOpen(!open)}
          style={{ width: 46, height: 46, borderWidth: 1, borderColor: open ? t.ink : t.line, backgroundColor: t.soft, alignItems: "center", justifyContent: "center" }}>
          <T style={{ fontSize: 18 }}>▦</T>
        </Pressable>
      </View>
      {open && (
        <View style={{ marginTop: 6, borderWidth: 1, borderColor: t.ink, backgroundColor: t.bg, padding: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Btn label="‹" onPress={() => setMon(addMonths(mon, -1))} textStyle={{ fontSize: 20 }} />
            <T style={{ flex: 1, textAlign: "center", fontSize: 15, fontFamily: FONT.semi }}>{`${first.getFullYear()}년 ${first.getMonth() + 1}월`}</T>
            <Btn label="›" onPress={() => setMon(addMonths(mon, 1))} textStyle={{ fontSize: 20 }} />
          </View>
          <View style={{ flexDirection: "row" }}>
            {["일", "월", "화", "수", "목", "금", "토"].map((w, i) => (
              <T key={w} style={{ width: `${100 / 7}%`, textAlign: "center", fontSize: 12, color: i == 0 ? t.red : i == 6 ? t.blue : t.sub, paddingVertical: 4 }}>{w}</T>
            ))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {cells.map((k, i) => {
              const on = !!k && k == value, wd = i % 7;
              return (
                <Pressable key={k || "b" + i} disabled={!k} onPress={() => pick(k)} accessibilityRole="button" accessibilityLabel={k}
                  style={{ width: `${100 / 7}%`, height: 38, alignItems: "center", justifyContent: "center" }}>
                  {!!k && (
                    <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.ink : "transparent", borderWidth: k == now && !on ? 1 : 0, borderColor: t.ink }}>
                      <T style={{ fontSize: 14, color: on ? t.bg : wd == 0 ? t.red : wd == 6 ? t.blue : t.ink }}>{+k.slice(8)}</T>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: "row", gap: 4, marginTop: 4 }}>
            <Btn label="오늘" kind="line" onPress={() => pick(now)} textStyle={{ fontSize: 13 }} style={{ minHeight: 34 }} />
            <Btn label="내일" kind="line" onPress={() => pick(plus(now, 1))} textStyle={{ fontSize: 13 }} style={{ minHeight: 34 }} />
            <Btn label="다음 주" kind="line" onPress={() => pick(plus(now, 7))} textStyle={{ fontSize: 13 }} style={{ minHeight: 34 }} />
          </View>
        </View>
      )}
    </View>
  );
}

export const Bar = ({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={style} contentContainerStyle={{ flexGrow: 1 }}>
    {children}
  </ScrollView>
);

export const Btn = ({ label, onPress, kind = "plain", disabled, style, textStyle }: { label: string; onPress: () => void; kind?: "plain" | "solid" | "line" | "danger"; disabled?: boolean; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> }) => {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{ minHeight: 44, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.5 : pressed ? 0.6 : 1 },
        kind == "solid" && { backgroundColor: t.ink }, kind == "line" && { borderWidth: 1, borderColor: t.ink }, style]}>
      <T style={[{ fontSize: 15 }, kind == "solid" && { color: t.bg, fontFamily: FONT.bold }, kind == "danger" && { color: t.red }, textStyle]}>{label}</T>
    </Pressable>
  );
};

export const Fab = ({ onPress, bottom, label }: { onPress: () => void; bottom: number; label: string }) => {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={{ position: "absolute", right: 16, bottom, width: 60, height: 60, borderRadius: 30, backgroundColor: t.ink, alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
      <T style={{ color: t.bg, fontSize: 36, lineHeight: 40, fontFamily: FONT.thin }}>+</T>
    </Pressable>
  );
};

export const sheetStyle = (t: Theme) => ({ backgroundColor: t.bg });
const st = StyleSheet.create({ when: { height: 46, borderWidth: 1, paddingHorizontal: 10, justifyContent: "center" } });
