import { useColorScheme } from "react-native";
import { usePref } from "./store";

// The cream-paper palette from the web version, light and dark.
const light = {
  bg: "#fbfaf5", ink: "#1d1d1b", sub: "#625f55", hair: "#e4e0d3", line: "#a5a193", soft: "#f1eee4",
  red: "#b83a22", blue: "#34549f", oval: "#82a2e0", sunc: "#efdc6c", nobg: "#dad5c3",
  pal: ["#5145a3", "#ac3a22", "#56640f", "#963a5c", "#2f529f", "#75600c"],
  bgs: ["#b9b1e4", "#f59a87", "#cad573", "#e2b0c2", "#a5bcec", "#eedf82"],
};
const dark: typeof light = {
  bg: "#17181d", ink: "#f0ecdf", sub: "#a9a598", hair: "#303138", line: "#55544f", soft: "#24252c",
  red: "#ff8d75", blue: "#9db5f2", oval: "#3d5aa6", sunc: "#e6d05a", nobg: "#3a3b42",
  pal: ["#b9b0f0", "#ff9c86", "#c6d26a", "#eaa9c0", "#9db5f2", "#e8d66e"],
  bgs: ["#4c4585", "#8c3d2c", "#57621f", "#7b3f56", "#34508f", "#6b5c18"],
};
export type Theme = typeof light & { isDark: boolean };
export const useTheme = (): Theme => {
  const sys = useColorScheme(), pick = usePref("theme");
  const dk = pick == "auto" ? sys == "dark" : pick == "dark";
  return { ...(dk ? dark : light), isDark: dk };
};
export const FONT = { thin: "InterTight_300Light", reg: "InterTight_400Regular", semi: "InterTight_600SemiBold", bold: "InterTight_700Bold", mono: "DMMono_400Regular" };

// Google Calendar has 11 event colours: our swatches map one to one, any other colour goes to the nearest
const GC: Record<string, [number, number]> = { 1: [231, 0.64], 2: [151, 0.46], 3: [291, 0.4], 4: [5, 0.68], 5: [44, 0.56], 6: [14, 0.54], 7: [199, 0.45], 9: [231, 0.48], 10: [153, 0.27], 11: [0, 0.42] };
// Google Calendar's own event colours (colorId 1–11), as Google shows them
export const FROMG: Record<string, string> = { 1: "#7986cb", 2: "#33b679", 3: "#8e24aa", 4: "#e67c73", 5: "#f6bf26", 6: "#f4511e", 7: "#039be5", 8: "#616161", 9: "#3f51b5", 10: "#0b8043", 11: "#d50000" };
// in the order of Google's own picker: tomato, flamingo, tangerine, banana, sage, basil, peacock, blueberry, lavender, grape, graphite
export const SW = [11, 4, 6, 5, 2, 10, 7, 9, 1, 3, 8].map((k) => FROMG[k]);
const SAME = Object.fromEntries(Object.entries(FROMG).map(([k, h]) => [h, k]));
export const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
export const near = (h: string) => {
  if (SAME[h]) return SAME[h];
  const [R, g, B] = rgb(h).map((v) => v / 255), M = Math.max(R, g, B), m = Math.min(R, g, B), d = M - m, l = (M + m) / 2;
  if (d < 0.1 || l < 0.06 || l > 0.96) return "8";
  const u = 60 * (M == R ? ((g - B) / d + 6) % 6 : M == g ? (B - R) / d + 2 : (R - g) / d + 4);
  return Object.entries(GC).map(([k, [a, b]]) => { const x = Math.abs(a - u); return [k, Math.min(x, 360 - x) + Math.abs(b - l) * 40] as const; }).sort((p, q) => p[1] - q[1])[0][0];
};
export const isDarkHex = (h: string) => { const [R, g, B] = rgb(h); return R * 0.3 + g * 0.59 + B * 0.11 < 135; };
/** mix two hex colours, t of a */
export const mix = (a: string, b: string, t: number) => {
  const A = rgb(a), B = rgb(b);
  return "#" + A.map((v, i) => Math.round(v * t + B[i] * (1 - t)).toString(16).padStart(2, "0")).join("");
};
