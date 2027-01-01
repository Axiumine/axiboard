// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a CLI picked in a form is there, as the check of the installation says it (Settings › Application ›
// Installation), so that a session that cannot start is told of before it is started.
import type { ReactNode } from 'react';
import { act } from '../../ui/act';
import { useLoaded } from '../../ui/hooks';
import { Message } from '../../ui/state';

/** The agents' CLIs the check knows. */
const CHECKED: ReadonlySet<string> = new Set(['claude', 'codex', 'opencode']);

/** What is wrong with the CLI, and how to install it; '' when it is in order, turned off or cannot be told. */
function useCliProblem(runtime: string): string {
  const checked = useLoaded(`cli-check:${runtime}`, async (link) => {
    if (!CHECKED.has(runtime) || !link.has('check-installation-part')) return '';
    const row = await act(link, 'check-installation-part', runtime);
    if (!('state' in row) || row.state !== 'fix') return '';
    const install = row.command === undefined ? '' : `To install it: ${row.command}\n`;
    return `${row.label}: ${row.text}\n${install}See Settings › Application › Installation.`;
  });
  return checked.data ?? '';
}

export function CliProblem({ runtime }: Readonly<{ runtime: string }>): ReactNode {
  const missing = useCliProblem(runtime);
  return missing ? <Message text={missing} tone="warning" /> : null;
}
