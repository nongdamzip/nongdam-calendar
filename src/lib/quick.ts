import { DAY, dow, p2, plus, span } from "./date";

/** what a title like "내일 오후 3시 회의" says about when: the day, the time, and the title left over */
export type Quick = { s: string; st: string; et: string; name: string };

const NUM: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
const n = (v: string) => (/^\d+$/.test(v) ? +v : NUM[v] ?? NaN);
const HOUR = "(\\d{1,2}|열한|열두|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)";
const PART = "(새벽|아침|오전|낮|오후|저녁|밤)?";

/** a day, from today on: the next one with that date, or that weekday */
function dayOf(t: string, now: string): [string, string] | null {
  let m: RegExpMatchArray | null;
  const rel: Record<string, number> = { 오늘: 0, 금일: 0, 내일: 1, 낼: 1, 명일: 1, 모레: 2, 글피: 3 };
  if ((m = t.match(/(?:^|\s)(오늘|금일|내일|낼|명일|모레|글피)(?=\s|$|에|까지)/))) return [plus(now, rel[m[1]]), m[0]];
  if ((m = t.match(/(?:^|\s)(\d{1,3})\s*일\s*(?:뒤|후)(?=\s|$|에)/))) return [plus(now, +m[1]), m[0]];
  if ((m = t.match(/(?:^|\s)(\d{1,2})\s*주\s*(?:뒤|후)(?=\s|$|에)/))) return [plus(now, 7 * +m[1]), m[0]];
  // "다음주 화요일", "이번주 금", "토요일"
  if ((m = t.match(/(?:^|\s)(?:(이번\s*주|다음\s*주|담주|다다음\s*주)\s*)?([일월화수목금토])(?:요일)?(?=\s|$|에)/))) {
    const w = DAY.indexOf(m[2]), d = dow(now);
    let k: string;
    if (!m[1]) k = plus(now, (w - d + 7) % 7);
    else {
      const mon = plus(now, -((d + 6) % 7)); // this week's Monday
      const wk = /다다음/.test(m[1]) ? 2 : /이번/.test(m[1]) ? 0 : 1;
      k = plus(mon, wk * 7 + ((w + 6) % 7));
    }
    // a lone weekday letter must say 요일 unless it comes with a week, so "월" in a title isn't read as Monday
    if (!m[1] && !/요일/.test(m[0])) return null;
    return [k, m[0]];
  }
  // "12월 25일", "12/25", "25일"
  const y0 = +now.slice(0, 4);
  const next = (mo: number, d: number) => {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
    let k = `${y0}-${p2(mo)}-${p2(d)}`;
    if (span(now, k) < 0) k = `${y0 + 1}-${p2(mo)}-${p2(d)}`;
    return +k.slice(8) == d ? k : "";
  };
  if ((m = t.match(/(?:^|\s)(\d{1,2})\s*월\s*(\d{1,2})\s*일(?=\s|$|에|까지)/)) || (m = t.match(/(?:^|\s)(\d{1,2})[\/.](\d{1,2})(?=\s|$|에)/))) {
    const k = next(+m[1], +m[2]);
    return k ? [k, m[0]] : null;
  }
  if ((m = t.match(/(?:^|\s)(\d{1,2})\s*일(?=\s|$|에)/))) {
    const d = +m[1], mo = +now.slice(5, 7);
    let k = next(mo, d);
    if (k && span(now, k) > 31) k = next(mo == 12 ? 1 : mo + 1, d);
    return k && +now.slice(8) > d && k.slice(5, 7) == now.slice(5, 7) ? null : k ? [k, m[0]] : null;
  }
  return null;
}

/** hours and minutes, "오후 3시 반", "15:30", "3시~5시" */
function timeOf(t: string): [string, string, string] | null {
  const at = (part: string | undefined, h: number, mi: number) => {
    if (!(h >= 0 && h <= 24 && mi >= 0 && mi < 60)) return -1;
    if (part == "오후" || part == "저녁" || part == "낮" && h < 12 && h <= 6) { if (h < 12) h += 12; }
    else if (part == "밤") { if (h < 12 && h >= 5) h += 12; else if (h == 12) h = 0; }
    else if (part == "새벽" || part == "아침" || part == "오전") { if (h == 12) h = 0; }
    // no part: a working day's hours, 1–7 in the afternoon, 8–11 in the morning
    else if (h >= 1 && h <= 7) h += 12;
    return h * 60 + mi;
  };
  const fmt = (v: number) => `${p2(Math.floor(v / 60) % 24)}:${p2(v % 60)}`;
  let m: RegExpMatchArray | null;
  // 15:30, 15:30-17:00
  if ((m = t.match(/(?:^|\s)(\d{1,2}):(\d{2})(?:\s*[-~–]\s*(\d{1,2}):(\d{2}))?(?=\s|$|에|부터|까지)/))) {
    const a = +m[1] * 60 + +m[2], b = m[3] ? +m[3] * 60 + +m[4] : a + 60;
    if (+m[1] > 23 || +m[2] > 59) return null;
    return [fmt(a), fmt(b), m[0]];
  }
  const one = `${PART}\\s*${HOUR}\\s*시(?:\\s*(반|\\d{1,2}\\s*분))?`;
  const re = new RegExp(`(?:^|\\s)${one}(?:\\s*(?:부터|[-~–])\\s*(?:${one}|${HOUR})(?:\\s*까지)?)?(?=\\s|$|에)`);
  if ((m = t.match(re))) {
    const mins = (v?: string) => (!v ? 0 : v == "반" ? 30 : parseInt(v));
    const a = at(m[1], n(m[2]), mins(m[3]));
    if (a < 0) return null;
    let b = a + 60;
    if (m[5] || m[8]) {
      const h2 = n(m[5] || m[8]), part2 = m[4] || m[1];
      let v = at(part2, h2, mins(m[6]));
      // "3시~5시": the end is after the start, the same half of the day
      if (!m[4] && v <= a && v + 720 > a) v += 720;
      if (v > a) b = v;
    }
    return [fmt(a), fmt(b), m[0]];
  }
  return null;
}

/** read when out of a title; null when it says nothing about when */
export function quick(title: string, now: string): Quick | null {
  let t = " " + title + " ";
  const d = dayOf(t, now);
  if (d) t = t.replace(d[1], " ");
  const h = timeOf(t);
  if (h) t = t.replace(h[2], " ");
  if (!d && !h) return null;
  const name = t.replace(/(^|\s)(에|에서|까지|부터)(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  if (!name) return null;
  return { s: d ? d[0] : "", st: h ? h[0] : "", et: h ? h[1] : "", name };
}
