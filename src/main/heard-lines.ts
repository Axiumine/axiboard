// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a commit's hooks print while they run, told a line at a time as each piece comes: a prompt that ends in no new
// line shows too, which is often why a commit hangs. Of one piece the last lines alone: a hook may print thousands, and
// each line told goes to every window and phone.

const MOST = 20;

export function heardLines(sink: ((line: string) => void) | undefined): (chunk: Buffer | string) => void {
  return (chunk) => {
    if (!sink) return;
    const lines = String(chunk)
      .split(/\r\n|\r|\n/)
      .filter((line) => line.trim());
    for (const line of lines.slice(-MOST)) sink(line.trimEnd());
  };
}
