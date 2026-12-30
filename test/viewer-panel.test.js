// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/viewer-panel-rig');

/** The children of an element, as an array. */
const kids = (element) => [...element.children];

/** Click an element and let what the click started (an async handler) finish. */
async function click(element) {
  element.click();
  await new Promise((resolve) => setImmediate(resolve));
}

test('the toolbar opens the shown file in its default app and reports failures', async () => {
  const { panel, toolbar, api, alerts } = setup();
  const calls = [];
  api.openFileExternally = async (...args) => {
    calls.push(args);
    return { ok: true };
  };
  await click(toolbar.openExternalBtn);
  assert.deepEqual(calls, []);
  panel.open('Code', '/app.js', 'const a = 1;');
  await click(toolbar.openExternalBtn);
  assert.deepEqual(calls, [['/app.js', null]]);
  api.openFileExternally = async () => ({ ok: false, error: 'No default application' });
  await click(toolbar.openExternalBtn);
  assert.deepEqual(alerts, ['No default application']);
});

test('media previews cannot save binary files and switching files restores editing', async () => {
  const { panel, toolbar, media, revoked, saved } = setup();
  panel.open('Code', '/app.js', 'const original = true;');
  const oldEditor = panel.editorView;
  panel.open('Image', '/image.png', undefined, media);
  assert.equal(oldEditor.destroyed, true);
  assert.equal(panel.editorView, null);
  assert.equal(toolbar.saveBtn.style.display, 'none');
  assert.equal(toolbar.copyContentBtn.style.display, 'none');
  await panel._save();
  assert.equal(saved(), 0);
  assert.equal(panel.previewEl.children[0].src, 'blob:1');
  panel.open('Text', '/notes.txt', 'New content');
  assert.equal(panel.getContent(), 'New content');
  assert.equal(toolbar.saveBtn.style.display, '');
  assert.equal(panel.editorEl.style.display, '');
  assert.deepEqual(revoked, ['blob:1']);
});

test('media reloads replace and release object URLs; destroy releases the last preview', async () => {
  const { panel, media, api, revoked } = setup();
  panel.open('Image', '/image.png', undefined, media);
  api.readFileForPanel = async () => ({ ok: true, ...media, base64: 'AwQF' });
  await panel._reloadFromDisk();
  assert.equal(panel.previewEl.children[0].src, 'blob:2');
  assert.deepEqual(revoked, ['blob:1']);
  panel.destroy();
  assert.deepEqual(revoked, ['blob:1', 'blob:2']);
  assert.equal(panel.filePath, '');
});

test('a delayed reload cannot replace a newly selected file or revive a destroyed preview', async () => {
  const { panel, api, media } = setup();
  let resolve;
  api.readFileForPanel = () =>
    new Promise((done) => {
      resolve = done;
    });
  panel.open('Image', '/image.png', undefined, media);
  const pending = panel._reloadFromDisk();
  panel.open('Code', '/app.js', 'keep this');
  resolve({ ok: true, ...media });
  await pending;
  assert.equal(panel.filePath, '/app.js');
  assert.equal(panel.getContent(), 'keep this');
  const second = panel._reloadFromDisk();
  panel.destroy();
  resolve({ ok: true, content: 'stale' });
  await second;
  assert.equal(panel.editorView, null);
  assert.equal(panel.filePath, '');
});

test('renaming an open file preserves edits, updates saves and ignores a stale reload', async () => {
  const { panel, api, saved } = setup();
  panel.open('Draft', '/notes.md', 'unsaved edits');
  const requests = [];
  api.readFileForPanel = () => new Promise((resolve) => requests.push(resolve));
  const stale = panel._reloadFromDisk();
  const rename = panel.relocate('Renamed', '/renamed.md');
  requests[0]({ ok: true, content: 'stale disk content' });
  await stale;
  requests[1]({ ok: true, content: 'disk content' });
  await rename;
  assert.equal(panel.filePath, '/renamed.md');
  assert.equal(panel.getContent(), 'unsaved edits');
  assert.equal(panel._watchedPath, '/renamed.md');
  panel.toolbar.flashSave = () => {};
  await panel._save();
  assert.equal(saved(), 1);
});

