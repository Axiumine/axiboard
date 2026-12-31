// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the list of the agents is ordered, Recent or Name, kept from the last time as the desktop does.

import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { create } from 'zustand';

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
