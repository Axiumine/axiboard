// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language and the time zone every test runs in, whatever the computer is set to.
// The goldens hold English labels in 12-hour time ("11:30 AM", "Mon 9:00 AM")
// computed in UTC. Node takes its default locale from LC_ALL and LANG when the
// process starts, so they are set for the processes the runners start, not by
// the tests. C.UTF-8 is English for ICU and is on every Linux; a Mac has no
// C.UTF-8, so it gets en_US.UTF-8.
export const TEST_ENV = {
  TZ: 'UTC',
  LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8',
  LANG: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8',
  LANGUAGE: 'en',
};