test('renaming to a media extension cannot discard an editable buffer', async () => {
  const { panel, api, media } = setup();
  panel.open('Text', '/notes.txt', 'unsaved text');
  api.readFileForPanel = async () => ({ ok: true, ...media });
  await panel.relocate('Image', '/notes.png');
  assert.equal(panel.filePath, '/notes.png');
  assert.equal(panel.getContent(), 'unsaved text');
  assert.equal(panel.previewType, 'text');
});

test('a rename reply cannot revive a closed editor', async () => {
  const { panel, api } = setup();
  panel.open('Text', '/notes.txt', 'text');
  let resolve;
  api.readFileForPanel = () =>
    new Promise((done) => {
      resolve = done;
    });
  const rename = panel.relocate('Renamed', '/renamed.txt');
  panel.destroy();
  resolve({ ok: true, content: 'late reply' });
  await rename;
  assert.equal(panel.filePath, '');
  assert.equal(panel.editorView, null);
});

test('PowerPoint is read-only and transfers bytes only to an isolated preview frame', async () => {
  const { panel, toolbar, saved, revoked, window } = setup();
  panel.open('Deck', '/slides.pptx', undefined, { previewType: 'pptx', previewUrl: 'axiboard-preview://test/pptx-preview.html', base64: 'AAEC' });
  const frame = panel.previewEl.children[0];
  assert.equal(frame.src, 'axiboard-preview://test/pptx-preview.html');
  assert.equal(frame.getAttribute('sandbox'), 'allow-scripts');
  assert.equal(frame.title, 'PowerPoint preview: slides.pptx');
  assert.equal(panel.editorView, null);
  assert.equal(toolbar.saveBtn.style.display, 'none');
  await panel._save();
  assert.equal(saved(), 0);
  const messages = [];
  Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (...args) => messages.push(args) }, configurable: true });
  frame.dispatchEvent(new window.Event('load'));
  assert.equal(messages[0][0].type, 'axiboard-pptx');
  assert.deepEqual([...new Uint8Array(messages[0][0].buffer)], [0, 1, 2]);
  assert.equal(messages[0][2][0], messages[0][0].buffer);
  panel.open('Text', '/notes.txt', 'Editable');
  assert.equal(panel.getContent(), 'Editable');
  assert.equal(toolbar.saveBtn.style.display, '');
  assert.equal(panel.previewEl.children.length, 0);
  assert.deepEqual(revoked, [], 'PPTX frames own their media URLs');
});

test('PowerPoint reload and rename replace the frame, and stale reloads cannot revive it', async () => {
  const { panel, api } = setup();
  const deck = { ok: true, previewType: 'pptx', previewUrl: 'axiboard-preview://test/pptx-preview.html', base64: 'AAEC' };
  panel.open('Deck', '/slides.pptx', undefined, deck);
  const original = panel.previewEl.children[0];
  api.readFileForPanel = async () => deck;
  await panel._reloadFromDisk();
  assert.notEqual(panel.previewEl.children[0], original);
  await panel.relocate('Renamed', '/renamed.pptx');
  assert.equal(panel.previewEl.children[0].title, 'PowerPoint preview: renamed.pptx');
  let resolve;
  api.readFileForPanel = () =>
    new Promise((done) => {
      resolve = done;
    });
  const pending = panel._reloadFromDisk();
  panel.destroy();
  resolve(deck);
  await pending;
  assert.equal(panel.previewEl.children.length, 0);
  assert.equal(panel._presentationBytes, null);
});

test('a delayed PowerPoint frame load is ignored after switching files', () => {
  const { panel, window } = setup();
  panel.open('Deck', '/slides.pptx', undefined, { previewType: 'pptx', previewUrl: 'axiboard-preview://test/pptx-preview.html', base64: 'AAEC' });
  const frame = panel.previewEl.children[0];
  Object.defineProperty(frame, 'contentWindow', {
    value: {
      postMessage() {
        assert.fail('Stale preview must not receive data');
      },
    },
    configurable: true,
  });
  panel.open('Text', '/notes.txt', 'Keep this');
  frame.dispatchEvent(new window.Event('load'));
  assert.equal(panel.getContent(), 'Keep this');
});

