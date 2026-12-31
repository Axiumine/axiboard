// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert } from 'react-native';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { command } from '@/palette/command';
import { usePaletteHere } from '@/palette/here';
import { cliLabel, sessionTitle, type Session } from '@/sessions/model';
import { ON_COMPUTER } from '@/shell/words';
import { request, useConnection } from '@/store/connection';
import { tileIds } from '@axiboard/shared/tile-layout';
import { startBeside } from './launch';
import { addable } from './sessions';
import { MOST_PANES, removePane, splitPane, splitScope, useLayout, useSplitState, zoom } from './store';
import { useSessionsById } from './useSessionsById';

type Picking = 'right' | 'down' | 'add';

const TITLES: Record<Picking, string> = { right: 'Split right', down: 'Split down', add: 'Add to split' };

/** What the half a split makes can start: a session like this one, another CLI, a terminal, or one set up by hand. */
function useStartOptions(session: Session | undefined, side: 'right' | 'down', place: (id: string) => void): SheetOption[] {
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: !!session });
  if (!session) return [];
  const start = (runtime: string) => () => {
    startBeside(session, runtime).then(place, (err: Error) => Alert.alert('Could not start', err.message));
  };
  const own = session.type === 'terminal' ? 'terminal' : session.runtime || 'claude';
  const others = [...(harnesses.data ?? []).filter((h) => h.enabled), { id: 'terminal', label: 'Terminal' }].filter((h) => h.id !== own);
  const target = session.trackId ? `t:${session.trackId}` : session.projectId ? `p:${session.projectId}` : undefined;
  return [
    { label: 'Like this session', hint: cliLabel(session), onPress: start(own) },
    ...others.map((h) => ({ label: h.label, onPress: start(h.id) })),
    {
      label: 'Configure a session…',
      onPress: () => router.push({ pathname: '/new', params: { beside: session.sessionId, side, ...(target ? { target } : { folder: session.projectPath }) } }),
    },
  ];
}

/**
 * The split's part of a session's menu (Split right, Split down, Add to split, and in a split Maximize and Remove from
 * split) and the sheet that asks what goes in the new pane. Only on a computer: elsewhere there are no options.
 * A page's own (`inPalette`) offers them by name too; `add` opens "Add to split", null when it cannot.
 */
export function useSplitMenu({ scope, sessionId, onShow, window, inPalette = false }: { scope?: string; sessionId: string; onShow: (id: string) => void; window?: string; inPalette?: boolean }): { options: SheetOption[]; sheet: ReactNode; add: (() => void) | null } {
  const computer = useConnection((s) => s.desktop?.deviceId);
  const where = scope ?? splitScope(window, computer);
  const zoomed = useSplitState((s) => s.zoomed);
  const live = useConnection((s) => s.live);
  const sessions = useSessionsById();
  const session = sessions.get(sessionId);
  const [picking, setPicking] = useState<Picking | null>(null);
  const saved = useLayout(where, sessionId);
  const layout = ON_COMPUTER ? saved : null;
  const inSplit = layout ? tileIds(layout.tree) : [];

  const place = (id: string, side: 'right' | 'down' | 'auto') => {
    if (!splitPane(where, sessionId, id, side)) Alert.alert('The split is full', `It holds ${MOST_PANES} panes at most.`);
    else onShow(id);
  };
  const side = picking === 'down' ? 'down' : 'right';
  const starting = useStartOptions(picking && picking !== 'add' ? session : undefined, side, (id) => place(id, side));
  const adding: SheetOption[] = session ? addable(session, inSplit, sessions, live).map((other) => ({ label: sessionTitle(other), hint: cliLabel(other), onPress: () => place(other.sessionId, 'auto') })) : [];

  const options: SheetOption[] = [];
  if (ON_COMPUTER && session && !session.archived) {
    if (inSplit.length < MOST_PANES) {
      options.push({ label: 'Split right', onPress: () => setPicking('right') }, { label: 'Split down', onPress: () => setPicking('down') });
      options.push({ label: 'Add to split…', onPress: () => setPicking('add') });
    }
    if (layout) {
      options.push({ label: zoomed === sessionId ? 'Restore the panes' : 'Maximize', onPress: () => zoom(zoomed === sessionId ? null : sessionId) });
      options.push({
        label: 'Remove from split',
        hint: 'keeps running',
        onPress: () => {
          const next = removePane(where, sessionId);
          if (next) onShow(next);
        },
      });
    }
  }
  usePaletteHere(() => (inPalette ? options.map((option) => command(`split:${option.label}`, option.label, 'Split', option.onPress)) : []));
  const canAdd = options.some((option) => option.label === 'Add to split…');
  const choices = picking === 'add' ? adding : starting;
  const sheet = picking ? <Sheet visible title={picking === 'add' && !adding.length ? 'No other open session to add' : TITLES[picking]} options={choices} onClose={() => setPicking(null)} /> : null;
  return { options, sheet, add: canAdd ? () => setPicking('add') : null };
}
