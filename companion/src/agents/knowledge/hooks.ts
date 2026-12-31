// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the forms of an agent share: a yes asked first, one call at a time, whether the form is still there, and the
// projects' names.

import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useProjectTree } from '@/projects/queries';

/** The computer's confirm box: true on the yes, false on Cancel or a dismissal. */
export function confirm(title: string, message: string | undefined, yes: string, destructive = false): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: yes, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** For the buttons of one write: off while it is on its way, so a second tap does not send it again. */
export function useOnce(): [boolean, (call: () => Promise<unknown>) => Promise<void>] {
  // The ref holds at once; the state only draws the buttons off.
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const once = async (call: () => Promise<unknown>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await call();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return [busy, once];
}

/** False once the form that asked was let go: a late answer must not close the one opened since. */
export function useMounted(): { readonly current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/**
 * The name of a project ('' for one that is not found, '…' until the projects are read, so that none is said to be gone),
 * and those a session can start in, by name.
 */
export function useProjectNames() {
  const tree = useProjectTree().data;
  const projects = tree?.projects ?? [];
  const nameOf = (id: string | null): string => (tree ? (projects.find((project) => project.id === id)?.name ?? '') : '…');
  const open = projects.filter((project) => project.status !== 'done').sort((a, b) => a.name.localeCompare(b.name));
  return { nameOf, open };
}
