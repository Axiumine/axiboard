// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of the two lists: the catalog as main answers, the list kept from the last time, the areas that are open,
// and which row is the one picked.
import { beforeEach, expect, test } from 'vitest';

import { catalogList, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { AGENTS_LIST_KEY, NO_CATALOG, agentCatalog, agentsList, isPicked, loadAgentsList, loadCatalog, openAreas, showList, toggleArea } from './catalog-state';

let page: FakeApi;

beforeEach(() => {
  page = fakeApi();
  agentCatalog.set(null);
  agentsList.set(null);
  openAreas.set(new Set());
  localStorage.clear();
});

test('a catalog that is refused or cannot be read is empty, never missing', async () => {
  must(page.api.getAgentCatalog).mockResolvedValueOnce(catalogList()).mockResolvedValueOnce({ error: 'no' }).mockRejectedValueOnce(new Error('broken'));
  await loadCatalog();
  expect(agentCatalog.get()).toEqual(catalogList());
  await loadCatalog();
  expect(agentCatalog.get()).toEqual(NO_CATALOG);
  agentCatalog.set(null);
  await loadCatalog();
  expect(agentCatalog.get()).toEqual(NO_CATALOG);
});

test('only a list that exists is taken from what was kept', () => {
  for (const list of ['catalog', 'used'] as const) {
    showList(list);
    agentsList.set(null);
    loadAgentsList();
    expect(agentsList.get()).toBe(list);
  }
  localStorage.setItem(AGENTS_LIST_KEY, 'something else');
  loadAgentsList();
  expect(agentsList.get()).toBeNull();
});

test('an area is opened and closed again', () => {
  toggleArea('finance');
  expect([...openAreas.get()]).toEqual(['finance']);
  toggleArea('finance');
  expect([...openAreas.get()]).toEqual([]);
});

test('a row is picked by its id or by the place in the catalog it was made from', () => {
  const made = { id: 'n1', catalogId: 'financial-analyst' };
  expect(isPicked('n1', made)).toBe(true);
  expect(isPicked('catalog:financial-analyst', made)).toBe(true);
  expect(isPicked('catalog:api-tester', made)).toBe(false);
  expect(isPicked(null, made)).toBe(false);
  expect(isPicked('catalog:', { id: 'a1', catalogId: null })).toBe(false);
});