test('JSON opens as a tree that keeps what the user closed across a reload, and can go back to editing', async () => {
  const { panel, toolbar, api, window } = setup();
  panel.open('Config', '/config.json', '{"name": "app", "scripts": {"build": "x"}, "empty": []}');
  assert.equal(toolbar.previewBtn.style.display, '');
  assert.equal(panel.previewMode, true);
  assert.equal(panel.previewEl.className, 'json-reader');
  assert.equal(panel.editorEl.style.display, 'none');
  const tree = panel.previewEl.children[0];
  assert.equal(tree.open, true);
  const rows = tree.children[1].children;
  assert.deepEqual(
    kids(rows[0]).map((c) => c.textContent),
    ['"name"', ': ', '"app"'],
  );
  const scripts = rows[1];
  assert.equal(scripts.open, true, 'a small top level opens its containers');
  assert.equal(kids(scripts.children[0]).at(-1).textContent, '1 key');
  assert.deepEqual(
    kids(rows[2]).map((c) => c.textContent),
    ['"empty"', ': ', '[]'],
  );

  scripts.open = false;
  scripts.dispatchEvent(new window.Event('toggle'));
  api.readFileForPanel = async () => ({ ok: true, content: '{"name": "app", "scripts": {"build": "y", "test": "z"}, "empty": []}' });
  await panel._reloadFromDisk();
  const reloaded = panel.previewEl.children[0].children[1].children[1];
  assert.equal(reloaded.open, false, 'a node the user closed stays closed');
  assert.equal(reloaded.children[1].children.length, 0, 'closed nodes build no rows');
  assert.equal(kids(reloaded.children[0]).at(-1).textContent, '2 keys');

  panel._togglePreview();
  assert.equal(panel.previewMode, false);
  assert.equal(panel.editorEl.style.display, '');
  assert.equal(panel.previewEl.children.length, 0);
  panel.open('Text', '/notes.txt', 'plain');
  assert.equal(toolbar.previewBtn.style.display, 'none');
});

test('a broken JSON file says where it breaks, and its button jumps there in the editor', () => {
  const { panel } = setup();
  panel.open('Broken', '/bad.json', '{\n  "a": }');
  const error = panel.previewEl.children[0];
  assert.equal(error.className, 'json-reader-error');
  assert.match(error.children[0].textContent, /line 2, column 8/);
  const moves = [];
  panel.goToLocation = (line, column) => moves.push([line, column]);
  error.children[1].click();
  assert.deepEqual(moves, [[2, 8]]);
});

test('a .jsonc file with comments and a trailing comma reads as a tree, not an error', () => {
  const { panel } = setup();
  panel.open('Settings', '/settings.jsonc', '// editor settings\n{"tabSize": 2,}');
  assert.equal(panel.previewEl.children[0].className, 'json-reader-node');
});

test('the reveal button shows the open file in the file manager, including media previews', () => {
  const { panel, toolbar, media, revealed } = setup();
  panel.open('Plan', '/Users/me/.claude/plans/plan.md', '# plan');
  assert.equal(toolbar.revealBtn.style.display, '');
  toolbar.revealBtn.click();
  panel.open('Image', '/project/image.png', undefined, media);
  assert.equal(toolbar.revealBtn.style.display, '');
  toolbar.revealBtn.click();
  assert.deepEqual(revealed, ['/Users/me/.claude/plans/plan.md', '/project/image.png']);
  panel.destroy();
  toolbar.revealBtn.click();
  panel.open('Untitled', '', '');
  assert.equal(toolbar.revealBtn.style.display, 'none');
  assert.equal(revealed.length, 2);
});

