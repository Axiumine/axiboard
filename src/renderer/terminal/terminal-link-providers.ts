// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links of a terminal found in its text (files, axiboard-ui://<id>), the listeners that close the hovered one,
// and what goes when the terminal is disposed.
import type { IDisposable, Terminal } from '@xterm/xterm';
import { createFileLinkProvider } from '../../../shared/src/terminal-links';
import type { createLinkHandler, createTooltip, LinkHandlerOptions } from '../../../shared/src/terminal-links';
import { createGenUiLinkProvider } from './genui-links';
import { openGenUiDialog } from '../views/genui/open';
import { listenOnBothWindows } from '../views/sidebar/owner-document';
import type { TerminalEntry } from './terminal-entries';
import type { TerminalFind } from './terminal-find';

/** What the links of a terminal are made of (terminal-manager makes it). */
export interface TerminalLinkParts {
  linkActions: Omit<LinkHandlerOptions, 'getSession'>;
  linkHandler: ReturnType<typeof createLinkHandler>;
  linkTooltip: ReturnType<typeof createTooltip<HTMLElement>>;
  /** What else goes when the terminal is disposed: the OSC 7 handler and the find bar. */
  cwdRegistration: IDisposable;
  find: TerminalFind;
}

/** The two link providers; returns their disposers. */
function registerProviders(terminal: Terminal, entry: TerminalEntry, parts: TerminalLinkParts): () => void {
  const { linkActions, cwdRegistration } = parts;
  // OSC 8 and web links retain precedence over detected filesystem paths.
  const fileLinks = createFileLinkProvider(terminal, {
    getSession: () => entry.session,
    ...linkActions,
  });
  const fileLinkRegistration: IDisposable = terminal.registerLinkProvider(fileLinks);
  // The plain-text axiboard-ui://<id> of show_ui's result line; the session is read at click time (Codex re-keys, forks).
  const genUiLinks = createGenUiLinkProvider(
    terminal,
    (id) => {
      openGenUiDialog({ id, sessionId: entry.session.sessionId });
      linkActions.hideTooltip();
    },
    linkActions,
  );
  const genUiLinkRegistration: IDisposable = terminal.registerLinkProvider(genUiLinks);
  return () => {
    fileLinks.dispose();
    fileLinkRegistration.dispose();
    cwdRegistration.dispose();
    genUiLinks.dispose();
    genUiLinkRegistration.dispose();
  };
}

/** The hovered link closes when the terminal scrolls, is resized, is left, or the window loses the focus. */
function leaveLinksOnChange(terminal: Terminal, container: HTMLElement, linkHandler: TerminalLinkParts['linkHandler']): () => void {
  const linkScroll = terminal.onScroll(linkHandler.leave);
  const linkResize = terminal.onResize(linkHandler.leave);
  container.addEventListener('mouseleave', linkHandler.leave);
  container.addEventListener('wheel', linkHandler.leave, { passive: true });
  // On both windows: a terminal opened later is mirrored on the sidebar's window, as the bridge did.
  const stopBlurListen = listenOnBothWindows('window', 'blur', linkHandler.leave);
  return () => {
    linkScroll.dispose();
    linkResize.dispose();
    container.removeEventListener('mouseleave', linkHandler.leave);
    container.removeEventListener('wheel', linkHandler.leave);
    stopBlurListen();
  };
}

/** Registers the link providers and the listeners, and an add-on whose dispose (the terminal's) takes them all away. */
export function registerTerminalLinks(terminal: Terminal, container: HTMLElement, entry: TerminalEntry, parts: TerminalLinkParts): void {
  const disposeProviders = registerProviders(terminal, entry, parts);
  const disposeListeners = leaveLinksOnChange(terminal, container, parts.linkHandler);
  terminal.loadAddon({
    activate() {
      /* nothing to set up: the add-on is only here to be disposed with the terminal */
    },
    dispose() {
      disposeProviders();
      disposeListeners();
      parts.linkHandler.dispose();
      parts.linkTooltip.dispose();
      parts.find.dispose();
    },
  });
}
