// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <TerminalSlot id>: a host for a session's terminal in a React tree. On mount
// it adopts the session's existing xterm (TerminalRegistry: the element moves
// into the slot and is refitted; nothing is re-created), on unmount it gives it
// back, unless another slot has taken it meanwhile. Terminal I/O stays with
// terminal-manager. While the session lives, hide a slot with `hidden` rather
// than unmounting it: the terminal stays where it is and is refitted when the
// slot shows again.
//
// A view that says itself when its slot takes the terminal (a split pane leaves
// it in an Overview card until it is filled) passes `claim`: the slot then takes
// it each time `claim` changes to a number above 0, not on mount, and a new `id`
// alone does not move it. `fit={false}` leaves the fitting to the view (its own
// ResizeObserver, or the page's fitAndScroll where it called it). `children` are
// drawn in the slot beside the terminal (a pane's "Stopped · Resume").
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { terminalRegistry } from './registry';
import type { TerminalOwnership, TerminalRegistry } from './registry';
import { present } from '../../common/present';

export interface TerminalSlotProps {
  /** The session whose terminal the slot holds. */
  id: string;
  className?: string;
  /** Hides the slot (the `hidden` attribute) and keeps the terminal in it. */
  hidden?: boolean;
  /** Fits the terminal when the slot takes it (the default); false when the view fits it itself. */
  fit?: boolean;
  /** When given, the slot takes the terminal each time this changes to a number above 0, instead of on mount and on a new `id`. */
  claim?: number;
  /** What the slot shows beside the terminal. */
  children?: ReactNode;
  /** Where the terminal is found by `id`: the sessions' registry when left out. */
  registry?: TerminalRegistry;
}

export function TerminalSlot({ id, className, hidden = false, fit = true, claim, children, registry = terminalRegistry }: Readonly<TerminalSlotProps>) {
  const host = useRef<HTMLDivElement>(null);
  const owner = useRef<TerminalOwnership | null>(null);
  const wasHidden = useRef(hidden);
  const latest = useRef({ id, fit });
  latest.current = { id, fit };
  const claimed = claim !== undefined;
  // What makes the slot take the terminal again: a new id, or a new claim.
  const trigger = claimed ? claim : id;

  useLayoutEffect(() => {
    if (claimed && !(typeof trigger === 'number' && trigger > 0)) return;
    const token = registry.adopt(latest.current.id, present(host.current, 'slot element'), { fit: latest.current.fit });
    owner.current = token;
    return () => {
      registry.release(token);
      // React runs a cleanup before the next effect makes its token, so `owner` still holds this one.
      owner.current = null;
    };
  }, [trigger, claimed, registry]);

  useLayoutEffect(() => {
    if (wasHidden.current && !hidden && owner.current) registry.refit(owner.current);
    wasHidden.current = hidden;
  }, [hidden, registry]);

  return (
    <div ref={host} className={className} hidden={hidden}>
      {children}
    </div>
  );
}