test('the share button hands the shown file to the share menu, media included, and reports failures', async () => {
  const { panel, toolbar, api, media, alerts } = setup();
  const calls = [];
  api.shareFile = async (...args) => {
    calls.push(args);
    return { ok: true };
  };
  await click(toolbar.shareBtn);
  assert.deepEqual(calls, []);
  panel.open('Plan', '/Users/me/plan.md', '# plan');
  assert.equal(toolbar.shareBtn.style.display, '');
  await click(toolbar.shareBtn);
  panel.open('Image', '/Users/me/shot.png', undefined, media);
  assert.equal(toolbar.shareBtn.style.display, '');
  await click(toolbar.shareBtn);
  assert.deepEqual(calls, [['/Users/me/plan.md'], ['/Users/me/shot.png']]);
  api.shareFile = async () => ({ ok: false, error: 'The file does not exist' });
  await click(toolbar.shareBtn);
  assert.deepEqual(alerts, ['The file does not exist']);
  panel.open('Nothing', '', '');
  assert.equal(toolbar.shareBtn.style.display, 'none');
});

test('A− and A+ size the text one pixel a step, within bounds, remembered for every editor', async () => {
  const { panel, toolbar, stored, context, document } = setup();
  panel.open('Notes', '/notes.md', '# Notes');
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '0');
  await click(toolbar.fontLargerBtn);
  await click(toolbar.fontLargerBtn);
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '2');
  assert.equal(stored.get('viewerFontStep'), '2');
  assert.ok(panel.editorView.measured >= 2);
  for (let i = 0; i < 30; i++) await click(toolbar.fontSmallerBtn);
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '-4');
  assert.equal(toolbar.fontSmallerBtn.disabled, true);
  assert.equal(toolbar.fontLargerBtn.disabled, false);
  // Another editor opened later starts at the size chosen.
  const other = new context.window.ViewerPanel(document.createElement('div'), { language: 'auto' });
  assert.equal(other.container.style.getPropertyValue('--viewer-font-step'), '-4');
});

test('Ctrl + wheel over the editor or the Markdown preview sizes the text, a plain wheel scrolls', () => {
  const { panel, stored, context, window } = setup();
  context.window.marked = { parse: (text) => text };
  panel.open('Notes', '/notes.md', '# Notes');
  let time = 1000;
  const wheel = (target, fields) => {
    const event = new window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120, deltaMode: 0, ...fields });
    time += 1000;
    Object.defineProperty(event, 'timeStamp', { value: time });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  // The test runs as a Mac: Cmd zooms too.
  assert.equal(wheel(panel.editorEl, { ctrlKey: true }), true);
  assert.equal(wheel(panel.editorEl, { metaKey: true }), true);
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '2');
  assert.equal(wheel(panel.editorEl, {}), false);
  panel._togglePreview();
  assert.equal(wheel(panel.previewEl, { ctrlKey: true, deltaY: 120 }), true);
  assert.equal(wheel(panel.previewEl, {}), false);
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '1');
  assert.equal(stored.get('viewerFontStep'), '1');
  // An image takes the zoom wheel to zoom itself: the text size stays.
  panel.open('Image', '/image.png', undefined, { previewType: 'image', mimeType: 'image/png', base64: 'AAEC' });
  assert.equal(wheel(panel.previewEl, { ctrlKey: true }), true);
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '1');
  // A preview that does not follow the text size keeps its wheel.
  panel.open('Paper', '/paper.pdf', undefined, { previewType: 'pdf', mimeType: 'application/pdf', base64: 'AAEC' });
  assert.equal(wheel(panel.previewEl, { ctrlKey: true }), false);
  assert.equal(panel.container.style.getPropertyValue('--viewer-font-step'), '1');
});

test('the Markdown preview stays where it is read when the text changes size', async () => {
  const { panel, toolbar, context } = setup();
  context.window.marked = { parse: (text) => text };
  panel.open('Notes', '/notes.md', '# Notes');
  panel._togglePreview();
  const view = panel.previewEl;
  const step = () => Number(panel.container.style.getPropertyValue('--viewer-font-step'));
  // Two blocks, 100 pixels high each and 50 more at each step of the text.
  const block = (index) => ({
    getBoundingClientRect() {
      const height = 100 + 50 * step();
      const top = index * height - view.scrollTop;
      return { top, height, bottom: top + height };
    },
  });
  view.getBoundingClientRect = () => ({ top: 0 });
  // (jsdom has no layout: the scroll position is a plain number, the children these two blocks.)
  Object.defineProperty(view, 'children', { value: [block(0), block(1)], configurable: true });
  Object.defineProperty(view, 'scrollTop', { value: 0, writable: true, configurable: true });
  // A quarter of the second block is above the view.
  view.scrollTop = 125;
  await click(toolbar.fontLargerBtn);
  await click(toolbar.fontLargerBtn);
  assert.equal(view.scrollTop, 250);
  // At the top it stays at the top.
  view.scrollTop = 0;
  await click(toolbar.fontSmallerBtn);
  assert.equal(view.scrollTop, 0);
});

