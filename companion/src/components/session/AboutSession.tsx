// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { RunsAs } from '@/components/agents/RunsAs';
import { useKeysInLowWindow } from '@/components/composer/TerminalKeys';
import { LaunchedBy } from '@/components/session/LaunchedBy';
import type { Session } from '@/sessions/model';

/** Who runs the session and who started it: they only inform, so they give their room to the keys in a low window. */
export function AboutSession({ session }: { session: Session | undefined }) {
  if (useKeysInLowWindow(session?.sessionId ?? '')) return null;
  return (
    <>
      <RunsAs session={session} />
      <LaunchedBy session={session} />
    </>
  );
}
