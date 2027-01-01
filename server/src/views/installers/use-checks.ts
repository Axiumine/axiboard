// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks of some parts of the installation, asked as they are shown and again when told to: the check view, and the
// agents of the first steps (views/first-steps).
import type { InstallationPart } from '@axiboard/shared/installation';
import { useCallback, useEffect, useState } from 'react';
import { useShell } from '../../ui/hooks';
import { checkAll, startChecking, withAnswer, type InstallationNow } from './installation';

/** What the answers so far say, and a way to ask again. */
export function useChecks(parts: readonly InstallationPart[]): { now: InstallationNow; check: () => void } {
  const { link } = useShell();
  const [now, setNow] = useState(() => startChecking(parts, null));
  const check = useCallback(() => {
    setNow((was) => startChecking(parts, was));
    checkAll(link, parts, (answer) => setNow((was) => withAnswer(was, answer)));
  }, [link, parts]);
  useEffect(check, [check]);
  return { now, check };
}