test('with autosave an edit is saved once the typing stops, quietly, and never a loaded text', async () => {
  const { panel, toolbar, writes } = setup({ autosaveMs: 5 });
  panel.open('Note', '/note.md', '# Note');
  assert.equal(panel.isDirty(), false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(writes, []);
  panel.editorView.dispatch({ changes: { from: 0, to: 6, insert: '# Note\nfirst' } });
  panel.editorView.dispatch({ changes: { from: 0, to: 12, insert: '# Note\nfirst line' } });
  assert.equal(panel.isDirty(), true);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(writes, [['/note.md', '# Note\nfirst line']]);
  assert.equal(panel.isDirty(), false);
  assert.equal(toolbar.flashes, undefined);
});

test('flush writes what is not saved yet at once, and nothing when it is saved', async () => {
  const { panel, writes } = setup({ autosaveMs: 60_000 });
  panel.open('Note', '/note.md', 'a');
  await panel.flush();
  assert.deepEqual(writes, []);
  panel.editorView.dispatch({ changes: { from: 0, to: 1, insert: 'ab' } });
  await panel.flush();
  assert.deepEqual(writes, [['/note.md', 'ab']]);
});

test('without autosave an edit waits for Save, which still flashes', async () => {
  const { panel, toolbar, writes } = setup();
  panel.open('Code', '/app.js', 'a');
  panel.editorView.dispatch({ changes: { from: 0, to: 1, insert: 'ab' } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(writes, []);
  await panel._save();
  assert.deepEqual(writes, [['/app.js', 'ab']]);
  assert.equal(toolbar.flashes, 1);
});

test('the title shows a dot while there are unsaved changes, gone once saved', async () => {
  const { panel, toolbar } = setup();
  panel.open('Code', '/app.js', 'a');
  assert.equal(toolbar.dirty, false);
  panel.editorView.dispatch({ changes: { from: 0, to: 1, insert: 'ab' } });
  assert.equal(toolbar.dirty, true);
  await panel._save();
  assert.equal(toolbar.dirty, false);
});

test('before showing another file, unsaved changes are saved, dropped or kept, as the user answers', async () => {
  const { panel, api, writes } = setup();
  const asked = [];
  let answer = 'cancel';
  api.confirmUnsavedChanges = async (name) => {
    asked.push(name);
    return answer;
  };
  panel.open('app.js', '/app.js', 'a');
  assert.equal(await panel.confirmLeave(), true, 'nothing to save: no question');
  assert.deepEqual(asked, []);
  panel.editorView.dispatch({ changes: { from: 0, to: 1, insert: 'ab' } });
  assert.equal(await panel.confirmLeave(), false, 'Cancel stays');
  assert.deepEqual(asked, ['app.js']);
  answer = 'discard';
  assert.equal(await panel.confirmLeave(), true);
  assert.deepEqual(writes, []);
  answer = 'save';
  assert.equal(await panel.confirmLeave(), true);
  assert.deepEqual(writes, [['/app.js', 'ab']]);
});

test('an autosaving viewer saves instead of asking', async () => {
  const { panel, api, writes } = setup({ autosaveMs: 60_000 });
  api.confirmUnsavedChanges = async () => {
    throw new Error('asked');
  };
  panel.open('Note', '/note.md', 'a');
  panel.editorView.dispatch({ changes: { from: 0, to: 1, insert: 'ab' } });
  assert.equal(await panel.confirmLeave(), true);
  assert.deepEqual(writes, [['/note.md', 'ab']]);
});
