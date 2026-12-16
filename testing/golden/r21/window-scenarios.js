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
const { runScenario, OPENERS } = require('./window-page');

/** @type {Record<string, (golden: any) => Promise<object>>} */
const SCENARIOS = {};

const scenario = (/** @type {string} */ name, /** @type {import('./window-page').WindowPageOptions} */ opts, /** @type {(page: any, add: (label: string, more?: object) => void) => Promise<void>} */ body) => { SCENARIOS[name] = golden => runScenario(golden, opts, body); };

/** The styles in the head of a document, in order (kind and what tells them apart). @param {any} doc */
const heads = doc => [...doc.head.children].map((/** @type {any} */ c) => `${c.localName}${c.getAttribute('href') ? ' ' + c.getAttribute('href') : ''}${c.localName === 'style' ? ' ' + c.textContent : ''}`);

/** The attributes of the <html> of a document, sorted. @param {any} doc */
const rootAttrs = doc => [...doc.documentElement.attributes].map((/** @type {any} */ a) => `${a.name}=${a.value}`).sort();
/** The classes of the body of a document, sorted. @param {any} doc */
const bodyClasses = doc => [...doc.body.classList].sort();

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
  await p.run((/** @type {any} */ w) => w.document.getElementById('sidebar').classList.add('collapsed'));
  add('collapsed in the main window');
  await p.detach();
  add('detached: it opens expanded in its own window');
});

