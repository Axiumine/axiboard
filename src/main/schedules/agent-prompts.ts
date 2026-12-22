// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which scheduled tasks have a prompt that a session wrote. Such a prompt is
// sent as text when the task starts, so it runs no command of the CLI's. Only a
// mark of the text is kept: once the user writes another, it is theirs.

import { createHash } from 'node:crypto';
import { fieldsOf } from '../../common/unknown-values';

/** The part of the database that is used here. */
interface PromptDatabase {
  exec(sql: string): unknown;
  prepare(sql: string): { run(...values: string[]): unknown; get(...values: string[]): unknown };
}

const SCHEMA = 'CREATE TABLE IF NOT EXISTS agent_schedule_prompts (scheduleId TEXT PRIMARY KEY, hash TEXT NOT NULL)';

const hashOf = (prompt: string): string => createHash('sha256').update(prompt.trim()).digest('hex');

export function createAgentPrompts(database: PromptDatabase) {
  database.exec(SCHEMA);
  const put = database.prepare('INSERT OR REPLACE INTO agent_schedule_prompts (scheduleId, hash) VALUES (?, ?)');
  const get = database.prepare('SELECT hash FROM agent_schedule_prompts WHERE scheduleId = ?');
  return {
    mark(scheduleId: string, prompt: string): void {
      put.run(scheduleId, hashOf(prompt));
    },
    isAgentWritten(scheduleId: string, prompt: string): boolean {
      return fieldsOf(get.get(scheduleId)).hash === hashOf(prompt);
    },
  };
}
