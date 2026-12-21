import { Ann } from "./model";
import { newId } from "./store";

/**
 * Anniversaries from pasted lines, one a line:
 *   12/23 김하늘 생일
 *   12/29 이바다 생일 1992        (the year it began, for "n번째")
 *   음 8/15 할머니 생신            (lunar; 음윤 for a leap month)
 * Lines that do not read this way are returned in `bad`.
 */
export function readAnns(text: string, have: Ann[]) {
  const out: Ann[] = [], bad: string[] = [];
  let same = 0;
  const seen = new Set(have.map((a) => `${a.m}/${a.d}/${a.lunar}/${a.name}`));
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(음윤|음력|음)?\s*(\d{1,2})\s*[\/.월-]\s*(\d{1,2})\s*일?\s+(.+?)(?:\s+\(?(\d{4})\)?)?$/);
    const mo = m ? +m[2] : 0, d = m ? +m[3] : 0;
    if (!m || mo < 1 || mo > 12 || d < 1 || d > (m[1] ? 30 : [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1])) { bad.push(line); continue; }
    const y = m[5] && +m[5] >= 1900 && +m[5] <= 2100 ? +m[5] : 0;
    const a: Ann = { id: newId(), name: m[4].trim(), m: mo, d, y, lunar: !!m[1], leap: m[1] == "음윤", color: "" };
    const k = `${a.m}/${a.d}/${a.lunar}/${a.name}`;
    if (seen.has(k)) { same++; continue; }
    seen.add(k);
    out.push(a);
  }
  return { out, bad, same };
}

/**
 * Birthdays and anniversaries from a contacts file (vCard, as the iPhone
 * Contacts app exports it), written as lines for readAnns.
 * Reads BDAY, ANNIVERSARY, Apple's X-ABDATE with its label, and lunar
 * birthdays (X-ALTBDAY with a Chinese or Korean calendar scale).
 */
export function vcardLines(text: string) {
  const out: string[] = [];
  const cards = text.replace(/\r?\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1);
  for (const card of cards) {
    const lines = card.split(/\r?\n/);
    const get = (name: RegExp) => lines.filter((l) => name.test(l.split(":")[0]));
    const val = (l: string) => l.slice(l.indexOf(":") + 1).trim();
    const unesc = (v: string) => v.replace(/\\([,;\\])/g, "$1").replace(/\\n/gi, " ");
    let who = unesc(val(get(/^(item\d+\.)?FN$/i)[0] || ""));
    if (!who) { const n = val(get(/^N(;|$)/i)[0] || "").split(";"); who = unesc(`${n[0] || ""}${n[1] || ""}`).trim(); }
    if (!who) continue;
    // a date as month, day and maybe year; Apple writes 1604 when the year is not known
    const md = (v: string) => {
      const m = v.match(/^(?:(\d{4})-?|--)(\d{2})-?(\d{2})/);
      if (!m) return null;
      const y = m[1] && +m[1] >= 1900 ? +m[1] : 0;
      return { m: +m[2], d: +m[3], y };
    };
    const line = (d: { m: number; d: number; y: number } | null, what: string, lunar = "") =>
      d && d.m >= 1 && d.m <= 12 && d.d >= 1 && d.d <= 31 && out.push(`${lunar ? lunar + " " : ""}${d.m}/${d.d} ${who} ${what}${d.y && !lunar ? " " + d.y : ""}`);
    for (const l of get(/^(item\d+\.)?BDAY/i)) line(md(val(l)), "생일");
    for (const l of get(/^(item\d+\.)?X-ALTBDAY/i)) {
      const head = l.split(":")[0], v = val(l), m = v.match(/(\d{1,2})(L?)-?(\d{2})$/i) || v.match(/(\d{1,2})(L?)-(\d{1,2})$/i);
      if (!/CALSCALE=(chinese|korean)/i.test(head) || !m) continue;
      line({ m: +m[1], d: +m[3], y: 0 }, "생일", m[2] || /LEAP/i.test(head) ? "음윤" : "음");
    }
    for (const l of get(/^(item\d+\.)?ANNIVERSARY/i)) line(md(val(l)), "기념일");
    for (const l of get(/^(item\d+\.)?X-ABDATE/i)) {
      const g = (l.match(/^(item\d+)\./i) || [])[1];
      const lab = g ? val(lines.find((x) => new RegExp(`^${g}\\.X-ABLABEL`, "i").test(x)) || "") : "";
      const name = /anniversary/i.test(lab) || !lab || /^_\$!</.test(lab) ? "기념일" : unesc(lab);
      line(md(val(l)), name);
    }
  }
  return out;
}
