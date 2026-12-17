import React from "react";
import { Text } from "react-native";
import { own } from "../lib/actions";
import { Entry } from "../lib/model";
import { tagIndex, useSaved } from "../lib/store";
import { isDarkHex, mix, useTheme } from "../lib/theme";

export type Ink = { c: string; b: string; tx: string };

/** the colours an entry is drawn in: line/text colour c, background b and the text on it tx */
export function useInk() {
  const t = useTheme();
  useSaved(); // redraw when tags or colours change
  const slot = (g: string) => tagIndex(g) % t.pal.length;
  const back = (g: string) => (g ? t.bgs[slot(g)] : t.nobg);
  return (e: Entry): Ink => {
    const h = own(e);
    if (h) return { c: mix(h, t.ink, 0.62), b: h, tx: isDarkHex(h) ? "#ffffff" : "#1d1d1b" };
    const c = e.ann || e.bday ? t.pal[3] : e.hol ? (e.off ? t.red : t.sub) : e.tag ? t.pal[slot(e.tag)] : t.ink;
    return { c, b: back(e.tag), tx: t.ink };
  };
}
export function useBack() {
  const t = useTheme();
  useSaved();
  return (g: string) => (g ? t.bgs[tagIndex(g) % t.bgs.length] : t.nobg);
}
export const Lock = ({ color }: { color: string }) => (
  <Text accessibilityLabel="비공개" style={{ color, fontSize: 9 }}>
    {"🔒\uFE0E "}
  </Text>
);
