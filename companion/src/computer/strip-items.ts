// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The buttons of the sidebar's strip, in a row (SideStrip) or in a column (SideColumn), and what they open.
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import type { ViewInstance } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useAppTabs } from '@/components/AppTabBar';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import type { Area } from './bubble-place';

const AGENTS = { name: 'agents', label: 'Agents', icon: 'people-outline' } as const;

/** The desktop's one row, in its order: the lists and Agents, then, after the divider, Terminals and the pages. */
const BEFORE = ['projects', 'agents', 'opened'];
const AFTER = ['index', 'processes', 'stats', 'notifications', 'settings'];

type Tab = ReturnType<typeof useAppTabs>[number];

export interface StripItem {
  tab: Tab;
  number?: string | undefined;
  /** On a computer Notifications is not a page: its bell opens a bubble. */
  isBell: boolean;
  open: () => void;
}

/** The buttons before the divider and after it; `onTab` opens a tab. */
export function useStripItems(onTab: (name: string) => void): { before: StripItem[]; after: StripItem[] } {
  const tabs = useAppTabs();
  const numbers = useTabNumbers();
  const agents = useCapability('get-agent-profiles');
  const active = useAgentRead('get-agent-profiles', agents ? [] : null).data?.filter((agent) => agent.status === 'active').length;
  // Agents is a screen of its own, over the workspace, where the tabs have none for it.
  const all: readonly Tab[] = agents && !tabs.some((tab) => tab.name === 'agents') ? [...tabs, AGENTS] : tabs;
  const itemOf = (tab: Tab): StripItem => ({
    tab,
    number: tab === AGENTS ? active?.toString() : numbers[tab.name],
    isBell: ON_COMPUTER && tab.name === 'notifications',
    open: () => (tab === AGENTS ? router.push('/agents') : onTab(tab.name)),
  });
  const inOrder = (names: readonly string[]) => names.flatMap((name) => all.filter((tab) => tab.name === name).map(itemOf));
  return { before: inOrder(BEFORE), after: inOrder(AFTER) };
}

/** The bubble of the notifications: where its bell and the strip are, once it is pressed. */
export function useBellBubble() {
  const strip = useRef<ViewInstance>(null);
  const bell = useRef<ViewInstance>(null);
  const [bubble, setBubble] = useState<{ bell: Area; strip: Area } | null>(null);
  const open = () => {
    strip.current?.measureInWindow((x, y, width, height) => {
      const around = { x, y, width, height };
      bell.current?.measureInWindow((bellX, bellY, bellWidth, bellHeight) => setBubble({ strip: around, bell: { x: bellX, y: bellY, width: bellWidth, height: bellHeight } }));
    });
  };
  return { strip, bell, bubble, open, close: () => setBubble(null) };
}
