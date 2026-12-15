// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The detached sidebar's window page (R21). The window is opened on about:blank by this page;
// its document gets a doctype, a <base>, a copy of every stylesheet and style of
// this page (the theme's variables <style> re-copied on app-theme-changed, plan
// §2.7), this page's <html> attributes and <body> classes, and an empty
// #app-container where the sidebar goes. This is the shell of another window's
// document, set up the way a host sets up an iframe: copies by importNode, no UI.

const STYLE_WAIT_MS = 3000;

/** A stylesheet or style of this page, copied into `target`; resolves once it applies. */
export function copyStyle(target: Document, node: Element): Promise<unknown> {
  const copy = target.importNode(node, true) as Element;
  let ready: Promise<unknown> = Promise.resolve();
  if (node.tagName === 'LINK') {
    const link = copy as HTMLLinkElement;
    link.href = (node as HTMLLinkElement).href;
    ready = new Promise((done) => { link.onload = done; link.onerror = done; });
  }
  target.head.appendChild(copy);
  return ready;
}

/** The colours and classes of this page's root and body, shown there too. */
export function copyLook(target: Document, source: Document = document): void {
  for (const { name, value } of Array.from(source.documentElement.attributes)) target.documentElement.setAttribute(name, value);
  for (const { name } of Array.from(target.documentElement.attributes)) {
    if (!source.documentElement.hasAttribute(name)) target.documentElement.removeAttribute(name);
  }
  const classes = Array.from(source.body.classList).filter((name) => name !== 'sidebar-detached');
  target.body.className = [...classes, 'sidebar-window'].join(' ');
}

export interface SidebarPage {
  /** Resolves once its styles have loaded (or after STYLE_WAIT_MS). */
  ready: Promise<unknown>;
  /** Stop following this page's look and styles. */
  stop(): void;
}

/** An empty page that looks like this one, kept like it until stop(). */
export function buildSidebarPage(target: Document, source: Document = document, win: Window = window): SidebarPage {
  // With a doctype, as index.html: about:blank alone renders in quirks mode.
  target.open();
  // noinspection JSDeprecatedSymbols: document.write is the only way to give an about:blank document a doctype (a DOM insert leaves quirks mode on).
  target.write('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"></head><body></body></html>');
  target.close();
  const base = target.createElement('base');
  base.href = source.baseURI;
  target.head.appendChild(base);
  target.title = `${source.title} · Sidebar`;
  const loads = Array.from(source.head.querySelectorAll('link[rel="stylesheet"], style')).map((node) => copyStyle(target, node));
  const container = target.createElement('div');
  container.id = 'app-container';
  target.body.appendChild(container);
  copyLook(target, source);

  const MutationObserverOf = (win as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  const look = new MutationObserverOf(() => copyLook(target, source));
  look.observe(source.documentElement, { attributes: true });
  look.observe(source.body, { attributes: true, attributeFilter: ['class'] });
  const styles = new MutationObserverOf((changes) => {
    for (const change of changes) {
      for (const node of Array.from(change.addedNodes)) {
        const element = node as HTMLElement;
        // The theme's variables follow app-theme-changed (below).
        if (element.tagName === 'STYLE' && element.dataset.appThemeVars !== undefined) continue;
        if (element.tagName === 'STYLE' || (element.tagName === 'LINK' && (element as HTMLLinkElement).rel === 'stylesheet')) void copyStyle(target, element);
      }
    }
  });
  styles.observe(source.head, { childList: true });
  // The theme's variables (theme-boot.js) change in their <style> or leave
  // with the default look: the other window's copy is made again.
  const themeVars = () => {
    for (const old of Array.from(target.head.querySelectorAll('style[data-app-theme-vars]'))) old.remove();
    const vars = source.head.querySelector('style[data-app-theme-vars]');
    if (vars) void copyStyle(target, vars);
  };
  win.addEventListener('app-theme-changed', themeVars);

  const ready = Promise.race([Promise.all(loads), new Promise((done) => setTimeout(done, STYLE_WAIT_MS))]);
  return {
    ready,
    stop() {
      look.disconnect();
      styles.disconnect();
      win.removeEventListener('app-theme-changed', themeVars);
    },
  };
}

/** Moving an element resets its lists' scroll: take it, and give it back. */
export function keepScroll(root: Element, move: () => void): void {
  const scrolled = Array.from(root.querySelectorAll('*')).filter((el) => el.scrollTop > 0).map((el) => [el, el.scrollTop] as const);
  move();
  for (const [el, top] of scrolled) el.scrollTop = top;
}