scenario('detach-keeps-scroll', {}, async (p, add) => {
  const scrolls = () => p.run(() => ({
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
  await p.run(() => { p.el('#sidebar-content').scrollTop = 200; });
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

// ---- the rail, the pin ----

scenario('show-button', {}, async (p, add) => {
  await p.click('#sidebar-show-btn');
  add('the show button while attached: the window is asked to come forward', { html: 'none' });
  await p.detach();
  await p.click('#sidebar-show-btn');
  add('the show button while detached', { html: 'none' });
});

scenario('pin', {}, async (p, add) => {
  await p.detach();
  add('detached, not pinned');
  await p.click('#sidebar-pin-btn');
  add('pinned: setSidebarWindowOnTop(true), the label, aria-pressed and the class');
  await p.click('#sidebar-pin-btn');
  add('unpinned: setSidebarWindowOnTop(false)');
  p.state.pinRefused = true;
  await p.click('#sidebar-pin-btn');
  add('the window refused: the pin stays off');
});

// ---- redock ----

scenario('redock-toggle', {}, async (p, add) => {
  await p.detach();
  await p.tick(16);
  add('detached');
  await p.redock();
  add('back by the strip button: the sidebar before the handle, closeSidebarWindow, the choice forgotten');
  await p.tick(16);
  add('after the animation frame');
});

scenario('redock-attach-button', {}, async (p, add) => {
  await p.click('#sidebar-attach-btn');
  add('the attach button while attached: nothing happens', { html: 'none' });
  await p.detach();
  await p.click('#sidebar-attach-btn');
  add('the rail button brings the sidebar back');
});

scenario('close-requested', {}, async (p, add) => {
  await p.emit('onSidebarWindowCloseRequested');
  add('closing asked before the sidebar had moved: the window just closes', { html: 'none' });
  await p.detach();
  await p.emit('onSidebarWindowCloseRequested');
  add('closing asked while detached: the sidebar comes home, the choice forgotten');
});

scenario('redock-pagehide', {}, async (p, add) => {
  await p.detach();
  await p.userClosesChild();
  add('the window closed behind the page: the sidebar comes home, the choice kept for the next start');
});

scenario('redetach', {}, async (p, add) => {
  await p.detach();
  await p.redock();
  add('detached and back', { html: 'none' });
  await p.detach();
  await p.run((/** @type {any} */ w) => {
    const style = w.document.createElement('style');
    style.textContent = '.late { color: red; }';
    w.document.head.appendChild(style);
  });
  add('detached again in a new window: its styles are copied once');
});

// ---- the look of the main window, copied ----

/** Replaces the theme's variables of the main window (a new <style data-app-theme-vars>). @param {any} p @param {string|null} css */
const replaceThemeVars = (p, css) => p.run((/** @type {any} */ w) => {
  for (const old of w.document.head.querySelectorAll('style[data-app-theme-vars]')) old.remove();
  if (css == null) return;
  const style = w.document.createElement('style');
  style.setAttribute('data-app-theme-vars', '');
  style.textContent = css;
  w.document.head.appendChild(style);
});

scenario('theme-vars', {}, async (p, add) => {
  await p.detach();
  await replaceThemeVars(p, ':root { --bg: #fafafa; }');
  add('the main window has new theme variables: the copy waits for the event', { html: 'none', extra: { mainHead: heads(p.w.document), childHead: heads(p.child().document) } });
  await p.fire('main', 'window', 'app-theme-changed');
  add('app-theme-changed: the sidebar window gets them', { html: 'none', extra: { mainHead: heads(p.w.document), childHead: heads(p.child().document) } });
});

scenario('theme-vars-removed', {}, async (p, add) => {
  await p.detach();
  await replaceThemeVars(p, null);
  await p.fire('main', 'window', 'app-theme-changed');
  add('the default look (no variables): the copy leaves too', { html: 'none', extra: { mainHead: heads(p.w.document), childHead: heads(p.child().document) } });
});

scenario('style-added', {}, async (p, add) => {
  await p.detach();
  await p.run((/** @type {any} */ w) => {
    const doc = w.document;
    const style = doc.createElement('style');
    style.textContent = '.added { color: blue; }';
    doc.head.appendChild(style);
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'extra.css';
    doc.head.appendChild(link);
    const icon = doc.createElement('link');
    icon.rel = 'icon';
    icon.href = 'icon.png';
    doc.head.appendChild(icon);
    const vars = doc.createElement('style');
    vars.setAttribute('data-app-theme-vars', '');
    vars.textContent = ':root { --x: 1; }';
    doc.head.appendChild(vars);
  });
  await p.tick(0);
  add('a <style> and a stylesheet <link> are copied, in order; an icon <link> and theme variables are not', { html: 'none', extra: { mainHead: heads(p.w.document), childHead: heads(p.child().document) } });
});

scenario('style-added-after-redock', {}, async (p, add) => {
  await p.detach();
  await p.redock();
  await p.run((/** @type {any} */ w) => {
    const style = w.document.createElement('style');
    style.textContent = '.added { color: blue; }';
    w.document.head.appendChild(style);
  });
  add('a style added after the redock is not copied', { html: 'none', extra: { mainHead: heads(p.w.document), childHead: heads(p.child().document) } });
});

scenario('html-attrs', {}, async (p, add) => {
  await p.detach();
  await p.run((/** @type {any} */ w) => {
    const root = w.document.documentElement;
    root.setAttribute('data-app-theme', 'light');
    root.setAttribute('data-density', 'compact');
    root.removeAttribute('data-platform');
  });
  await p.tick(0);
  add('attributes of <html> set, added and removed in the main window follow', { html: 'none', extra: { main: rootAttrs(p.w.document), child: rootAttrs(p.child().document) } });
  await p.redock();
  await p.run((/** @type {any} */ w) => w.document.documentElement.setAttribute('data-app-theme', 'dark'));
  add('after the redock they no longer do', { html: 'none', extra: { main: rootAttrs(p.w.document), child: rootAttrs(p.child().document) } });
});

scenario('body-class', {}, async (p, add) => {
  await p.detach();
  await p.run((/** @type {any} */ w) => {
    w.document.body.classList.add('focus-mode');
    w.document.body.classList.remove('theme-dark');
  });
  await p.tick(0);
  add('a class of the main body follows, without sidebar-detached, with sidebar-window', { html: 'none', extra: { mainClass: bodyClasses(p.w.document), childClass: bodyClasses(p.child().document) } });
  await p.run((/** @type {any} */ w) => w.document.body.classList.remove('sidebar-detached'));
  await p.tick(0);
  add('the page drops its own sidebar-detached: the copy is not made with it', { html: 'none', extra: { mainClass: bodyClasses(p.w.document), childClass: bodyClasses(p.child().document) } });
  await p.redock();
  await p.run((/** @type {any} */ w) => w.document.body.classList.add('after'));
  add('after the redock it stops', { html: 'none', extra: { mainClass: bodyClasses(p.w.document), childClass: bodyClasses(p.child().document) } });
});

// ---- overlay routing (the plan's 1:1 spec, ui/overlay-target.ts) ----

/** What a scenario appends to the body: [name, make(window)]. */
const KINDS = /** @type {Array<[string, (w: any) => any]>} */ ([
  ['ctx-menu', w => div(w, 'ctx-menu')],
  ['new-session-popover', w => div(w, 'new-session-popover')],
  ['task-popover', w => div(w, 'task-popover')],
  ['ax-view-popover', w => div(w, 'ax-view-popover')],
  ['x-overlay dialog', w => div(w, 'x-overlay')],
  ['x-overlay with another class', w => div(w, 'x-overlay open')],
  ['not a dialog: overlay-x', w => div(w, 'overlay-x')],
  ['react-owned ctx-menu', w => { const n = div(w, 'ctx-menu'); n.setAttribute('data-react-owned', ''); return n; }],
  ['react-owned x-overlay', w => { const n = div(w, 'x-overlay'); n.setAttribute('data-react-owned', ''); return n; }],
  ['classless div', w => div(w, '')],
]);
function div(/** @type {any} */ w, /** @type {string} */ className) {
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
async function appendEach(/** @type {any} */ p, /** @type {(label: string, more?: object) => void} */ add, /** @type {string} */ state) {
  const put = (/** @type {any} */ w, /** @type {any} */ node) => {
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
      await p.run((/** @type {any} */ w) => put(w, node));
      add(`${state}: ${kind} via ${method}`, { html: 'none', extra: { landed: p.whereOf(node) } });
      node.remove();
    }
  }
  const [a, b] = [div(p.w, 'ctx-menu'), div(p.w, 'x-overlay')];
  await p.run((/** @type {any} */ w) => { put(w, a); put(w, b); });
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
  for (const type of /** @type {Array<'pointerdown' | 'keydown' | 'contextmenu'>} */ (['pointerdown', 'keydown', 'contextmenu'])) {
    const node = div(p.w, 'ctx-menu');
    await p.press('child', type);
    await p.run((/** @type {any} */ w) => w.__pageWindows.placeOverlay(node));
    add(`a ${type} in the sidebar window: the menu goes there`, { html: 'none', extra: { landed: p.whereOf(node) } });
    node.remove();
    const back = div(p.w, 'ctx-menu');
    await p.press('main', type);
    await p.run((/** @type {any} */ w) => w.__pageWindows.placeOverlay(back));
    add(`a ${type} in the main window: the menu goes there`, { html: 'none', extra: { landed: p.whereOf(back) } });
    back.remove();
  }
  const other = div(p.w, 'ctx-menu');
  await p.press('child', 'pointerdown');
  await p.fire('child', 'body', 'mousedown');
  await p.run((/** @type {any} */ w) => w.__pageWindows.placeOverlay(other));
  add('only pointerdown, keydown and contextmenu count', { html: 'none', extra: { landed: p.whereOf(other) } });
});

scenario('routing-confirm-alert', {}, async (p, add) => {
  const ask = async (/** @type {string} */ state) => {
    await p.run((/** @type {any} */ w) => { w.__pageWindows.confirmOnTarget(`${state}: sure?`); w.__pageWindows.alertOnTarget(`${state}: done`); });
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
    await p.run((/** @type {any} */ w) => w[name]('arg', 1));
    add(`${name} right after a press in the sidebar window`, { html: 'none' });
  }
});

scenario('routing-openers-timing', {}, async (p, add) => {
  const open = async (/** @type {string} */ label, name = 'openSession') => {
    await p.run((/** @type {any} */ w) => w[name]('s1'));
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
  await p.fire('child', 'document', 'keydown', { key: 'a' }, 'KeyboardEvent');
  add('a keydown on the sidebar window\'s document is heard by the document and window listeners, added before or after', { html: 'none' });
  await p.fire('child', 'window', 'keydown', { key: 'b' }, 'KeyboardEvent');
  add('on the sidebar window itself: the window listeners', { html: 'none' });
  await p.fire('child', p.el('#sidebar-collapse-btn'), 'keydown', { key: 'c' }, 'KeyboardEvent');
  add('on an element of the sidebar: both', { html: 'none' });
  await p.fire('main', 'document', 'keydown', { key: 'd' }, 'KeyboardEvent');
  add('in the main window as ever', { html: 'none' });
});

scenario('keys-once', {}, async (p, add) => {
  await p.listen('once-before', 'document', 'keydown', { once: true });
  await p.detach();
  await p.listen('once-after', 'window', 'keydown', { once: true });
  await p.listen('once-main', 'document', 'keyup', { once: true });
  await p.fire('child', p.el('#sidebar-collapse-btn'), 'keydown', { key: 'a' }, 'KeyboardEvent');
  add('once means once in all: the first event in the sidebar window', { html: 'none' });
  await p.fire('main', 'document', 'keydown', { key: 'b' }, 'KeyboardEvent');
  add('and not again in the main window', { html: 'none' });
  await p.fire('main', 'document', 'keyup', { key: 'c' }, 'KeyboardEvent');
  await p.fire('child', 'document', 'keyup', { key: 'd' }, 'KeyboardEvent');
  add('heard first in the main window: not again in the sidebar window', { html: 'none' });
});

scenario('keys-remove', {}, async (p, add) => {
  await p.listen('doc', 'document', 'keydown');
  await p.listen('win', 'window', 'keydown');
  await p.detach();
  await p.fire('child', 'document', 'keydown', {}, 'KeyboardEvent');
  add('both heard', { html: 'none' });
  await p.unlisten('doc');
  await p.fire('child', 'document', 'keydown', {}, 'KeyboardEvent');
  await p.fire('main', 'document', 'keydown', {}, 'KeyboardEvent');
  add('the document listener removed: gone from both windows', { html: 'none' });
  await p.unlisten('win');
  await p.fire('child', 'document', 'keydown', {}, 'KeyboardEvent');
  await p.fire('main', 'window', 'keydown', {}, 'KeyboardEvent');
  add('the window listener removed too', { html: 'none' });
});

scenario('keys-after-redock', {}, async (p, add) => {
  await p.listen('doc', 'document', 'keydown');
  await p.listen('win', 'window', 'keydown');
  await p.detach();
  await p.redock();
  await p.fire('child', 'document', 'keydown', {}, 'KeyboardEvent');
  await p.fire('child', 'window', 'keydown', {}, 'KeyboardEvent');
  add('after the redock the sidebar window no longer reaches them', { html: 'none' });
  await p.fire('main', 'document', 'keydown', {}, 'KeyboardEvent');
  add('the main window does', { html: 'none' });
  await p.listen('later', 'document', 'keydown');
  await p.detach();
  await p.fire('child', 'document', 'keydown', {}, 'KeyboardEvent');
  add('detached again, in a new window: all of them are mirrored there', { html: 'none' });
});

scenario('keys-lookups', {}, async (p, add) => {
  // The lookups the page's code makes since R21b part 2 (views/sidebar/page-lookups.ts).
  const look = (/** @type {any} */ w) => {
    const d = w.document;
    const pw = w.__pageWindows;
    const sidebar = pw.byIdInPage('sidebar');
    const here = (/** @type {any} */ n) => (n ? (n.ownerDocument === d ? 'main' : 'child') : null);
    const all = (/** @type {string} */ s) => pw.queryAllInPage(s);
    return {
      byId: [['sidebar', here(sidebar)], ['sidebar-detach-btn', here(pw.byIdInPage('sidebar-detach-btn'))], ['sidebar-attach-btn', here(pw.byIdInPage('sidebar-attach-btn'))], ['nope', here(pw.byIdInPage('nope'))]],
      one: [['.sidebar-tab.active', here(pw.queryInPage('.sidebar-tab.active'))], ['.sidebar-window-btn', here(pw.queryInPage('.sidebar-window-btn'))], ['.nope', here(pw.queryInPage('.nope'))]],
      all: ['.sidebar-tab', '.session-row', '.sidebar-window-btn', '#elsewhere', '.nope'].map(s => [s, all(s).length]),
      contains: [['sidebar', pw.containsInPage(sidebar)], ['elsewhere', pw.containsInPage(pw.byIdInPage('elsewhere'))], ['detached node', pw.containsInPage(d.createElement('div'))]],
    };
  };
  add('attached', { html: 'none', extra: { look: await p.run(look) } });
  await p.detach();
  add('detached: the lookups find the sidebar in the other window', { html: 'none', extra: { look: await p.run(look) } });
  await p.redock();
  add('after the redock', { html: 'none', extra: { look: await p.run(look) } });
});

scenario('keys-active-element', {}, async (p, add) => {
  const active = () => p.run((/** @type {any} */ w) => { const a = w.__pageWindows.activeElementInPage(); return a ? `${a.localName}${a.id ? '#' + a.id : ''}` : null; });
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
