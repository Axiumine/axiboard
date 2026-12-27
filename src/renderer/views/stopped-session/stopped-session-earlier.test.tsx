// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button under the messages of a stopped session that loads the earlier ones: its label, a press slid up through the choices, the keys.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, byId, resetPanelPage, stopped, text } from './stopped-session.scenarios';

vi.mock('../../app/shell/activity', async () => (await import('./stopped-session.scenarios')).activityModule);
vi.mock('../../app/shell/open-session', async () => (await import('./stopped-session.scenarios')).openSessionModule);
vi.mock('../../app/shell/state', async () => (await import('./stopped-session.scenarios')).stateModule);
vi.mock('../dialogs/dialogs', async () => (await import('./stopped-session.scenarios')).dialogsModule);
vi.mock('../projects/menus-items', async () => (await import('./stopped-session.scenarios')).menusModule);
vi.mock('../transcript/viewer', async () => (await import('./stopped-session.scenarios')).viewerModule);

import { hideStoppedSession, loadEarlierMessages, resetStoppedSession, showStoppedSession } from './stopped-session';
import { instance } from '../../../../testing/must';
import type { SessionReadAnswer } from '../../../common/ipc/types';

beforeEach(() => {
  resetPanelPage(resetStoppedSession);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the earlier-messages button', () => {
  const button = () => byId('load-earlier-btn');

  async function shown(earlier = 25) {
    api.readSessionTail.mockResolvedValue({ entries: [{ id: 'e1' }], before: 5, earlier });
    await showStoppedSession(stopped());
  }

  function pointer(type: string, init: { clientY?: number; button?: number } = {}) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: init.clientY ?? 0, button: init.button ?? 0 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    button().dispatchEvent(event);
    return event;
  }

  beforeEach(() => {
    button().setPointerCapture = vi.fn();
  });

  test('shows near the top of the messages with the first choice, and hides further down or with nothing earlier', async () => {
    await shown();
    expect(byId('load-earlier').hidden).toBe(false);
    expect(text('load-earlier-label')).toBe('Load 10 earlier messages');
    expect(byId('load-earlier-bubble').hidden).toBe(true);
    expect(instance(button(), HTMLButtonElement).disabled).toBe(false);
    byId('jsonlViewerBody').scrollTop = 500;
    byId('jsonlViewerBody').dispatchEvent(new Event('scroll'));
    expect(byId('load-earlier').hidden).toBe(true);
    byId('jsonlViewerBody').scrollTop = 0;
    byId('jsonlViewerBody').dispatchEvent(new Event('scroll'));
    expect(byId('load-earlier').hidden).toBe(false);
    await shown(0);
    expect(byId('load-earlier').hidden).toBe(true);
  });

  test('with one message earlier the label is singular', async () => {
    await shown(1);
    expect(text('load-earlier-label')).toBe('Load 1 earlier message');
  });

  test('while a load runs it shows even far down, says so, and is disabled', async () => {
    await shown();
    byId('jsonlViewerBody').scrollTop = 500;
    let finish: (value: SessionReadAnswer) => void = () => {};
    api.readSessionBefore.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    const loading = loadEarlierMessages(10);
    expect(byId('load-earlier').hidden).toBe(false);
    expect(text('load-earlier-label')).toBe('Loading…');
    expect(instance(button(), HTMLButtonElement).disabled).toBe(true);
    finish({ entries: [], before: 0, earlier: 0 });
    await loading;
    expect(byId('load-earlier').hidden).toBe(true);
  });

  test('a press on the button shows the bubble, and sliding up goes through the choices, down below it calls it off', async () => {
    await shown();
    pointer('pointerdown', { clientY: 200 });
    expect(button().setPointerCapture).toHaveBeenCalledWith(1);
    expect(byId('load-earlier-bubble').hidden).toBe(false);
    expect(text('load-earlier-bubble')).toBe('10');
    pointer('pointermove', { clientY: 200 - 26 });
    expect(text('load-earlier-bubble')).toBe('20');
    expect(text('load-earlier-label')).toBe('Load 20 earlier messages');
    expect(byId('load-earlier-bubble').style.transform).toBe('translate(-50%, -26px)');
    pointer('pointermove', { clientY: 200 + 50 });
    expect(text('load-earlier-bubble')).toBe('×');
    expect(text('load-earlier-label')).toBe('Release to cancel');
    expect(byId('load-earlier-bubble').style.transform).toBe('translate(-50%, 0px)');
  });

  test('letting go on a choice loads it, letting go below the button loads nothing', async () => {
    await shown();
    pointer('pointerdown', { clientY: 200 });
    pointer('pointerup', { clientY: 200 - 26 });
    await vi.waitFor(() => {
      expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 5, 20);
    });
    expect(byId('load-earlier-bubble').hidden).toBe(true);
    api.readSessionBefore.mockClear();
    await shown();
    pointer('pointerdown', { clientY: 200 });
    pointer('pointerup', { clientY: 300 });
    expect(api.readSessionBefore).not.toHaveBeenCalled();
  });

  test('a press that did not begin, a move or a release with no press, and other buttons do nothing', async () => {
    await shown();
    pointer('pointermove', { clientY: 10 });
    pointer('pointerup');
    pointer('pointerdown', { button: 2 });
    expect(button().setPointerCapture).not.toHaveBeenCalled();
    expect(byId('load-earlier-bubble').hidden).toBe(true);
    hideStoppedSession();
    pointer('pointerdown');
    expect(button().setPointerCapture).not.toHaveBeenCalled();
  });

  test('no press starts while a load runs', async () => {
    await shown();
    api.readSessionBefore.mockReturnValueOnce(new Promise(() => {}));
    void loadEarlierMessages(10);
    pointer('pointerdown');
    expect(button().setPointerCapture).not.toHaveBeenCalled();
  });

  test('a press ends when the pointer is cancelled or lost, and these with no press change nothing', async () => {
    await shown();
    for (const type of ['pointercancel', 'lostpointercapture']) {
      pointer('pointerdown');
      expect(byId('load-earlier-bubble').hidden).toBe(false);
      button().dispatchEvent(new Event(type));
      expect(byId('load-earlier-bubble').hidden).toBe(true);
      button().dispatchEvent(new Event(type));
    }
  });

  test("Enter and Space make a click with no detail, which loads the choice on show; a pointer's click does not", async () => {
    await shown();
    button().dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(api.readSessionBefore).not.toHaveBeenCalled();
    button().dispatchEvent(new MouseEvent('click', { detail: 0 }));
    await vi.waitFor(() => {
      expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 5, 10);
    });
  });

  test('a click with nothing earlier, or no session shown, loads nothing', async () => {
    await shown(0);
    button().dispatchEvent(new MouseEvent('click', { detail: 0 }));
    hideStoppedSession();
    button().dispatchEvent(new MouseEvent('click', { detail: 0 }));
    expect(api.readSessionBefore).not.toHaveBeenCalled();
  });

  test('the arrows move the choice within the choices, and Escape calls a press off', async () => {
    await shown();
    const key = (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      button().dispatchEvent(event);
      return event;
    };
    expect(key('ArrowUp').defaultPrevented).toBe(true);
    expect(text('load-earlier-label')).toBe('Load 20 earlier messages');
    key('ArrowUp');
    key('ArrowUp');
    expect(text('load-earlier-label')).toBe('Load 25 earlier messages');
    key('ArrowDown');
    expect(text('load-earlier-label')).toBe('Load 20 earlier messages');
    key('ArrowDown');
    key('ArrowDown');
    expect(text('load-earlier-label')).toBe('Load 10 earlier messages');
    expect(key('a').defaultPrevented).toBe(false);
    expect(key('Escape').defaultPrevented).toBe(false);
    pointer('pointerdown');
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(byId('load-earlier-bubble').hidden).toBe(true);
    hideStoppedSession();
    expect(key('ArrowUp').defaultPrevented).toBe(false);
  });
});
