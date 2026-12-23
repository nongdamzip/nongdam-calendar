import { registerWidgetTaskHandler } from "react-native-android-widget";
import { widgetTask } from "./android";

/** the phone runs this (even with the app closed) to draw the widgets and to take their taps */
export function registerWidgets() {
  registerWidgetTaskHandler(widgetTask);
}
