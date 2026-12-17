import { Ann } from "./model";
import { newId } from "./store";

/**
 * Anniversaries from pasted lines, one a line:
 *   12/23 최민진 생일
 *   12/29 박예송 생일 1992        (the year it began, for "n번째")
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
