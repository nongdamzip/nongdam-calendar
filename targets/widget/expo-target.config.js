// The app's Home Screen widgets: the month (large) and what is coming up (medium, large).
// They read the feed the app keeps in the App Group, and fetch it themselves when the app has a widget code.
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "widget",
  name: "NongdamWidget",
  displayName: "NongdamTime",
  bundleIdentifier: ".widget",
  deploymentTarget: "17.0",
  frameworks: ["SwiftUI", "WidgetKit"],
  entitlements: {
    "com.apple.security.application-groups": config.ios.entitlements["com.apple.security.application-groups"],
  },
});
