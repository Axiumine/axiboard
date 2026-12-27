// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a .mq.toml that Axiboard did not write says of how it lands. Only these three keys are read, with the defaults
// of the program; the file itself is never changed.

export interface QueueConfig {
  pushPolicy: string;
  target: string;
  strategy: string;
}

const QUOTED = /^(?:"[^"]*"|'[^']*')/;

/** The keys of the [queue] table, written in it or with their dotted names before the first table. */
function queueKeys(text: string): Map<string, string> {
  const keys = new Map<string, string>();
  let table = '';
  for (const line of text.split('\n').map((one) => one.trim())) {
    if (line.startsWith('[')) table = `${line.slice(1, line.indexOf(']')).replace('[', '').trim()}.`;
    const at = line.indexOf('=');
    const name = `${table}${line.slice(0, at).trim()}`;
    const value = QUOTED.exec(line.slice(at + 1).trim());
    if (at > 0 && value && name.startsWith('queue.')) keys.set(name.slice('queue.'.length), value[0].slice(1, -1));
  }
  return keys;
}

export function queueConfigOf(text: string): QueueConfig {
  const keys = queueKeys(text);
  return {
    pushPolicy: keys.get('push_policy') ?? 'auto',
    target: keys.get('target_branch') ?? 'auto',
    strategy: keys.get('strategy') ?? 'cherry-pick',
  };
}
