import { D, dow, key, plus } from "./date";

// A repeat rule as the editor sees it. f is "" (none), "KEEP" (a rule we can't edit) or an RRULE FREQ.
export type Rule = {
  f: "" | "KEEP" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  n: number;
  d: number[];
  auto: boolean;
  wk: "SU" | "MO";
  m: "day" | "nth" | "last";
  e: "never" | "until" | "count";
  until: string;
  count: number;
};
export const DW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
export const UNIT: Record<string, string> = { DAILY: "일", WEEKLY: "주", MONTHLY: "개월", YEARLY: "년" };
export const ORDK = ["", "첫째", "둘째", "셋째", "넷째"];
export const nth = (k: string) => Math.ceil(+k.slice(8) / 7);
export const isLast = (k: string) => plus(k, 7).slice(0, 7) != k.slice(0, 7);
export const newR = (f: Rule["f"] = ""): Rule => ({ f, n: 1, d: [], auto: true, wk: "SU", m: "day", e: "never", until: "", count: 10 });

export function parseR(lines: string[] | undefined, s: string): Rule {
  if (!lines?.length) return newR();
  const keep = { ...newR(), f: "KEEP" as const };
  const rr = lines.filter((l) => /^RRULE:/.test(l));
  if (rr.length != 1 || lines.some((l) => !/^(RRULE|EXDATE):/.test(l))) return keep;
  const k: Record<string, string> = Object.fromEntries(rr[0].slice(6).split(";").map((x) => x.split("=")));
  const o = newR(k.FREQ as Rule["f"]);
  if (!UNIT[k.FREQ] || Object.keys(k).some((x) => !["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "WKST", "BYMONTHDAY", "BYMONTH"].includes(x))) return keep;
  if ((k.BYMONTHDAY && +k.BYMONTHDAY != +s.slice(8)) || (k.BYMONTH && +k.BYMONTH != +s.slice(5, 7))) return keep;
  o.n = +k.INTERVAL || 1;
  o.wk = k.WKST == "MO" ? "MO" : "SU";
  if (k.BYDAY) {
    const d = k.BYDAY.split(",");
    if (k.FREQ == "WEEKLY" && d.every((x) => DW.includes(x))) {
      o.d = d.map((x) => DW.indexOf(x)).sort();
      o.auto = false;
    } else if (k.FREQ == "MONTHLY" && d.length == 1 && d[0] == nth(s) + DW[dow(s)] && nth(s) < 5) o.m = "nth";
    else if (k.FREQ == "MONTHLY" && d.length == 1 && d[0] == "-1" + DW[dow(s)] && isLast(s)) o.m = "last";
    else return keep;
  }
  if (k.COUNT) {
    o.e = "count";
    o.count = +k.COUNT;
  }
  if (k.UNTIL) {
    o.e = "until";
    const u = k.UNTIL.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)Z?)?$/);
    if (!u) return keep;
    o.until = u[4] ? key(new Date(Date.UTC(+u[1], +u[2] - 1, +u[3], +u[4], +u[5], +u[6]))) : `${u[1]}-${u[2]}-${u[3]}`;
  }
  return o;
}
export const days = (s: string, o: Rule) => (o.auto || !o.d.length ? [dow(s)] : o.d);

export function buildR(s: string, all: boolean, o: Rule): string {
  if (!o.f || o.f == "KEEP") return o.f;
  let x = `FREQ=${o.f};INTERVAL=${o.n}`;
  if (o.f == "WEEKLY") x += `;WKST=${o.wk};BYDAY=` + days(s, o).map((i) => DW[i]).join(",");
  if (o.f == "MONTHLY" && o.m != "day") x += ";BYDAY=" + (o.m == "last" ? "-1" : nth(s)) + DW[dow(s)];
  if (o.e == "count") x += ";COUNT=" + o.count;
  if (o.e == "until" && o.until)
    x += ";UNTIL=" + (all ? o.until.replace(/-/g, "") : new Date(D(o.until).setHours(23, 59, 59, 0)).toISOString().replace(/[-:]|\.\d+/g, ""));
  return x;
}

/** every day of rule o that starts on s, up to and including z */
export function dates(o: Rule, s: string, z: string): string[] {
  const out: string[] = [];
  const lim = o.e == "until" && o.until < z ? o.until : z;
  const full = () => o.e == "count" && out.length >= o.count;
  const y = +s.slice(0, 4), m = +s.slice(5, 7) - 1, d = +s.slice(8);
  if (!o.f || o.f == "KEEP") return s <= z ? [s] : [];
  if (o.f == "WEEKLY") {
    const w0 = o.wk == "SU" ? 0 : 1, off = (k: number) => (k - w0 + 7) % 7, base = plus(s, -off(dow(s)));
    const L = days(s, o).map(off).sort((p, q) => p - q);
    for (let w = base; w <= lim && !full(); w = plus(w, 7 * o.n))
      for (const i of L) {
        const k = plus(w, i);
        if (k >= s && k <= lim && !full()) out.push(k);
      }
    return out;
  }
  const last = (Y: number, M: number) => new Date(Y, M + 1, 0).getDate(), W = dow(s), N = nth(s);
  for (let i = 0; i < 20000 && !full(); i++) {
    let k = "", Y = y, M = m, q = d;
    if (o.f == "DAILY") k = plus(s, i * o.n);
    else {
      if (o.f == "YEARLY") Y = y + i * o.n;
      else {
        Y = y + Math.floor((m + i * o.n) / 12);
        M = (m + i * o.n) % 12;
      }
      if (o.f == "MONTHLY" && o.m != "day") {
        const w1 = new Date(Y, M, 1).getDay();
        q = 1 + ((W - w1 + 7) % 7) + 7 * (N - 1);
        if (o.m == "last") {
          q = 1 + ((W - w1 + 7) % 7);
          while (q + 7 <= last(Y, M)) q += 7;
        }
      }
      const mk = `${Y}-${String(M + 1).padStart(2, "0")}`;
      if (mk + "-01" > lim) break;
      if (q > last(Y, M)) continue;
      k = `${mk}-${String(q).padStart(2, "0")}`;
    }
    if (k > lim) break;
    if (k >= s) out.push(k);
  }
  return out;
}
/** the first day on or after s that the rule really falls on */
export const first = (s: string, o: Rule) => {
  if (o.f != "WEEKLY") return s;
  const d = days(s, o);
  let k = s;
  while (!d.includes(dow(k))) k = plus(k, 1);
  return k;
};
