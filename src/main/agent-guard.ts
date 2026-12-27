// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { readFileSync } from 'node:fs';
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
  const rule = forbiddenBy(call.command, parsed, call.tool);
  if (rule) deny('Axiboard holds this command in sessions started by sessions: ' + rule);
}

main();
