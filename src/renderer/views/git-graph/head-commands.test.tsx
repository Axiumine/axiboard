// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the History's commands are drawn: on the Git tab's row of views when there is one.
import { expect, test } from 'vitest';
import { gitGraphCommandsHost } from './head-commands';

test('the commands go to the row of views of the Git tab, and stay in the History without one', () => {
  const tab = document.createElement('div');
  tab.innerHTML = '<div class="git-workspace-subnav"><div class="git-workspace-commands"></div></div><div id="view"></div>';
  const view = tab.querySelector<HTMLElement>('#view');
  expect(view && gitGraphCommandsHost(view)).toBe(tab.querySelector('.git-workspace-commands'));
  expect(gitGraphCommandsHost(document.createElement('div'))).toBeNull();
});
