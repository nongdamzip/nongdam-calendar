import { ExtensionStorage } from "@bacons/apple-targets";
import type { Shelf } from "./shelf";
export type { Shelf } from "./shelf";

export const APP_GROUP = "group.com.nongdam.calendar";
const x = new ExtensionStorage(APP_GROUP);
export const shelf: Shelf | undefined = {
  get: async (k) => x.get(k) ?? null,
  set: async (k, v) => x.set(k, v),
  remove: async (k) => x.remove(k),
  reload: () => ExtensionStorage.reloadWidget(),
};
