import { Platform } from "react-native";
import * as N from "expo-notifications";
import { D, md, plus, today } from "./date";
import * as G from "./google";
import { Entry, itemsIn } from "./model";
import { alarmOf } from "./actions";
import { getSaved } from "./store";

// Reminders: kept with each entry (an item's alarm, or Saved.alarms for Google's and the iPhone's events),
// rung by the iPhone as local notifications. The app plans the next two weeks each time it opens or something changes.

/** the choices: minutes before it starts; an all-day entry's are counted from 9:00 that day */
export const TIMED: [number, string][] = [[0, "정시"], [5, "5분 전"], [15, "15분 전"], [30, "30분 전"], [60, "1시간 전"], [1440, "1일 전"]];
export const ALL_DAY: [number, string][] = [[0, "당일 오전 9시"], [1440, "전날 오전 9시"]];
export const alarmText = (v: number, all: boolean) => (all ? ALL_DAY : TIMED).find(([x]) => x == v)?.[1] || `${v}분 전`;

const native = Platform.OS != "web";
if (native)
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });

/** the number on the app's icon (0 clears it) */
export async function setBadge(n: number) {
  if (!native) return;
  try {
    if (n > 0 && !(await N.getPermissionsAsync()).granted) return;
    await N.setBadgeCountAsync(n);
  } catch {}
}

/** ask to send notifications (once; afterwards the answer stays) */
export async function askAlarms() {
  if (!native) return false;
  try {
    const p = await N.getPermissionsAsync();
    if (p.granted) return true;
    return (await N.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/** when an entry's reminder rings */
function ringAt(e: Entry, a: number) {
  const start = e.all || e.todo ? new Date(+D(e.s) + 9 * 3600e3) : new Date(`${e.s}T${e.st}:00`);
  return new Date(+start - a * 60e3);
}
const body = (e: Entry, a: number) => {
  const day = a >= 1440 ? md(e.s) + " " : e.s == today() ? "오늘 " : md(e.s) + " ";
  if (e.todo) return day + "할일";
  if (e.kind == "range") return `${md(e.s)} → ${md(e.f)}`;
  return e.all ? day + "종일" : `${day}${e.st}–${e.et}`;
};

let planning: Promise<void> | null = null, again = false;
/** set the notifications for the next two weeks again, from what the calendars hold now */
export async function planAlarms(cals: G.Cal[]) {
  if (!native) return;
  if (planning) return void (again = true);
  planning = (async () => {
    try {
      if (!(await N.getPermissionsAsync()).granted) return;
      const from = today(), to = plus(from, 14), now = Date.now();
      let es = itemsIn(getSaved().items, from, to);
      const list = G.usable(cals).filter((c) => !c.hol);
      const got = await Promise.allSettled(list.map((c) => G.listEvents(c, from, plus(to, 1))));
      for (const r of got) if (r.status == "fulfilled") es = es.concat(r.value);
      const due = es
        .filter((e) => e.s && !(e.todo && e.done))
        .flatMap((e) => {
          const a = alarmOf(e);
          if (a == null) return [];
          const at = ringAt(e, a);
          return +at > now ? [{ e, a, at }] : [];
        })
        .sort((p, q) => +p.at - +q.at)
        .slice(0, 60); // the iPhone keeps 64 at most
      await N.cancelAllScheduledNotificationsAsync();
      for (const { e, a, at } of due)
        await N.scheduleNotificationAsync({
          content: { title: e.title || e.name, body: body(e, a) },
          trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: at },
        });
    } catch {
      // next time
    }
  })();
  await planning;
  planning = null;
  if (again) {
    again = false;
    await planAlarms(cals);
  }
}
