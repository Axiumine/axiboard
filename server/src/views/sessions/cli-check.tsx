// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a CLI picked in a form, or in a pick dialog, is there, as the check of the installation says it (Settings ›
// Application › Installation), so that a session that cannot start is told of before it is started.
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

/** What may stand beside the CLIs in a choice of what a session starts with: "Ask each time", a plain terminal. */
const BESIDE: ReadonlySet<string> = new Set(['', 'terminal']);

/**
 * Of the choices of a pick dialog, by their ids, the CLIs that cannot start here. Only a dialog that picks a CLI has
 * them: every id of it is a CLI's, or one of what stands beside them.
 */
export function useMissingClis(ids: readonly string[]): ReadonlySet<string> {
  const clis = ids.every((id) => CHECKED.has(id) || BESIDE.has(id)) ? ids.filter((id) => CHECKED.has(id)) : [];
  const checked = useLoaded(`cli-checks:${clis.join(' ')}`, async (link) => {
    if (!link.has('check-installation-part')) return [];
    const rows = await Promise.all(clis.map(async (id) => ({ id, row: await act(link, 'check-installation-part', id) })));
    return rows.flatMap(({ id, row }) => ('state' in row && row.state === 'fix' ? [id] : []));
  });
  return new Set(checked.data);
}

export function CliProblem({ runtime }: Readonly<{ runtime: string }>): ReactNode {
  const missing = useCliProblem(runtime);
  return missing ? <Message text={missing} tone="warning" /> : null;
}
