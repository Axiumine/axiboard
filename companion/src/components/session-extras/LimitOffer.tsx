// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a limit of the CLI of the session in front is reached, an offer to continue it in another one, as the desktop's
// status bar makes it (Settings › Features turns it off). The usage is read at the pace of the quota bars.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useGlobalSettings } from '@/settings/queries';
import type { Session } from '@/sessions/model';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { useClaudeAccounts } from '@/usage/accounts';
import { limitReached } from '@/usage/quotas';
import { ContinueDialog } from './ContinueDialog';

const QUOTA_MS = 5 * 60_000;

/** The first CLI switched on that is not `cli`, when `cli`'s limit is reached and the offer is on. */
function useOffer(cli: 'claude' | 'codex' | null) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('continue-session');
  const settings = useGlobalSettings().data;
  const on = online && supported && !!cli && !!settings && settings.values.offerOtherCli !== false;
  const { current } = useClaudeAccounts();
  const usage = useQuery({
    queryKey: cli === 'codex' ? ['usage', 'codex'] : ['usage', 'claude', current],
    queryFn: () => (cli === 'codex' ? request('get-codex-usage') : request('get-usage', current ? [current] : [])),
    enabled: on,
    refetchInterval: QUOTA_MS,
    meta: { quiet: true },
  });
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: on });
  if (!on || !cli || !limitReached(cli, usage.data)) return null;
  const other = harnesses.data?.find((h) => h.enabled && h.id !== cli)?.id;
  return other ? { cli, other } : null;
}

export function LimitOffer({ session }: { session?: Session | null }) {
  const runtime = session && session.type !== 'terminal' ? session.runtime || 'claude' : null;
  const offer = useOffer(runtime === 'claude' || runtime === 'codex' ? runtime : null);
  const [open, setOpen] = useState(false);
  if (!session || !offer) return null;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={styles.banner} accessibilityRole="button">
        <Text style={styles.text}>{`${offer.cli === 'codex' ? 'Codex' : 'Claude Code'} limit reached. Continue in another CLI`}</Text>
      </Pressable>
      {open ? <ContinueDialog sessionId={session.sessionId} cli={offer.other} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  banner: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.lg },
  text: { color: colors.attention, fontSize: 13, fontWeight: '600' },
});
