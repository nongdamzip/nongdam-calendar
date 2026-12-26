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
export const FROMG: Record<string, string> = { 1: "#b9b1e4", 6: "#f59a87", 2: "#cad573", 4: "#e2b0c2", 7: "#a5bcec", 5: "#eedf82", 10: "#8fa57a", 3: "#c39ad4", 9: "#6473b8", 11: "#c94a36", 8: "#22273a" };
const GID = [1, 6, 2, 4, 7, 5, 10, 3, 9, 11, 8];
export const SW = GID.map((k) => FROMG[k]);
/** the colours by tone, eleven each in the same order as the base set (lavender, salmon, lime, pink, sky, yellow,
 *  green, purple, blue, red, dark): a colour stands for the Google colour in its place, so Google shows its match */
export const PALS: Record<string, string[]> = {
  base: SW,
  pastel: ["#c9c3f0", "#f9c4b2", "#e3ebb0", "#f3c6d6", "#bcd6f5", "#f7e6a6", "#bcdcbf", "#dcc3ec", "#aab8e8", "#f2aaa5", "#b9b8c4"],
  vivid: ["#6a5fd6", "#ff7043", "#9ccc3d", "#ec5f9a", "#2f9be8", "#ffc928", "#2e9e5b", "#a347c9", "#2f4fc4", "#e53935", "#3a3f4f"],
  muted: ["#7c75a8", "#b9775f", "#9aa060", "#ad7a8c", "#6e8fae", "#b8a15a", "#5f7f62", "#8d6c9e", "#4f5f8f", "#9c4a3f", "#4a4d57"],
  // greys have no hue: in Google they are graphite
  grey: ["#f2f1ec", "#dedcd5", "#c6c4bc", "#aba9a1", "#918f87", "#77756e", "#5e5c56", "#47463f", "#33322c", "#22211c", "#000000"],
};
const PAIR: Record<string, string> = Object.fromEntries(Object.entries(PALS).flatMap(([k, l]) => l.map((h, i) => [h, k == "grey" ? "8" : String(GID[i])])));
const SAME = Object.fromEntries(Object.entries(FROMG).map(([k, h]) => [h, k]));
export const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
/** the Google colour for a colour: its pair when it is one of the tones, else the closest */
export const near = (h: string) => {
  if (SAME[h]) return SAME[h];
  if (PAIR[h.toLowerCase()]) return PAIR[h.toLowerCase()];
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
