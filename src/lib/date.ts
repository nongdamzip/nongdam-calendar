// Dates are handled as "YYYY-MM-DD" strings in local time, like the original page.
export const DAY = "일월화수목금토";
export const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const p2 = (n: number) => String(n).padStart(2, "0");
export const key = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const D = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const plus = (k: string, n: number) => {
  const d = D(k);
  d.setDate(d.getDate() + n);
  return key(d);
};
export const span = (a: string, b: string) => Math.round((D(b).getTime() - D(a).getTime()) / 864e5);
export const today = () => key(new Date());
export const dow = (k: string) => D(k).getDay();
export const md = (k: string) => `${+k.slice(5, 7)}/${+k.slice(8)}`;
export const dd = (k: string) => `${md(k)}(${DAY[dow(k)]})`;
export const longDay = (k: string) => `${+k.slice(5, 7)}월 ${+k.slice(8)}일 ${DAY[dow(k)]}요일`;
export const hm = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;

/** First day shown and number of weeks for the month that starts on `cur` (YYYY-MM-01). */
export const gridRange = (cur: string, mon = false): [string, number] => {
  const a = D(cur);
  const s = plus(cur, -(mon ? (a.getDay() + 6) % 7 : a.getDay()));
  const last = key(new Date(a.getFullYear(), a.getMonth() + 1, 0));
  return [s, Math.ceil((span(s, last) + 1) / 7)];
};
export const addMonths = (cur: string, n: number) => {
  const d = D(cur);
  d.setMonth(d.getMonth() + n);
  return key(d);
};
