import { Platform } from "react-native";
import * as Cal from "expo-calendar/legacy";
import { D, key, plus } from "./date";
import { getSaved } from "./store";
import { join, split } from "./model";

// The iPhone's own calendars (iCloud, Exchange, on the phone…), through EventKit.
// They take the place of a Google calendar: their ids are "ios:<id>", and each call here takes and
// gives events in the shape Google's API uses, so the rest of the app treats both the same.
export const PREFIX = "ios:";
export const isIos = (cal: string) => cal.startsWith(PREFIX);
// Android's own calendars come the same way (expo-calendar reads both); its Reminders do not exist
export const iosReady = () => Platform.OS == "ios" || Platform.OS == "android";
export const remReady = () => Platform.OS == "ios";
/** what the phone is called on screen */
export const PHONE = Platform.OS == "android" ? "휴대폰" : "아이폰";
// on while the person has connected the iPhone's calendars (and allowed them)
let on = false;
export const setOn = (v: boolean) => (on = v);
export const isOn = () => on;
const raw = (cal: string) => cal.slice(PREFIX.length);

// The Reminders app's lists come in as calendars too ("ios:rem:<id>"), each reminder as a to-do:
// in Google's shape, a title marked as a to-do ("☐ …"), the due day as an all-day date, none for one with no day.
export const REM = PREFIX + "rem:";
export const isRem = (cal: string) => cal.startsWith(REM);
// connected on its own: the Reminders without the calendars, or both
let remOn = false;
export const setRemOn = (v: boolean) => (remOn = v);
export const isRemOn = () => remOn;
const remId = (id: string) => id.startsWith("rem|") ? id.slice(4) : "";
/** ask for the reminders (once); false when not allowed */
export async function connectReminders() {
  try { return (await Cal.requestRemindersPermissionsAsync()).status == "granted"; } catch { return false; }
}
export async function remAllowed() {
  if (!remReady()) return false;
  try { return (await Cal.getRemindersPermissionsAsync()).status == "granted"; } catch { return false; }
}
async function remLists(): Promise<ICal[]> {
  if (!(await remAllowed())) return [];
  const cs = await Cal.getCalendarsAsync(Cal.EntityTypes.REMINDER).catch(() => []);
  return cs.map((c) => ({ id: REM + c.id, name: c.title, full: "미리 알림 · " + c.title, hol: false, write: !!c.allowsModifications }));
}
function remToG(r: Cal.Reminder) {
  const due = r.dueDate ? key(new Date(r.dueDate)) : "";
  return {
    id: "rem|" + r.id,
    summary: join({ todo: true, done: !!r.completed, tag: "", name: r.title || "" }),
    description: r.notes || "",
    location: r.location || "",
    start: { date: due || "2000-01-01" },
    end: { date: plus(due || "2000-01-01", 1) },
    nodate: !due,
  };
}
async function listReminders(cal: string, a: string, z: string) {
  const id = cal.slice(REM.length);
  // every one still to do (with or without a day), and those done in the months asked for
  // asked with no status: a status needs a range of due days, which would leave out the ones with no day
  const all = await Cal.getRemindersAsync([id], null, null, null);
  const from = +D(a), to = +D(z) + 864e5;
  return all.filter((r) => {
    if (!r.completed) return true;
    const t = r.completionDate ? +new Date(r.completionDate) : 0;
    return t >= from && t < to;
  }).map(remToG);
}
function remDetails(b: any) {
  const d: Cal.Reminder = {};
  if (b.summary != null) { const o = split(b.summary); d.title = (o.tag ? `[${o.tag}] ` : "") + o.name; d.completed = o.done; }
  if (b.description != null) d.notes = b.description;
  if (b.start) { const k = b.start.date || (b.start.dateTime ? key(new Date(b.start.dateTime)) : ""); (d as any).dueDate = k ? D(k) : null; }
  return d;
}
const DW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** ask for the calendars (once; afterwards the answer stays) */
export async function connect() {
  const r = await Cal.requestCalendarPermissionsAsync();
  return r.status == "granted";
}
export async function allowed() {
  if (!iosReady()) return false;
  try { return (await Cal.getCalendarPermissionsAsync()).status == "granted"; } catch { return false; }
}

