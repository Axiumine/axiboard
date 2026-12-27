// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// React Native's BackHandler on a computer (react-native-web's has none): the
// Escape key, for the screens that answer Android's back button themselves.

type Handler = () => boolean | null | undefined;
const handlers: Handler[] = [];

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  for (const handler of [...handlers].reverse()) {
    if (handler()) {
      event.preventDefault();
      return;
    }
  }
}

const BackHandler = {
  exitApp() {},
  addEventListener(_event: 'hardwareBackPress', handler: Handler) {
    if (!handlers.length) window.addEventListener('keydown', onKey);
    handlers.push(handler);
    return {
      remove() {
        const at = handlers.indexOf(handler);
        if (at >= 0) handlers.splice(at, 1);
        if (!handlers.length) window.removeEventListener('keydown', onKey);
      },
    };
  },
};

export default BackHandler;
