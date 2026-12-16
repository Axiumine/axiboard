// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Expo's preset, and the app theme's colours (babel/paint-colors.js). After a change
// here or there, start Metro with `npx expo start --clear`.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [require.resolve('./babel/paint-colors')],
  };
};
