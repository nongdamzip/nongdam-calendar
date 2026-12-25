// Google's native sign-in is for Android only (the iPhone signs in through the browser, which works there):
// it is kept out of the iPhone build
module.exports = {
  dependencies: {
    "@react-native-google-signin/google-signin": { platforms: { ios: null } },
  },
};
