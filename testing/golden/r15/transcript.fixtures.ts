// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the message viewer (legacy message-search.js, jsonl-viewer.js)
// and the stopped session panel (legacy stopped-session.js) are captured and
// compared with: made-up demo data and the steps to drive the page's functions
// and its elements, written once. The legacy capture
// (transcript.capture.test.ts) runs them on the classic scripts and writes the
// goldens; the TypeScript and React twin (src/renderer/views/transcript,
// src/renderer/views/stopped-session) runs the same steps and must match them.
/// <reference lib="dom" />

import type { Env, Helpers, Scenario } from './transcript-page';
import { SESSION, entry, RICH_ENTRIES, SESSION2, SEARCH_ENTRIES } from './transcript-data';
import { element, callPage } from '../read';
import { inPage, deferred } from './transcript-page';
import { need } from '../../need-value';
export { LEGACY_SCRIPTS, NOW, PAGE_STUBS, playScenario, PAGE_LEXICAL } from './transcript-page';

const sessionRow = (env: Env, id: string) => {
  const row = env.document.createElement('div');
  row.className = 'session-item';
  row.dataset.sessionId = id;
  env.document.body.appendChild(row);
  return row;
};

const typeInSearch = async (h: Helpers, text: string) => {
  await h.env.input('.message-search-bar input', text);
  await h.env.tick(100);
};

const press = (h: Helpers, key: string, init: object = {}) => h.env.keydown('.message-search-bar input', key, init);

const find = (h: Helpers, init: object = {}) => h.env.keydown('#jsonl-viewer-body', 'f', { ctrlKey: true, ...init });

const stopped = (extra: object = {}) => ({ ...SESSION, ...extra });

/** A tail of `n` plain entries, with `earlier` more before them. */
const tail = (n: number, earlier: number, before = 7) => ({
  entries: Array.from({ length: n }, (_, i) => entry(i % 2 ? 'assistant' : 'user', `Message ${i + 1}`)),
  before,
  earlier,
});

