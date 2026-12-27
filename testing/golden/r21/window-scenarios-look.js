// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The detached sidebar's window: the rail and the pin, redock, the look copied from the main window.
// Part of window-scenarios.js, which says what these scenarios drive and loads them in order.
const { scenario, heads, rootAttrs, bodyClasses } = require('./window-scenarios-base');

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
  await p.run((w) => {
    const style = w.document.createElement('style');
    style.textContent = '.late { color: red; }';
    w.document.head.appendChild(style);
  });
  add('detached again in a new window: its styles are copied once');
});

// ---- the look of the main window, copied ----

/** Replaces the theme's variables of the main window (a new <style data-app-theme-vars>). @param {import('./types').WindowPage} p @param {string|null} css */
const replaceThemeVars = (p, css) =>
  p.run((w) => {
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
  await p.run((w) => {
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
  await p.run((w) => {
    const style = w.document.createElement('style');
    style.textContent = '.added { color: blue; }';
    w.document.head.appendChild(style);
  });
  add('a style added after the redock is not copied', { html: 'none', extra: { mainHead: heads(p.w.document), childHead: heads(p.child().document) } });
});

scenario('html-attrs', {}, async (p, add) => {
  await p.detach();
  await p.run((w) => {
    const root = w.document.documentElement;
    root.setAttribute('data-app-theme', 'light');
    root.setAttribute('data-density', 'compact');
    root.removeAttribute('data-platform');
  });
  await p.tick(0);
  add('attributes of <html> set, added and removed in the main window follow', { html: 'none', extra: { main: rootAttrs(p.w.document), child: rootAttrs(p.child().document) } });
  await p.redock();
  await p.run((w) => w.document.documentElement.setAttribute('data-app-theme', 'dark'));
  add('after the redock they no longer do', { html: 'none', extra: { main: rootAttrs(p.w.document), child: rootAttrs(p.child().document) } });
});

scenario('body-class', {}, async (p, add) => {
  await p.detach();
  await p.run((w) => {
    w.document.body.classList.add('focus-mode');
    w.document.body.classList.remove('theme-dark');
  });
  await p.tick(0);
  add('a class of the main body follows, without sidebar-detached, with sidebar-window', { html: 'none', extra: { mainClass: bodyClasses(p.w.document), childClass: bodyClasses(p.child().document) } });
  await p.run((w) => w.document.body.classList.remove('sidebar-detached'));
  await p.tick(0);
  add('the page drops its own sidebar-detached: the copy is not made with it', { html: 'none', extra: { mainClass: bodyClasses(p.w.document), childClass: bodyClasses(p.child().document) } });
  await p.redock();
  await p.run((w) => w.document.body.classList.add('after'));
  add('after the redock it stops', { html: 'none', extra: { mainClass: bodyClasses(p.w.document), childClass: bodyClasses(p.child().document) } });
});
