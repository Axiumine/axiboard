// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The sidebar attached and detached (legacy sidebar-bridge.js and sidebar-undock.js; later their
// rewrite): detaching into a window of its own, the rail, pin, redock, the copy of the main
// window's look, overlay routing per window, listeners and lookups across the two windows.
// Driven through the page's globals, DOM events, window.api events and localStorage
// (window-page.js), so the same scenarios run before and after the conversion
// (test/sidebar-window-golden.test.js). Goldens: __goldens__/window-<name>.json.
//
// Every scenario returns { steps, errors }: a step is { step, mainHtml / childHtml (the normalized
// <html> of the main window and of the sidebar's window) or mainBody / childBody (the outline of
// their bodies), sidebarIn, child (title, doctype, compatMode, closed), parts, storage
// ('sidebarDetached'), calls (window.api since the step before), resizes (resize events the main
// window heard), log (what the stand-ins were called with), dialogs (with the window asked),
// opens (window.open calls), heard (the page's own listeners), ...extras }. Nothing in them is an
// internal of the scripts under test: the DOM, the calls and the log only.
//
// NAMES. window-<name>: boot, detach, pin, redock, theme and look. routing-<name>: where an
// overlay, a confirm and the openers go in each state. keys-<name>: listeners and lookups.
const { SCENARIOS, scenario } = require('./window-scenarios-base');
const { OPENERS } = require('./window-page');

// ---- boot and detach ----

scenario('boot-attached', {}, async (p, add) => {
  add('booted: the buttons are in the strip, the rail before the sidebar');
});

scenario('boot-detached', { localStorage: { sidebarDetached: '1' } }, async (p, add) => {
  add('a sidebar left detached opens detached again');
});

scenario('boot-detached-pinned', { localStorage: { sidebarDetached: '1' }, onTop: true }, async (p, add) => {
  add('opens detached, and pinned as it was');
});

scenario('detach-click', {}, async (p, add) => {
  await p.detach();
  add('detached: the page of the window is built, the sidebar moved, the menus closed');
  await p.tick(16);
  add('after the animation frame: the terminals fit the main area');
});

scenario('detach-pinned', { onTop: true }, async (p, add) => {
  await p.detach();
  add('detached with the window kept on top: the pin shows it');
});

scenario('detach-collapsed', {}, async (p, add) => {
  await p.run((w) => w.document.getElementById('sidebar').classList.add('collapsed'));
  add('collapsed in the main window');
  await p.detach();
  add('detached: it opens expanded in its own window');
});

scenario('detach-keeps-scroll', {}, async (p, add) => {
  const scrolls = () =>
    p.run(() => ({
      content: p.el('#sidebar-content').scrollTop,
      projects: p.el('#projects-content').scrollTop,
    }));
  await p.run(() => {
    p.el('#sidebar-content').scrollTop = 120;
    p.el('#projects-content').scrollTop = 40;
  });
  add('scrolled in the main window', { html: 'none', extra: { scrolls: await scrolls() } });
  await p.detach();
  add('detached: the lists keep their scroll', { html: 'none', extra: { scrolls: await scrolls() } });
  await p.run(() => {
    p.el('#sidebar-content').scrollTop = 200;
  });
  await p.redock();
  add('back in the main window: the scroll is kept again', { html: 'none', extra: { scrolls: await scrolls() } });
});

scenario('detach-double-click-while-opening', { styles: 'never' }, async (p, add) => {
  await p.detach();
  add('clicked: the window is open, the styles are awaited', { html: 'none' });
  await p.click('#sidebar-detach-btn');
  add('clicked again meanwhile: nothing more opens', { html: 'none' });
  await p.tick(3000);
  add('after the wait: moved once');
});

scenario('detach-popup-blocked', { popupBlocked: true }, async (p, add) => {
  await p.detach();
  add('the window did not open: nothing changes', { html: 'none' });
  await p.click('#sidebar-detach-btn');
  add('tried again: it asks again', { html: 'none' });
});

scenario('detach-window-closed-while-building', { styles: 'never' }, async (p, add) => {
  await p.detach();
  await p.tick(1000);
  await p.userClosesChild();
  add('the window is closed before the sidebar moved into it', { html: 'none' });
  await p.tick(3000);
  add('after the wait: the sidebar stays, the page is not detached');
  p.state.styles = 'load';
  await p.detach();
  add('detach again works');
});

scenario('detach-style-wait', { styles: 'never' }, async (p, add) => {
  await p.detach();
  add('a stylesheet never loads: the page waits');
  await p.tick(2999);
  add('2999 ms: still waiting', { html: 'none' });
  await p.tick(1);
  add('3000 ms: the sidebar moves anyway');
});

