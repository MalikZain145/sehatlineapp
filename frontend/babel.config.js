// Babel config for Expo SDK 58.
// babel-preset-expo adds the react-native-worklets plugin (needed by
// Reanimated 4) automatically when the package is installed, so it is not
// listed here.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