export const SCENARIOS: Record<string, () => Scenario> = {
  // --- The viewer ---

  'transcript-rich': () => ({
    results: { readSessionJsonl: { entries: RICH_ENTRIES } },
    async run(h) {
      const { env } = h;
      sessionRow(env, 's1');
      sessionRow(env, 's2').classList.add('active');
      await h.call('showJsonlViewer', SESSION);
      h.snap('shown');
      await env.click('.jsonl-toggle');
      h.snap('first toggle opened');
      await env.click('.jsonl-toggle');
      h.snap('first toggle closed');
      const thinking = element(env.document.querySelectorAll('.jsonl-toggle')[1]);
      await env.click(thinking);
      await env.click('.jsonl-clickable-img');
      h.snap('image opened');
      await env.click('.jsonl-screenshot-fullscreen');
      h.snap('overlay closed');
      await env.click('.jsonl-tool-content .jsonl-tool-screenshot');
      h.snap('result image opened');
      await env.click('.jsonl-screenshot-fullscreen');
      h.record('scroll', { top: body(env).scrollTop });
      h.record('state', {
        request: h.global('jsonlSearch'),
        entries: [...body(env).children].length,
        title: element(env.document.getElementById('jsonl-viewer-title')).textContent,
        id: element(env.document.getElementById('jsonl-viewer-session-id')).textContent,
      });
    },
  }),

  'transcript-no-marked': () => ({
    results: { readSessionJsonl: { entries: [entry('assistant', [{ type: 'text', text: 'Some **bold** and `code` and <tags> here\n```js\nlet a = 1;\n```\nend' }])] } },
    async run(h) {
      inPage(h.env, 'delete window.marked');
      await h.call('showJsonlViewer', SESSION2);
      h.snap('shown');
      h.record('text', {
        fallback: h.env.window.renderJsonlText ? callPage(h.env.window, 'renderJsonlText', 'a **b** `c` <d>') : null,
      });
    },
  }),

  'transcript-empty-and-errors': () => ({
    results: {},
    async run(h) {
      const { env } = h;
      h.answer('readSessionJsonl', { entries: [] });
      await h.call('showJsonlViewer', SESSION);
      h.snap('no entries');
      h.answer('readSessionJsonl', { entries: [{ type: 'summary' }, { type: 'progress', data: { type: 'hook_progress' } }] });
      await h.call('showJsonlViewer', SESSION);
      h.snap('nothing to show');
      h.answer('readSessionJsonl', {});
      await h.call('showJsonlViewer', SESSION);
      h.snap('no entries key');
      h.answer('readSessionJsonl', { error: 'Cannot read <this>' });
      await h.call('showJsonlViewer', SESSION);
      h.snap('error');
      h.answer('readSessionJsonl', () => Promise.reject(new Error('IPC failed')));
      await h.call('showJsonlViewer', SESSION2);
      h.snap('thrown');
      await env.settle();
    },
  }),

  'transcript-requests': () => ({
    async run(h) {
      const { env } = h;
      const first = deferred();
      const second = deferred();
      const replies = [first, second];
      h.answer('readSessionJsonl', () => need(replies.shift()).promise);
      const a = h.start('showJsonlViewer', SESSION);
      h.snap('first loading');
      const b = h.start('showJsonlViewer', SESSION2);
      h.snap('second loading');
      first.resolve({ error: 'stale reply' });
      await a;
      h.snap('stale ignored');
      inPage(env, "document.getElementById('jsonl-viewer').style.display = 'none'; activeSessionId = 'terminal'");
      second.resolve({ error: 'reply after leaving' });
      await b;
      h.snap('left before the reply');
      const third = h.call('openJsonlViewer', SESSION);
      await third;
      h.record('current', [h.env.window.isJsonlViewCurrent ? callPage(h.env.window, 'isJsonlViewCurrent', 99, SESSION) : null]);
      h.snap('opened by itself');
    },
  }),

  'transcript-search': () => ({
    results: { readSessionJsonl: { entries: SEARCH_ENTRIES } },
    async run(h) {
      const { env } = h;
      await h.call('showJsonlViewer', SESSION);
      h.snap('shown');
      // Other keys and a hidden viewer do nothing.
      await env.keydown('#jsonl-viewer-body', 'f');
      await env.keydown('#jsonl-viewer-body', 'f', { ctrlKey: true, shiftKey: true });
      await env.keydown('#jsonl-viewer-body', 'f', { ctrlKey: true, altKey: true });
      await env.keydown('#jsonl-viewer-body', 'g', { ctrlKey: true });
      h.snap('ignored keys', { bar: !!env.document.querySelector('.message-search-bar') });
      await find(h);
      h.snap('bar open');
      await typeInSearch(h, 'retry');
      h.snap('retry searched');
      await press(h, 'Enter');
      h.snap('next');
      await press(h, 'Enter');
      await press(h, 'Enter');
      h.snap('third');
      await press(h, 'Enter', { shiftKey: true });
      h.snap('previous');
      await env.click('.terminal-search-next');
      await env.click('.terminal-search-next');
      await env.click('.terminal-search-next');
      await env.click('.terminal-search-next');
      h.snap('wrapped forward');
      await env.click('.terminal-search-prev');
      h.snap('wrapped back');
      await typeInSearch(h, 'zzz');
      h.snap('no result');
      await typeInSearch(h, 'THE');
      h.snap('case insensitive');
      await env.input('.message-search-bar input', 'r');
      await press(h, 'Enter');
      h.snap('enter before the timer');
      await env.tick(100);
      await typeInSearch(h, 'a.b(c');
      h.snap('regex characters');
      await press(h, 'Escape');
      h.snap('closed by escape');
      await find(h);
      h.snap('reopened');
      await env.click('.terminal-search-close');
      h.snap('closed by the button');
      await find(h);
      await typeInSearch(h, 'retry');
      // The viewer shows another one: the search closes, without taking focus.
      await h.call('showJsonlViewer', SESSION2);
      h.snap('another session');
      await find(h);
      await typeInSearch(h, 'retry');
      h.snap('search again');
      inPage(env, "document.getElementById('jsonl-viewer').style.display = 'none'");
      await find(h);
      h.snap('hidden viewer');
    },
  }),

  'transcript-search-selection': () => ({
    results: { readSessionJsonl: { entries: SEARCH_ENTRIES } },
    async run(h) {
      const { env } = h;
      await h.call('showJsonlViewer', SESSION);
      const text = element(env.document.querySelector('.jsonl-text strong'));
      const range = env.document.createRange();
      range.selectNodeContents(text);
      const selection = need(env.window.getSelection());
      selection.removeAllRanges();
      selection.addRange(range);
      await find(h);
      h.snap('selection searched');
      await press(h, 'Escape');
      selection.removeAllRanges();
      await find(h);
      h.snap('no selection');
      // The same keys inside a viewer panel beside the messages keep their own find.
      const panel = env.document.createElement('div');
      panel.className = 'viewer-panel-editor';
      const input = env.document.createElement('input');
      panel.appendChild(input);
      env.document.body.appendChild(panel);
      await press(h, 'Escape');
      await env.keydown(input, 'f', { ctrlKey: true });
      h.snap('editor keeps its find', { bar: element(env.document.querySelector('.message-search-bar')).style.display });
    },
  }),

  // --- A session that is not running ---

  'stopped-select-stopped': () => ({
    results: { getActiveSessions: [], readSessionTail: tail(3, 0, 0) },
    async run(h) {
      await h.call('selectSession', stopped());
      h.snap('shown');
      h.record('shown', { shown: h.env.window.stoppedSessionShown ? callPage(h.env.window, 'stoppedSessionShown', 's1') : null });
    },
  }),

  'stopped-select-running': () => ({
    results: { getActiveSessions: ['s1'], readSessionTail: tail(2, 0, 0) },
    async run(h) {
      await h.call('selectSession', stopped());
      h.snap('asked main, running');
      inPage(h.env, "openSessions.set('s2', { closed: false })");
      await h.call('selectSession', stopped({ sessionId: 's2' }));
      h.snap('terminal here');
      inPage(h.env, "openSessions.set('s3', { closed: true })");
      await h.call('selectSession', stopped({ sessionId: 's3' }));
      h.snap('closed terminal, main says no');
      await h.call('selectSession', stopped({ type: 'terminal', sessionId: 't1' }));
      h.snap('terminal session');
      await h.call('selectSession', stopped({ archived: 1, sessionId: 's4' }));
      h.snap('archived');
    },
  }),

  'stopped-select-api-fails': () => ({
    results: { getActiveSessions: () => Promise.reject(new Error('no main')), readSessionTail: tail(2, 0, 0) },
    async run(h) {
      inPage(h.env, "activePtyIds.add('s1')");
      await h.call('selectSession', stopped());
      h.snap('live by the ids');
      await h.call('selectSession', stopped({ sessionId: 's2' }));
      h.snap('not live');
    },
  }),

  'stopped-select-race': () => ({
    async run(h) {
      const answer = deferred();
      h.answer('getActiveSessions', () => answer.promise);
      h.answer('readSessionTail', tail(2, 0, 0));
      const first = h.start('selectSession', stopped());
      const second = h.start('selectSession', stopped({ sessionId: 's2' }));
      answer.resolve([]);
      await first;
      await second;
      h.snap('last one wins');
    },
  }),

  'stopped-tail': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionJsonl', { entries: [entry('user', 'whole')] });
      h.answer('readSessionTail', { error: 'Session not found in cache' });
      await h.call('selectSession', stopped());
      h.snap('never wrote its transcript');
      h.answer('readSessionTail', { error: 'Disk <full>' });
      await h.call('selectSession', stopped());
      h.snap('error');
      h.answer('readSessionTail', () => Promise.reject(new Error('thrown')));
      await h.call('selectSession', stopped());
      h.snap('thrown');
      h.answer('readSessionTail', { entries: [] });
      await h.call('selectSession', stopped());
      h.snap('empty');
      const slow = deferred();
      h.answer('readSessionTail', () => slow.promise);
      const first = h.start('selectSession', stopped());
      await env.settle();
      h.snap('loading');
      await h.call('showJsonlViewer', stopped({ sessionId: 's2' }));
      slow.resolve(tail(2, 0, 0));
      await first;
      h.snap('dropped');
    },
  }),

  'stopped-resume': () => ({
    results: { getActiveSessions: [], readSessionTail: tail(2, 0, 0) },
    async run(h) {
      const { env } = h;
      await h.call('selectSession', stopped());
      await env.click('#stopped-resume');
      h.snap('resumed');
      inPage(env, '__openResult = { error: "Could not start <it>" }');
      await h.call('selectSession', stopped());
      await env.click('#stopped-resume');
      h.snap('main said no');
      inPage(env, '__openResult = undefined; __openThrows = true');
      await h.call('selectSession', stopped());
      await env.click('#stopped-resume');
      h.snap('threw');
      inPage(env, '__openThrows = false');
      await h.call('selectSession', stopped({ archived: 1 }));
      h.snap('archived');
      await env.click('#stopped-resume');
      h.snap('unarchived and resumed');
      inPage(env, '__unarchiveOk = false');
      await h.call('selectSession', stopped({ archived: 1 }));
      await env.click('#stopped-resume');
      h.snap('unarchive failed');
      inPage(env, '__unarchiveOk = true');
      await h.call('selectSession', stopped());
      await env.click('#stopped-options');
      h.snap('with options');
      await env.click('#stopped-fork');
      h.snap('fork');
      await h.call('selectSession', stopped({ runtime: 'opencode' }));
      h.snap('no fork for it');
      h.record('shown', { s1: h.env.window.stoppedSessionShown ? callPage(h.env.window, 'stoppedSessionShown', 's1') : null });
    },
  }),

  'stopped-running-sync': () => ({
    results: { getActiveSessions: [], readSessionTail: tail(2, 0, 0) },
    async run(h) {
      const { env } = h;
      await h.call('selectSession', stopped());
      inPage(env, "activePtyIds.add('s1')");
      await h.call('syncStoppedSession');
      h.snap('running elsewhere');
      await env.click('#stopped-resume');
      h.snap('open');
      inPage(env, "activePtyIds.delete('s1'); sessionMap.set('s1', { sessionId: 's1', archived: 1, runtime: 'claude' })");
      await h.call('syncStoppedSession');
      h.snap('renamed and archived in the lists');
      await h.call('hideStoppedSession');
      h.snap('hidden');
      await h.call('syncStoppedSession');
      h.snap('sync with none');
      inPage(env, "openSessions.set('s1', { closed: false })");
      h.record('shown while it runs', { s1: callPage(h.env.window, 'stoppedSessionShown', 's1') });
      inPage(env, "openSessions.set('s1', { closed: true })");
      h.record('shown when it ended', { s1: callPage(h.env.window, 'stoppedSessionShown', 's1') });
    },
  }),

  'stopped-earlier': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionTail', tail(3, 25, 12));
      h.answer('readSessionBefore', (_id: string, before: number, count: number) =>
        Promise.resolve({
          entries: Array.from({ length: Math.min(count, before) }, (_, i) => entry('user', `Earlier ${before - i}`)).reverse(),
          before: Math.max(0, before - count),
          earlier: Math.max(0, before - count),
        }),
      );
      await h.call('selectSession', stopped());
      h.snap('first look');
      // A keyboard click, and one a pointer made (it loads on release).
      await env.dispatch('#load-earlier-btn', 'click', { detail: 1 }, 'MouseEvent');
      h.snap('pointer click does nothing');
      await env.click('#load-earlier-btn');
      h.snap('keyboard click loads 10');
      await env.keydown('#load-earlier-btn', 'ArrowUp');
      h.snap('arrow up');
      await env.keydown('#load-earlier-btn', 'ArrowUp');
      await env.keydown('#load-earlier-btn', 'ArrowDown');
      await env.keydown('#load-earlier-btn', 'ArrowDown');
      await env.keydown('#load-earlier-btn', 'ArrowDown');
      h.snap('arrows within the choices');
      await env.keydown('#load-earlier-btn', 'Escape');
      await env.keydown('#load-earlier-btn', 'a');
      h.snap('other keys');
      // A press, slid up.
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      h.snap('pressed');
      await env.dispatch('#load-earlier-btn', 'pointermove', { clientY: 240 }, 'MouseEvent');
      h.snap('slid up');
      await env.dispatch('#load-earlier-btn', 'pointermove', { clientY: 20 }, 'MouseEvent');
      h.snap('slid far up');
      await env.dispatch('#load-earlier-btn', 'pointerup', { clientY: 20 }, 'MouseEvent');
      h.snap('released');
      // A press cancelled.
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      await env.dispatch('#load-earlier-btn', 'pointercancel', {}, 'Event');
      h.snap('cancelled');
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      await env.keydown('#load-earlier-btn', 'Escape');
      h.snap('escaped');
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 2, clientY: 300 }, 'MouseEvent');
      h.snap('right button');
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      await env.dispatch('#load-earlier-btn', 'lostpointercapture', {}, 'Event');
      h.snap('lost the capture');
      // Scrolling away hides the button.
      inPage(env, 'jsonlViewerBody.scrollTop = 500');
      await env.dispatch('#jsonl-viewer-body', 'scroll', {}, 'Event');
      h.snap('scrolled down');
      inPage(env, 'jsonlViewerBody.scrollTop = 20');
      await env.dispatch('#jsonl-viewer-body', 'scroll', {}, 'Event');
      h.snap('scrolled up');
      await h.call('loadEarlierMessages', 100);
      h.snap('all of it');
      await h.call('loadEarlierMessages', 10);
      h.snap('nothing earlier');
    },
  }),

  'stopped-earlier-errors': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionTail', tail(2, 5, 5));
      await h.call('selectSession', stopped());
      h.answer('readSessionBefore', { error: 'Cannot <read>' });
      await env.click('#load-earlier-btn');
      h.snap('error');
      h.answer('readSessionBefore', () => Promise.reject(new Error('IPC gone')));
      await env.click('#load-earlier-btn');
      h.snap('thrown');
      const slow = deferred();
      h.answer('readSessionBefore', () => slow.promise);
      const loading = h.start('loadEarlierMessages', 10);
      await env.settle();
      h.snap('loading');
      const again = h.start('loadEarlierMessages', 10);
      await again;
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      h.snap('press ignored while loading');
      await h.call('selectSession', stopped({ sessionId: 's2' }));
      slow.resolve({ entries: [entry('user', 'late')], before: 0, earlier: 0 });
      await loading;
      h.snap('dropped');
    },
  }),

  'stopped-view-messages': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionTail', tail(2, 4, 4));
      h.answer('readSessionJsonl', { entries: [entry('user', 'the whole thing')] });
      await h.call('selectSession', stopped());
      await h.call('showJsonlViewer', stopped({ sessionId: 's2' }));
      h.snap('whole conversation, no bar');
      inPage(env, 'jsonlViewerBody.scrollTop = 0');
      await env.dispatch('#jsonl-viewer-body', 'scroll', {}, 'Event');
      h.snap('its scrolling does not bring the button back');
    },
  }),
};

function body(env: Env): HTMLElement {
  return element(env.document.getElementById('jsonl-viewer-body'));
}