export type ICal = { id: string; name: string; full: string; hol: boolean; write: boolean };
/** the phone's calendars; the ones of the Google account the app is connected to are left out (they would show twice) */
export async function listCalendars(google: string): Promise<ICal[]> {
  const cs = on ? await Cal.getCalendarsAsync(Cal.EntityTypes.EVENT) : [];
  const g = google.toLowerCase();
  const evs = cs
    .filter((c) => !(g && (String(c.source?.name || "").toLowerCase() == g || String(c.ownerAccount || "").toLowerCase() == g || /gmail|google/i.test(String(c.source?.name || "")))))
    .map((c) => ({
      id: PREFIX + c.id,
      name: c.title,
      full: c.title,
      hol: c.type == "birthdays",
      write: !!c.allowsModifications && c.type != "birthdays" && c.type != "subscribed",
    }));
  return [...evs, ...(remOn ? await remLists() : [])];
}

// ---- EventKit → Google's shape ----
const hue = (id: string) => getSaved().hues[id]?.g || "";
function rrule(r: Cal.RecurrenceRule | null, all: boolean): string[] {
  if (!r?.frequency) return [];
  let x = `FREQ=${String(r.frequency).toUpperCase()};INTERVAL=${r.interval || 1}`;
  const wd = (r.daysOfTheWeek || []) as { dayOfTheWeek: number; weekNumber?: number }[];
  if (wd.length) x += ";BYDAY=" + wd.map((d) => (d.weekNumber ? d.weekNumber : "") + DW[d.dayOfTheWeek - 1]).join(",");
  const md = (r as any).daysOfTheMonth as number[] | undefined;
  if (md?.length) x += ";BYMONTHDAY=" + md.join(",");
  const my = (r as any).monthsOfTheYear as number[] | undefined;
  if (my?.length) x += ";BYMONTH=" + my.join(",");
  if (r.occurrence) x += ";COUNT=" + r.occurrence;
  else if (r.endDate) {
    const u = new Date(r.endDate);
    x += ";UNTIL=" + (all ? key(u).replace(/-/g, "") : u.toISOString().replace(/[-:]|\.\d+/g, ""));
  }
  return ["RRULE:" + x];
}
const RANGE = "nongdamtime://range";
function toG(e: Cal.Event, one: boolean) {
  const a = new Date(e.startDate), b = new Date(e.endDate), all = !!e.allDay;
  const rec = !!e.recurrenceRule?.frequency;
  const at = (d: Date) => (all ? { date: key(d) } : { dateTime: d.toISOString() });
  const last = +b > +a ? key(new Date(+b - 1)) : key(a);
  const o = e.originalStartDate ? new Date(e.originalStartDate) : a;
  // one day of a series is found again by its start
  const id = one && rec ? `${e.id}|${a.toISOString()}` : e.id;
  return {
    id,
    summary: e.title || "",
    location: e.location || "",
    description: e.notes || "",
    start: at(a),
    end: all ? { date: plus(last, 1) } : { dateTime: b.toISOString() },
    ...(one && rec ? { recurringEventId: e.id, originalStartTime: at(o) } : {}),
    recurrence: one ? undefined : rrule(e.recurrenceRule, all),
    colorId: hue(id) || hue(e.id),
    extendedProperties: { private: { nk: String((e as any).url || "") == RANGE ? "range" : "" } },
    // invitations from others are not changed here
    attendees: e.organizer && !e.organizer.isCurrentUser ? [{}] : undefined,
  };
}

