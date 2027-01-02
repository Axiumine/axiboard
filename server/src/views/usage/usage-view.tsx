// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude's activity, the quotas of each CLI with their reset times, and Claude Code's accounts, in the order of the
// desktop's Stats.
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Scroll } from '../../ui/scroll';
import { StyledLines } from '../../ui/styled-lines';
import { useWidth } from '../../ui/use-width';
import { addAccount, forgetAccount, signIn } from './accounts';
import { Activity, noticeLines } from './activity';
import { accountLines, accountOf, limitLines, nextAccount } from './model';

/** The statistics are worked out again by `/stats` of the account's CLI: longer than a usual call. */
function useUsage() {
  const [chosen, setChosen] = useState<string>();
  const accounts = useLoaded('claude-accounts', (link) => link.request('get-claude-accounts'), ['claude-accounts-changed']);
  const account = accountOf(accounts.data, chosen);
  const claude = useLoaded(`usage:${account}`, (link) => link.request('get-usage', account));
  const codex = useLoaded('usage:codex', (link) => link.request('get-codex-usage'));
  const stats = useLoaded(`stats:${account}`, (link) => link.request('get-stats', account));
  const reload = (): void => {
    for (const one of [accounts, claude, codex, stats]) one.reload();
  };
  return { accounts, account, claude, codex, stats, reload, setChosen };
}

type Usage = ReturnType<typeof useUsage>;

function useUsageKeys(focused: boolean, usage: Usage): boolean {
  const shell = useShell();
  const [busy, setBusy] = useState(false);
  const { accounts, account, reload, setChosen } = usage;
  const known = accounts.data?.accounts ?? [];
  const change = (work: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, work).then(reload);
  const refresh = async (): Promise<void> => {
    setBusy(true);
    // The desktop has a button of its own for Codex: asked by hand, it is read again now, whatever becomes of Claude's.
    const codexAgain = shell.link.computer('get-codex-usage', true).then(usage.codex.reload, () => undefined);
    const done = await attempt(shell.dialogs, async () => {
      const answer = await shell.link.request('refresh-stats', account);
      if (answer?.statsError) throw new Error(`Stats refresh failed. ${answer.statsError}${answer.stats ? ' Showing cached data.' : ''}`);
    });
    if (done) reload();
    await codexAgain;
    setBusy(false);
  };
  const another = (): void => {
    if (accounts.data && account) setChosen(nextAccount(accounts.data, account));
  };
  const again = (): void => {
    if (!busy) void refresh();
  };
  useKeys(focused, [
    { key: 'r', label: 'refresh', run: again },
    ...(account ? [{ key: 'a', label: 'account', run: another }] : []),
    { key: 'n', label: 'add account', run: change(() => addAccount(shell)) },
    { key: 's', label: 'sign in', run: change(() => signIn(shell, known)) },
    { key: 'x', label: 'forget account', run: change(() => forgetAccount(shell, known)) },
  ]);
  return busy;
}

export function UsageView({ focused }: ViewProps): ReactNode {
  const usage = useUsage();
  const busy = useUsageKeys(focused, usage);
  const { ref, width, measure } = useWidth();
  const shown = usage.account ?? usage.accounts.data?.current ?? null;
  const name = usage.account ? usage.accounts.data?.accounts.find(({ id }) => id === usage.account)?.label : undefined;
  return (
    <box ref={ref} flexDirection="column" flexGrow={1} onSizeChange={measure}>
      <Scroll focused={focused}>
        {busy ? <StyledLines lines={[{ text: 'Updating stats…', tone: 'info' }]} /> : null}
        <Activity read={usage.stats} width={width} />
        <StyledLines lines={[...limitLines(name ? `Claude (${name})` : 'Claude', usage.claude, width), { text: '' }, ...limitLines('Codex', usage.codex, width), { text: '' }, ...noticeLines(usage.stats.data)]} />
        <StyledLines lines={accountLines(usage.accounts.data, shown)} />
      </Scroll>
    </box>
  );
}