scenario('detach-style-error', { styles: 'error' }, async (p, add) => {
  await p.detach();
  add('a stylesheet that fails does not hold the page up');
});

require('./window-scenarios-look');

// ---- overlay routing (the plan's 1:1 spec, ui/overlay-target.ts) ----

/** What a scenario appends to the body: [name, make(window)]. */
/** @type {Array<[string, (w: import('./types').SidebarWindow) => import('../r18a/types').PageElement]>} */ const KINDS = [
  ['ctx-menu', (w) => div(w, 'ctx-menu')],
  ['new-session-popover', (w) => div(w, 'new-session-popover')],
  ['task-popover', (w) => div(w, 'task-popover')],
  ['ax-view-popover', (w) => div(w, 'ax-view-popover')],
  ['x-overlay dialog', (w) => div(w, 'x-overlay')],
  ['x-overlay with another class', (w) => div(w, 'x-overlay open')],
  ['not a dialog: overlay-x', (w) => div(w, 'overlay-x')],
  [
    'react-owned ctx-menu',
    (w) => {
      const n = div(w, 'ctx-menu');
      n.setAttribute('data-react-owned', '');
      return n;
    },
  ],
  [
    'react-owned x-overlay',
    (w) => {
      const n = div(w, 'x-overlay');
      n.setAttribute('data-react-owned', '');
      return n;
    },
  ],
  ['classless div', (w) => div(w, '')],
];
function div(/** @type {import('./types').SidebarWindow} */ w, /** @type {string} */ className) {
  const node = w.document.createElement('div');
  if (className) node.className = className;
  return node;
}

/**
 * Puts each kind of node where the page's code puts it since R21b part 2 (ui/overlay-target.ts): a menu or a
 * dialog built outside React through placeOverlay, a node its owner placed (data-react-owned) where the owner
 * put it (nothing moves it any more), any other node through appendToPageBody; once for each of the two
 * ways the legacy page appended them (appendChild, append), as the goldens were written: the window it landed in
 * and whether the main window was asked to come forward (in `calls`).
 */
async function appendEach(/** @type {import('./types').WindowPage} */ p, /** @type {import('./types').AddStep} */ add, /** @type {string} */ state) {
  const put = (/** @type {import('./types').MainWindow} */ w, /** @type {import('../r18a/types').PageElement} */ node) => {
    const pw = w.__pageWindows;
    const kind = pw.overlayKindOf(node);
    // Placed by its owner (a React portal into the body it chose, here the main one): nothing moves it.
    if (node.hasAttribute('data-react-owned')) w.document.body.appendChild(node);
    else if (kind) pw.placeOverlay(node, kind);
    else pw.appendToPageBody(node);
  };
  for (const [kind, make] of KINDS) {
    for (const method of ['appendChild', 'append']) {
      const node = make(p.w);
      await p.run((w) => put(w, node));
      add(`${state}: ${kind} via ${method}`, { html: 'none', extra: { landed: p.whereOf(node) } });
      node.remove();
    }
  }
  const [a, b] = [div(p.w, 'ctx-menu'), div(p.w, 'x-overlay')];
  await p.run((w) => {
    put(w, a);
    put(w, b);
  });
  add(`${state}: two nodes in one append go to the main body`, { html: 'none', extra: { landed: [p.whereOf(a), p.whereOf(b)] } });
  a.remove();
  b.remove();
}

scenario('routing-attached', {}, async (p, add) => {
  await appendEach(p, add, 'attached');
});

scenario('routing-detached-main', {}, async (p, add) => {
  await p.detach();
  await p.press('main');
  await appendEach(p, add, 'detached, last press in the main window');
});

scenario('routing-detached-child', {}, async (p, add) => {
  await p.detach();
  await p.press('child');
  await appendEach(p, add, 'detached, last press in the sidebar window');
});

scenario('routing-redocked', {}, async (p, add) => {
  await p.detach();
  await p.press('child');
  await p.redock();
  await appendEach(p, add, 'after the redock');
});