export async function listEvents(cal: string, a: string, z: string): Promise<any[]> {
  if (isRem(cal)) return listReminders(cal, a, z);
  const es = await Cal.getEventsAsync([raw(cal)], D(a), D(z));
  return es.filter((e) => e.status != "canceled").map((e) => toG(e, true));
}
export async function getEvent(id: string): Promise<any> {
  if (remId(id)) return remToG(await Cal.getReminderAsync(remId(id)));
  const [x, at] = id.split("|");
  return toG(await Cal.getEventAsync(x, at ? { instanceStartDate: at } : undefined), !!at);
}

// ---- Google's shape → EventKit ----
function rule(lines: string[]): Cal.RecurrenceRule | null {
  const l = lines.find((x) => /^RRULE:/.test(x));
  if (!l) return null;
  const k: Record<string, string> = Object.fromEntries(l.slice(6).split(";").map((x) => x.split("=")));
  const r: any = { frequency: k.FREQ.toLowerCase(), interval: +k.INTERVAL || 1 };
  if (k.BYDAY)
    r.daysOfTheWeek = k.BYDAY.split(",").map((d) => {
      const m = d.match(/^(-?\d+)?([A-Z]{2})$/)!;
      return { dayOfTheWeek: DW.indexOf(m[2]) + 1, ...(m[1] ? { weekNumber: +m[1] } : {}) };
    });
  if (k.BYMONTHDAY) r.daysOfTheMonth = k.BYMONTHDAY.split(",").map(Number);
  if (k.BYMONTH) r.monthsOfTheYear = k.BYMONTH.split(",").map(Number);
  if (k.COUNT) r.occurrence = +k.COUNT;
  if (k.UNTIL) {
    const u = k.UNTIL.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)Z?)?$/)!;
    r.endDate = u[4] ? new Date(Date.UTC(+u[1], +u[2] - 1, +u[3], +u[4], +u[5], +u[6])) : new Date(+u[1], +u[2] - 1, +u[3], 23, 59, 59);
  }
  return r;
}
function details(b: any) {
  const d: any = {};
  if (b.summary != null) d.title = b.summary;
  if (b.location != null) d.location = b.location;
  if (b.description != null) d.notes = b.description;
  if (b.start) {
    if (b.start.date) {
      d.allDay = true;
      d.startDate = D(b.start.date);
      d.endDate = D(plus(b.end.date, -1));
    } else {
      d.allDay = false;
      d.startDate = new Date(b.start.dateTime);
      d.endDate = new Date(b.end.dateTime);
      if (b.start.timeZone) d.timeZone = b.start.timeZone;
    }
  }
  if (b.recurrence) d.recurrenceRule = rule(b.recurrence);
  // EventKit has no hidden fields: a range carries this address in its URL
  const nk = b.extendedProperties?.private?.nk;
  if (nk == "range") d.url = RANGE;
  return d;
}
/** one day of a series ("<id>|<start>"), or the whole event or series */
const which = (id: string): [string, Cal.RecurringEventOptions] => {
  const [x, at] = id.split("|");
  return at ? [x, { instanceStartDate: at, futureEvents: false }] : [x, { futureEvents: true }];
};
export async function insertEvent(cal: string, body: any) {
  if (isRem(cal)) return { id: "rem|" + (await Cal.createReminderAsync(cal.slice(REM.length), remDetails(body))) };
  const d = details(body);
  return { id: await Cal.createEventAsync(raw(cal), { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...d }) };
}
export async function patchEvent(id: string, body: any) {
  if (remId(id)) { await Cal.updateReminderAsync(remId(id), remDetails(body)); return { id }; }
  const [x, o] = which(id);
  const d = details(body);
  // a range made an event again loses the mark (and only the mark: a link of the person's own stays)
  if (body.extendedProperties?.private?.nk == "event") {
    const was = await Cal.getEventAsync(x).catch(() => null);
    if (String((was as any)?.url || "") == RANGE) d.url = "";
  }
  await Cal.updateEventAsync(x, d, o);
  return { id: x };
}
export async function deleteEvent(id: string) {
  if (remId(id)) { await Cal.deleteReminderAsync(remId(id)); return null; }
  const [x, o] = which(id);
  await Cal.deleteEventAsync(x, o);
  return null;
}
