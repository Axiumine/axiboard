// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent in the main area: hidden by whatever shows something else there, back only while the Agents tab
// is the picked one.
import { afterEach, describe, expect, test } from 'vitest';
import { hideAgentViewer, restoreAgentViewer } from './agent-viewer';
import { app } from './state';
import { must } from '../../../../testing/must';

const before = app.activeTab;
const viewer = (): HTMLElement => must(document.getElementById('agent-viewer'));

afterEach(() => {
  app.activeTab = before;
  document.body.innerHTML = '';
});

describe("the agent's page", () => {
  test('is hidden, and brought back on the Agents tab alone', () => {
    document.body.innerHTML = '<div id="agent-viewer"></div>';
    hideAgentViewer();
    expect(viewer().style.display).toBe('none');
    app.activeTab = 'sessions';
    expect(restoreAgentViewer()).toBe(false);
    expect(viewer().style.display).toBe('none');
    app.activeTab = 'agents';
    expect(restoreAgentViewer()).toBe(true);
    expect(viewer().style.display).toBe('flex');
  });

  test('a window without the page has nothing to hide or bring back', () => {
    app.activeTab = 'agents';
    expect(() => hideAgentViewer()).not.toThrow();
    expect(restoreAgentViewer()).toBe(false);
  });
});