scenario('routing-last-input', {}, async (p, add) => {
  await p.detach();
  /** @type {import('./types').InputKind[]} */ const inputs = ['pointerdown', 'keydown', 'contextmenu'];
  for (const type of inputs) {
    const node = div(p.w, 'ctx-menu');
    await p.press('child', type);
    await p.run((w) => w.__pageWindows.placeOverlay(node));
    add(`a ${type} in the sidebar window: the menu goes there`, { html: 'none', extra: { landed: p.whereOf(node) } });
    node.remove();
    const back = div(p.w, 'ctx-menu');
    await p.press('main', type);
    await p.run((w) => w.__pageWindows.placeOverlay(back));
    add(`a ${type} in the main window: the menu goes there`, { html: 'none', extra: { landed: p.whereOf(back) } });
    back.remove();
  }
  const other = div(p.w, 'ctx-menu');
  await p.press('child', 'pointerdown');
  await p.fire('child', 'body', 'mousedown');
  await p.run((w) => w.__pageWindows.placeOverlay(other));
  add('only pointerdown, keydown and contextmenu count', { html: 'none', extra: { landed: p.whereOf(other) } });
});

scenario('routing-confirm-alert', {}, async (p, add) => {
  const ask = async (/** @type {string} */ state) => {
    await p.run((w) => {
      w.__pageWindows.confirmOnTarget(`${state}: sure?`);
      w.__pageWindows.alertOnTarget(`${state}: done`);
    });
    add(`${state}: confirm and alert`, { html: 'none' });
  };
  await ask('attached');
  await p.detach();
  await p.press('main');
  await ask('detached, last press in main');
  await p.press('child');
  await ask('detached, last press in the sidebar window');
  await p.redock();
  await ask('after the redock');
});

scenario('routing-openers-child', {}, async (p, add) => {
  await p.detach();
  await p.press('child');
  for (const name of OPENERS) {
    await p.run((w) => w[name]('arg', 1));
    add(`${name} right after a press in the sidebar window`, { html: 'none' });
  }
});

scenario('routing-openers-timing', {}, async (p, add) => {
  const open = async (/** @type {string} */ label, /** @type {import('./types').OpenerName} */ name = 'openSession') => {
    await p.run((w) => w[name]('s1'));
    add(label, { html: 'none' });
  };
  await open('attached: no reveal');
  await p.detach();
  await open('detached, nothing pressed yet: no reveal');
  await p.press('child');
  await open('a press in the sidebar window: reveal, and the session takes the keyboard');
  await open('selectProject does not take the keyboard', 'selectProject');
  await p.tick(1499);
  await open('1499 ms after the press: still a reveal');
  await p.tick(1);
  await open('1500 ms after: no reveal');
  await p.press('child');
  await p.press('main');
  await open('a press in the main window since: no reveal');
  await p.press('child');
  await p.redock();
  await open('after the redock: no reveal');
});

// ---- keys and listeners in both windows ----

scenario('keys-both-windows', {}, async (p, add) => {
  await p.listen('doc-before', 'document', 'keydown');
  await p.listen('win-before', 'window', 'keydown');
  await p.detach();
  await p.listen('doc-after', 'document', 'keydown');
  await p.listen('win-after', 'window', 'keydown');
  await p.fire('child', 'document', 'keydown', { key: 'a', kind: 'KeyboardEvent' });
  add("a keydown on the sidebar window's document is heard by the document and window listeners, added before or after", { html: 'none' });
  await p.fire('child', 'window', 'keydown', { key: 'b', kind: 'KeyboardEvent' });
  add('on the sidebar window itself: the window listeners', { html: 'none' });
  await p.fire('child', p.el('#sidebar-collapse-btn'), 'keydown', { key: 'c', kind: 'KeyboardEvent' });
  add('on an element of the sidebar: both', { html: 'none' });
  await p.fire('main', 'document', 'keydown', { key: 'd', kind: 'KeyboardEvent' });
  add('in the main window as ever', { html: 'none' });
});

scenario('keys-once', {}, async (p, add) => {
  await p.listen('once-before', 'document', 'keydown', { once: true });
  await p.detach();
  await p.listen('once-after', 'window', 'keydown', { once: true });
  await p.listen('once-main', 'document', 'keyup', { once: true });
  await p.fire('child', p.el('#sidebar-collapse-btn'), 'keydown', { key: 'a', kind: 'KeyboardEvent' });
  add('once means once in all: the first event in the sidebar window', { html: 'none' });
  await p.fire('main', 'document', 'keydown', { key: 'b', kind: 'KeyboardEvent' });
  add('and not again in the main window', { html: 'none' });
  await p.fire('main', 'document', 'keyup', { key: 'c', kind: 'KeyboardEvent' });
  await p.fire('child', 'document', 'keyup', { key: 'd', kind: 'KeyboardEvent' });
  add('heard first in the main window: not again in the sidebar window', { html: 'none' });
});

