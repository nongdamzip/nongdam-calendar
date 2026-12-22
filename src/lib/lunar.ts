import { plus, p2, span } from "./date";

// Korean lunar calendar, 1900 to 2050: five base-36 digits a year hold the day of lunar new year,
// the leap month and the month lengths.
// Made from the table of korean-lunar-calendar (MIT, (c) 2022 Jinil Lee)
const LUN =
  "2dt5e3tp3m2yu1x27nt63l9hn2nkpn1w8ra3ctwq2hyl51nh3m34evm2ao853qwpx2t6x71z7ob3fo312njoq1q7vt378vd2gguq3wjgy2ytr924vgt3la3a2qcad1tfot3cu6s2hz1l1qbgy34gb62algm3o2ef2t6xj1z7p23fo4a2njys1t7zd378092dms33tpqr2ys6j225i33igz12qe0a1z32s3cv502hykp1nhqr34fit2808b3o2el2t6zx221d63fooi2nlb81tavd3a2bu2dtw53tpqu2ys7q24yph3ih912qd3m1w7fp3cvqd2hz621nlau31me32atee3o2ga2t74p221qq3igk22kqw51qmob378ln2dsbv3qv1p2vz3f24yuh3lay12qefm1w9wl3cvfp2jsr13wity31kty27u0d3qvv82t7l5222z63ihzm2nl7q1qdzq34fh32dsc63tpwa2ysic24t6x3l9op2qd1v1tfl33a0q32f5971ngpm31kyy281g53qwtg2w0951z98z3fo2d2kqi51qdzx34fjh2dz8q3tosy2ytut24w223lave2qdud1w8q53a0ra2f5bp1ngru34es227smd3o49x2w0ui21zme3cvbv2kqje1qe39378tl2ec7m3tp3m2ytd1250zv3ih572njjf1tisb3a0rx2f5gp1nhw234g422auxx3o3z92t6x91z8313fmie2hxh11qd2h";

const lunYear = (y: number) => {
  if (y < 1900 || y > 2050) return null;
  const n = parseInt(LUN.substr((y - 1900) * 5, 5), 36);
  return { off: n >> 17, leap: (n >> 13) & 15, len: (i: number) => 29 + ((n >> i) & 1) };
};

// a leap month that the year does not have falls back to the plain month, and the 30th of a short month to its last day
export function lunarKey(y: number, m: number, d: number, leap: boolean) {
  const L = lunYear(y);
  if (!L) return "";
  const lp = leap && L.leap == m;
  let i = m - 1 + (L.leap && (m > L.leap || lp) ? 1 : 0);
  let n = L.off;
  const len = L.len(i);
  while (i--) n += L.len(i);
  return plus(y + "-01-01", n + Math.min(d, len) - 1);
}
/** the lunar month and day of a day (null outside 1900–2050) */
export function lunarOf(k: string): { m: number; d: number; leap: boolean } | null {
  const y = +k.slice(0, 4);
  for (const yy of [y, y - 1]) {
    const L = lunYear(yy);
    if (!L) return null;
    let n = span(yy + "-01-01", k) - L.off;
    if (n < 0) continue;
    for (let i = 0; i < 12 + (L.leap ? 1 : 0); i++) {
      const len = L.len(i);
      if (n < len) return { m: L.leap && i >= L.leap ? i : i + 1, d: n + 1, leap: !!L.leap && i == L.leap };
      n -= len;
    }
  }
  return null;
}
export const solarKey = (y: number, m: number, d: number) =>
  `${y}-${p2(m)}-${p2(Math.min(d, new Date(y, m, 0).getDate()))}`;
