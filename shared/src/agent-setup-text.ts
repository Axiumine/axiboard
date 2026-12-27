// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the review of a project's agent setup says in both apps.

/** What stands for something that was left out of a line. */
const LEFT_OUT = /••••|…|\(hidden\)|\(runs a command\)|unfinished statement|too large to compare/;

const leavesOut = (files: readonly { lines: readonly { text: string }[] }[]): boolean => files.some((file) => file.lines.some((line) => LEFT_OUT.test(line.text)));

export { leavesOut };