scenario('keys-remove', {}, async (p, add) => {
  await p.listen('doc', 'document', 'keydown');
  await p.listen('win', 'window', 'keydown');
  await p.detach();
  await p.fire('child', 'document', 'keydown', { kind: 'KeyboardEvent' });
  add('both heard', { html: 'none' });
  await p.unlisten('doc');
  await p.fire('child', 'document', 'keydown', { kind: 'KeyboardEvent' });
  await p.fire('main', 'document', 'keydown', { kind: 'KeyboardEvent' });
  add('the document listener removed: gone from both windows', { html: 'none' });
  await p.unlisten('win');
  await p.fire('child', 'document', 'keydown', { kind: 'KeyboardEvent' });
  await p.fire('main', 'window', 'keydown', { kind: 'KeyboardEvent' });
  add('the window listener removed too', { html: 'none' });
});

scenario('keys-after-redock', {}, async (p, add) => {
  await p.listen('doc', 'document', 'keydown');
  await p.listen('win', 'window', 'keydown');
  await p.detach();
  await p.redock();
  await p.fire('child', 'document', 'keydown', { kind: 'KeyboardEvent' });
  await p.fire('child', 'window', 'keydown', { kind: 'KeyboardEvent' });
  add('after the redock the sidebar window no longer reaches them', { html: 'none' });
  await p.fire('main', 'document', 'keydown', { kind: 'KeyboardEvent' });
  add('the main window does', { html: 'none' });
  await p.listen('later', 'document', 'keydown');
  await p.detach();
  await p.fire('child', 'document', 'keydown', { kind: 'KeyboardEvent' });
  add('detached again, in a new window: all of them are mirrored there', { html: 'none' });
});

scenario('keys-lookups', {}, async (p, add) => {
  // The lookups the page's code makes since R21b part 2 (views/sidebar/page-lookups.ts).
  const look = (/** @type {import('./types').MainWindow} */ w) => {
    const d = w.document;
    const pw = w.__pageWindows;
    const sidebar = pw.byIdInPage('sidebar');
    const here = (/** @type {import('../r18a/types').PageElement | null} */ n) => {
      if (!n) return null;
      return n.ownerDocument === d ? 'main' : 'child';
    };
    const all = (/** @type {string} */ s) => pw.queryAllInPage(s);
    return {
      byId: [
        ['sidebar', here(sidebar)],
        ['sidebar-detach-btn', here(pw.byIdInPage('sidebar-detach-btn'))],
        ['sidebar-attach-btn', here(pw.byIdInPage('sidebar-attach-btn'))],
        ['nope', here(pw.byIdInPage('nope'))],
      ],
      one: [
        ['.sidebar-tab.active', here(pw.queryInPage('.sidebar-tab.active'))],
        ['.sidebar-window-btn', here(pw.queryInPage('.sidebar-window-btn'))],
        ['.nope', here(pw.queryInPage('.nope'))],
      ],
      all: ['.sidebar-tab', '.session-row', '.sidebar-window-btn', '#elsewhere', '.nope'].map((s) => [s, all(s).length]),
      contains: [
        ['sidebar', pw.containsInPage(sidebar)],
        ['elsewhere', pw.containsInPage(pw.byIdInPage('elsewhere'))],
        ['detached node', pw.containsInPage(d.createElement('div'))],
      ],
    };
  };
  add('attached', { html: 'none', extra: { look: await p.run(look) } });
  await p.detach();
  add('detached: the lookups find the sidebar in the other window', { html: 'none', extra: { look: await p.run(look) } });
  await p.redock();
  add('after the redock', { html: 'none', extra: { look: await p.run(look) } });
});

scenario('keys-active-element', {}, async (p, add) => {
  const active = () =>
    p.run((w) => {
      const a = w.__pageWindows.activeElementInPage();
      if (!a) return null;
      const id = a.id ? '#' + a.id : '';
      return `${a.localName}${id}`;
    });
  await p.detach();
  await p.run(() => p.el('#elsewhere').focus());
  await p.run(() => p.el('#sidebar-collapse-btn').focus());
  add('focus in both windows, the last press unknown (main)', { html: 'none', extra: { active: await active() } });
  await p.press('child');
  add('after a press in the sidebar window: its focused element', { html: 'none', extra: { active: await active() } });
  await p.press('main');
  add('after a press in the main window: its own', { html: 'none', extra: { active: await active() } });
  await p.press('child');
  await p.redock();
  add('after the redock', { html: 'none', extra: { active: await active() } });
});

// keys-not-mirrored and keys-capture-and-options (which event types the bridge mirrored, a listener added twice
// once, removal by phase, a signal) described the patches of the page's window and document; R21b part 2 removed
// them: a module now says itself where it listens (views/sidebar/page-lookups.ts listenOnBothWindows /
// listenOnThisWindow), the keys-* scenarios above check that.

module.exports = { SCENARIOS };
