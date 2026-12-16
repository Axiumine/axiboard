// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program of the SubagentStop hook that saves side questions' answers
// (side-answers.ts). Claude Code runs it with the event on stdin and the
// answers file as its argument. It prints nothing and ends with 0 whatever
// happens: a hook must never hold or disturb a session.

import { readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { recordSideAnswer } from './side-answers';

function main(): void {
  try {
    const answersFile = process.argv[2];
    if (!answersFile) return;
    const claude = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    recordSideAnswer(JSON.parse(readFileSync(0, 'utf8')), { historyFile: join(claude, 'history.jsonl'), answersFile });
  } catch {}
}

main();
