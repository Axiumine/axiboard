// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The `console` of the engine's bundle (scripts/build.mjs injects it): the screen belongs to the interface, so what
// src/main writes to the console goes to the log file.
import log from 'electron-log';

const console = {
  log: (...data: unknown[]): void => log.info(...data),
  info: (...data: unknown[]): void => log.info(...data),
  warn: (...data: unknown[]): void => log.warn(...data),
  error: (...data: unknown[]): void => log.error(...data),
  debug: (...data: unknown[]): void => log.debug(...data),
  trace: (...data: unknown[]): void => log.debug(...data),
};

export { console };
