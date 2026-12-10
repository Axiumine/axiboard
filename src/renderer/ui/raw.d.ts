// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vite's ?raw import: a file's text, used by the characterization tests to load the legacy scripts.
declare module '*?raw' {
  const text: string;
  export default text;
}
