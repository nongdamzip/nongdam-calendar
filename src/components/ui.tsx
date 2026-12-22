import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import React from "react";
import { Platform, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextProps, TextStyle, View, ViewStyle } from "react-native";
import { D, hm, key, longDay } from "../lib/date";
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
  if (Platform.OS == "web")
    return <Field bad={bad} accessibilityLabel={label} value={value} onChangeText={onChange} autoFocus={focus} selectTextOnFocus placeholder={mode == "date" ? "2026-12-31" : "10:00"} />;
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
