// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The KeymapService for a component (R22b): a binding registered while the
// component is mounted, always calling its latest handler.
import { useLayoutEffect, useRef } from 'react';
import { registerKeys } from './keymap';
import type { KeyBinding } from './keymap';

export function useKeyBinding(binding: KeyBinding): void {
  const latest = useRef(binding.handler);
  latest.current = binding.handler;
  const { id, type, target, phase, windows, priority } = binding;
  useLayoutEffect(
    () => registerKeys({ id, type, target, phase, windows, priority, handler: (event) => latest.current(event) }),
    [id, type, target, phase, windows, priority],
  );
}
