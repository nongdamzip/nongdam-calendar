import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Shelf } from "./shelf";
export type { Shelf } from "./shelf";

// the same keys as the iPhone's App Group (feed, code, ticks, pending, view), kept in the app's storage:
// the Android widgets are drawn by the app's own JavaScript (src/widget/android.tsx), so they read it there
export const WKEY = "widget:";
export const shelf: Shelf | undefined = {
  get: (k) => AsyncStorage.getItem(WKEY + k),
  set: (k, v) => AsyncStorage.setItem(WKEY + k, v),
  remove: (k) => AsyncStorage.removeItem(WKEY + k),
  reload: () => { require("../widget/android").redrawAll().catch(() => {}); },
};
