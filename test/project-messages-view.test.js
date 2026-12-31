// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { transcriptScript } = require('../testing/transcript-classic');
const { rendererScript } = require('../testing/renderer-classic');
const { setInnerHtml } = require('../testing/test-dom.ts');

test('message search handles platform find shortcuts only while the viewer is visible', () => {
  for (const platform of ['MacIntel', 'Win32', 'Linux x86_64']) {
    let listener,
      opened = 0,
      visible = true,
      prevented = 0;
    const context = vm.createContext({
      document: {
        addEventListener: (_name, fn) => {
          listener = fn;
        },
      },
      navigator: { platform },
      jsonlViewer: { getClientRects: () => (visible ? [{}] : []) },
      jsonlViewerBody: {},
    });
    context.window = context;
    // The viewer binds the shortcut when its page globals are published; the search it makes is a stand-in.
    vm.runInContext(transcriptScript({ install: ['installTranscript'] }), context);
    // The viewer's own search maker, replaced through its test seam (R23: it was looked up as the page global).
    context.__axTranscriptModules.default.viewerSeams.createSearch = () => ({ open: () => opened++ });
    const event = { key: 'f', metaKey: platform === 'MacIntel', ctrlKey: platform !== 'MacIntel', preventDefault: () => prevented++, stopImmediatePropagation() {} };
    listener(event);
    assert.equal(opened, 1, platform);
    assert.equal(prevented, 1);
    listener({ ...event, altKey: true });
    listener({ ...event, metaKey: false, ctrlKey: false });
    visible = false;
    listener(event);
    assert.equal(opened, 1, 'other shortcuts and hidden viewers are ignored');
  }
});

test('messages open beside the project list before loading and ignore replies after navigation', async () => {
  // onMessagesShown is TypeScript now (R20b, views/project-page/routing.ts): the classic script that stands for the deleted one.
  const projects = rendererScript({ modules: ['views/project-page/routing'], names: ['onMessagesShown'] });
  const entered = [];
  const requests = [];
  const element = () => ({ style: {}, textContent: '', innerHTML: '' });
  const context = vm.createContext({
    document: { querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
    activeTab: 'projects',
    activeSessionId: null,
    jsonlSearch: null,
    placeholder: element(),
    terminalArea: element(),
    jsonlViewer: element(),
    jsonlViewerTitle: element(),
    jsonlViewerSessionId: element(),
    jsonlViewerBody: element(),
    hideAllViewers() {},
    setActiveSession(id) {
      context.activeSessionId = id;
    },
    projectForSession: () => ({ project: { id: 'project-1' } }),
    enterWorking: (project, session) => entered.push([project.id, session.sessionId]),
    api: { readSessionJsonl: () => new Promise((resolve) => requests.push(resolve)) },
  });
  context.window = context;
  vm.runInContext(projects, context);
  vm.runInContext(transcriptScript({ install: ['installTranscript'] }), context);
  // The viewer's one-line messages are React; here, text in the stand-in (its test seam, R23: was setJsonlBodyMessage).
  context.__axTranscriptModules.default.viewerSeams.setBodyMessage = (text) => {
    setInnerHtml(context.jsonlViewerBody, `<div class="plans-empty">${text}</div>`);
  };
  const first = context.showJsonlViewer({ sessionId: 'first' });
  assert.deepEqual(entered, [['project-1', 'first']]);
  assert.equal(context.jsonlViewer.style.display, 'flex');
  assert.equal(context.terminalArea.style.display, 'none');
  const second = context.showJsonlViewer({ sessionId: 'second' });
  requests[0]({ error: 'stale reply' });
  await first;
  assert.equal(context.jsonlViewerBody.innerHTML.includes('stale reply'), false);
  context.jsonlViewer.style.display = 'none';
  context.activeSessionId = 'terminal';
  requests[1]({ error: 'reply after leaving' });
  await second;
  assert.equal(context.jsonlViewer.style.display, 'none');
  assert.equal(context.jsonlViewerBody.innerHTML.includes('reply after leaving'), false);
});
