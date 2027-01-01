// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the list of the agents is ordered, Recent or Name, and which of the lists is on screen, Catalog, Used or Squads:
// both kept from the last time as the desktop does.

import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { create } from 'zustand';

import type { AgentsListId } from '@axiboard/shared/agents-catalog-list';
import type { AgentsOrder } from '@axiboard/shared/agents-roster-list';

const KEY = 'agentsOrder';

const useOrder = create<{ order: AgentsOrder; picked: boolean }>(() => ({ order: 'recent', picked: false }));

export function setAgentsOrder(order: AgentsOrder): void {
  useOrder.setState({ order, picked: true });
  SecureStore.setItemAsync(KEY, order).catch(() => {});
}

export function useAgentsOrder(): AgentsOrder {
  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((saved) => {
        // A pick made while it was read holds.
        if (!useOrder.getState().picked && saved === 'name') useOrder.setState({ order: 'name' });
      })
      .catch(() => {});
  }, []);
  return useOrder((state) => state.order);
}

const LIST_KEY = 'agentsList';
const LISTS: readonly string[] = ['catalog', 'used', 'squads'] satisfies AgentsListId[];
const isList = (saved: string | null): saved is AgentsListId => saved !== null && LISTS.includes(saved);

const useList = create<{ list: AgentsListId | null }>(() => ({ list: null }));

export function setAgentsList(list: AgentsListId): void {
  useList.setState({ list });
  SecureStore.setItemAsync(LIST_KEY, list).catch(() => {});
}

/** The list the user picked; null until they do. */
export function useAgentsList(): AgentsListId | null {
  useEffect(() => {
    SecureStore.getItemAsync(LIST_KEY)
      .then((saved) => {
        if (!useList.getState().list && isList(saved)) useList.setState({ list: saved });
      })
      .catch(() => {});
  }, []);
  return useList((state) => state.list);
}
