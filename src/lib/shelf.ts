// Where the app leaves the widget's feed for the phone's own widgets (none on the web).
// shelf.ios.ts: the App Group the iPhone's widgets read; shelf.android.ts: the app's storage, read by its Android widgets.
export type Shelf = {
  get(k: string): Promise<string | null>;
  set(k: string, v: string): Promise<void>;
  remove(k: string): Promise<void>;
  /** draw the widgets again */
  reload(): void;
};
export const shelf: Shelf | undefined = undefined;
