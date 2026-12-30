// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DEFAULT_RULES, parseRules, forbiddenBy } from './agent-forbid';
import type { ParsedRules } from './agent-forbid';

interface HookEvent {
  tool_name?: unknown;
  tool_input?: { command?: unknown };
}

function deny(reason: string): void {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
}

/** The command of a shell tool's call, with the tool that runs it, or null for any other event. */
function shellCommand(event: HookEvent | null): { tool: string; command: string } | null {
  const tool = event?.tool_name;
  const command = event?.tool_input?.command;
  return (tool === 'Bash' || tool === 'PowerShell') && typeof command === 'string' ? { tool, command } : null;
}

/** The longest a command is read for, in milliseconds: well under the time after which Claude Code stops waiting for a hook. */
const MOST_TIME = 5000;

/**
 * The rule that holds a command, or null. It throws when reading takes longer than `MOST_TIME`: a command can be written
 * so that a rule takes minutes over it, and Claude Code runs the command of a hook that did not answer in time.
 */
function ruleOver(command: string, parsed: ParsedRules, tool: string): string | null {
  let rule: string | null = null;
  const read = (): void => {
    rule = forbiddenBy(command, parsed, tool);
  };
  // eslint-disable-next-line sonarjs/code-eval -- the code is this one call, written here: it gives the function above a time limit
  runInNewContext('read()', { read }, { timeout: MOST_TIME });
  return rule;
}

function main(): void {
  let event: HookEvent | null;
  try {
    // Windows PowerShell may put a byte order mark before what it pipes on.
    event = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, '')) as HookEvent | null;
  } catch {
    return;
  }
  const call = shellCommand(event);
  if (!call) return;
  let parsed: ParsedRules;
  try {
    const text = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : DEFAULT_RULES;
    parsed = parseRules(text);
  } catch {
    deny('Axiboard could not load the command rules for this session.');
    return;
  }
  try {
    const rule = ruleOver(call.command, parsed, call.tool);
    if (rule) deny('Axiboard holds this command in sessions started by sessions: ' + rule);
  } catch {
    deny('Axiboard could not read this command in time, so it is held. Write it shorter, or as several commands.');
  }
}

main();
