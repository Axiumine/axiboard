// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a thing that waits is, in words and in the button that answers it where it cannot be answered in place.
import type { Need } from '@axiboard/shared/overview/needs';
import { permissionOf as askedHere, type AskedHere } from '@axiboard/shared/overview/need-words';

export type NeedKind = 'confirmation' | 'permission' | 'question' | 'plan' | 'diff' | 'attention' | 'other';

const SESSION_KINDS: readonly NeedKind[] = ['confirmation', 'permission', 'question', 'plan', 'diff', 'attention'];

/** The rows of the sessions carry what they are in their key (widgets/sessions.ts). */
export function kindOf({ row }: Pick<Need, 'row'>): NeedKind {
  const [first] = row.key.split(':');
  return SESSION_KINDS.find((kind) => kind === first) ?? 'other';
}

/** The permission that can be answered here: the call, to answer it with. */
export const permissionOf = ({ row }: Pick<Need, 'row'>): AskedHere | null => askedHere(row);

/** "Claude wants to run": who asks, and for what. */
export function asksText(need: Need, cli: string, offline: boolean): string {
  const wants = offline ? 'wanted' : 'wants';
  switch (kindOf(need)) {
    case 'permission': {
      const call = permissionOf(need);
      if (!call) return `${cli} asks for a permission`;
      return `${cli} ${wants} to ${call.tool === 'Bash' ? 'run' : `use ${call.tool}`}`;
    }
    case 'question':
      return `${cli} asks`;
    case 'plan':
      return `${cli} ${wants} you to approve its plan`;
    case 'diff':
      return `${cli} ${wants} you to review a change`;
    case 'attention':
      return `${cli} waits for you`;
    default:
      return need.from;
  }
}
