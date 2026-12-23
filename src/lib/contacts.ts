import { Platform } from "react-native";
import { Ann } from "./model";
import { getSaved, setContactAnns } from "./store";

// Birthdays and anniversaries straight from the phone's contacts (the iPhone app only; the web reads a .vcf instead).
// They are kept as anniversaries whose id starts with "ct_", made again from the contacts at each sync,
// so a birthday changed or removed in Contacts changes or goes here too.

const ON = Platform.OS == "ios" || Platform.OS == "android";
const C = () => require("expo-contacts") as typeof import("expo-contacts");

export const contactsAvailable = () => ON;

/** "granted", "denied" or "undetermined" (and "denied" off the phone) */
export async function contactsAccess(): Promise<string> {
  if (!ON) return "denied";
  return (await C().getPermissionsAsync()).status;
}

/** ask for the contacts once; true when they may be read */
export async function askContacts() {
  if (!ON) return false;
  return (await C().requestPermissionsAsync()).status == "granted";
}

const key = (a: Pick<Ann, "m" | "d" | "lunar" | "name">) => `${a.m}/${a.d}/${a.lunar}/${a.name}`;
const ok = (m?: number, d?: number) => !!m && !!d && m >= 1 && m <= 12 && d >= 1 && d <= 31;
// Apple writes 1604 for "year not known"
const year = (y?: number) => (y && y >= 1900 && y <= 2100 ? y : 0);

/** the calendars the contacts' non-Gregorian birthdays came in at the last sync, to say what the phone gave */
export let seen: string[] = [];
async function readAll(): Promise<Ann[]> {
  seen = [];
  const { Contact, ContactField } = C();
  const fields = [ContactField.FULL_NAME, ContactField.GIVEN_NAME, ContactField.FAMILY_NAME, ContactField.BIRTHDAY, ContactField.NON_GREGORIAN_BIRTHDAY, ContactField.DATES] as const;
  const people = await Contact.getAll();
  const out: Ann[] = [];
  // a few at a time: each is a call into the phone's contact store
  for (let i = 0; i < people.length; i += 25) {
    const part = await Promise.all(people.slice(i, i + 25).map((p) => p.getDetails(fields).then((d) => ({ id: p.id, d })).catch(() => null)));
    for (const one of part) {
      if (!one) continue;
      const { id, d } = one as { id: string; d: any };
      const who = (d.fullName || `${d.familyName || ""}${d.givenName || ""}`).trim();
      if (!who) continue;
      const add = (k: string, m: number | undefined, dd: number | undefined, y: number | undefined, what: string, lunar = false, leap = false) =>
        ok(m, dd) && out.push({ id: `ct_${id}_${k}`.replace(/[^A-Za-z0-9_:-]/g, "_"), name: `${who} ${what}`, m: m!, d: dd!, y: lunar ? 0 : year(y), lunar, leap, color: "" });
      const b = d.birthday;
      // the birthday itself may be in the Korean (or Chinese) lunar calendar, picked in Contacts
      const lun = (c: any) => /chinese|dangi|korean/i.test(String(c || ""));
      if (b?.calendar && !/gregorian/i.test(b.calendar)) seen.push("birthday:" + b.calendar);
      if (b) lun(b.calendar) ? add("bl", b.month, b.day, 0, "음력 생일", true, !!b.leap) : add("b", b.month, b.day, b.year, "생일");
      const l = d.nonGregorianBirthday;
      if (l) seen.push(String(l.raw || l.calendar));
      if (l && /chinese|korean|dangi/i.test(String(l.calendar))) add("l", l.month, l.day, 0, "음력 생일", true, !!l.leap);
      for (const x of d.dates || []) {
        const lab = String(x.label || "");
        // a date labelled 음력 (or lunar) is a lunar one: "음력 생일", "음력생일", "엄마 음력"...
        if (/음력|lunar/i.test(lab) || lun(x.date?.calendar)) {
          seen.push("date:" + (x.date?.calendar || lab));
          add("d" + (x.id || lab), x.date?.month, x.date?.day, 0, /생일|birth/i.test(lab) || lab.trim() == "음력" ? "음력 생일" : !lab || /anniversary|_\$!</i.test(lab) ? "음력 기념일" : lab, true);
          continue;
        }
        if (/birthday/i.test(lab)) continue; // the birthday above
        const what = !lab || /anniversary|_\$!</i.test(lab) ? "기념일" : lab;
        add("d" + (x.id || lab), x.date?.month, x.date?.day, x.date?.year, what);
      }
    }
  }
  return out;
}

/**
 * Bring the contacts' birthdays and anniversaries in. Only when access was given; returns how many there are,
 * or -1 when the contacts may not be read.
 */
export async function syncContacts(): Promise<number> {
  if (!ON || (await contactsAccess()) != "granted") return -1;
  const found = await readAll();
  const s = getSaved(), mine = s.anns.filter((a) => !a.id.startsWith("ct_"));
  // one typed in by hand (or from a .vcf) for the same day and name stays, and the contact's is left out
  const typed = new Set(mine.map(key));
  const next = found.filter((a, i) => !typed.has(key(a)) && found.findIndex((b) => b.id == a.id) == i);
  const before = s.anns.filter((a) => a.id.startsWith("ct_"));
  const ids = (x: Ann[]) => x.map((a) => `${a.id}|${key(a)}|${a.y}`).sort().join("\n");
  if (ids(before) != ids(next)) setContactAnns(next);
  return next.length;
}
/** how many of the contacts' birthdays are lunar ones (to say so after an import) */
export const lunarCount = () => getSaved().anns.filter((a) => a.id.startsWith("ct_") && a.lunar).length;
