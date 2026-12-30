// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The link to an interface an agent showed through the MCP tool show_ui. The
// tool's result starts with `Shown to the user in Axiboard: axiboard-ui://<id>
// (<title>)`, and the CLI prints that line in the terminal, which cannot draw
// the interface: this makes the link clickable (it opens the Generative UI
// dialog). It reads the buffer's text, not the escape sequences, so it works in
// a history restored after a restart too. A link wrapped over several rows is
// found as the one logical line it is (the way createFileLinkProvider reads).
import type { IDisposable, ILink, ILinkProvider } from '@xterm/xterm';
import { logicalLine } from '../../../shared/src/terminal-links';
import type { XtermTerminal } from '../../../shared/src/terminal-links';
import { GENUI_ID_PATTERN } from '../../../shared/src/chat/genui';
import { present } from '../../common/present';

/** A link in a text: its id, and where it starts and ends (end exclusive). */
export type GenUiMatch = { id: string; start: number; end: number };

/** The hint shown while the mouse is on the link. */
export const GENUI_LINK_HINT = 'Open the interface';

// The id is exactly ten letters and digits: a longer run is not an id.
// eslint-disable-next-line security/detect-non-literal-regexp -- built from GENUI_ID_PATTERN, a constant of the app: nothing from outside is in it
const matcher = () => new RegExp(`${GENUI_ID_PATTERN}(?![A-Za-z0-9])`, 'g');

/** Every `axiboard-ui://<id>` in a text, in order. */
export function findGenUiLinks(text: string): GenUiMatch[] {
  const found: GenUiMatch[] = [];
  for (const match of text.matchAll(matcher())) found.push({ id: present(match[1], 'id of the link'), start: match.index, end: match.index + match[0].length });
  return found;
}

/** The id of an `axiboard-ui://<id>` URI (an OSC 8 link's), or null for any other URI. */
export function genUiIdOfUri(uri: string): string | null {
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from GENUI_ID_PATTERN, a constant of the app: nothing from outside is in it
  const match = new RegExp(`^${GENUI_ID_PATTERN}$`).exec(uri.trim());
  return match ? present(match[1], 'id of the link') : null;
}

type LinkEvent = { clientX: number; clientY: number };
export type GenUiLinkTooltip = { showTooltip(event: LinkEvent, text: string): void; hideTooltip(): void };

/**
 * The link provider for a terminal. `open` is called with the id at a click;
 * the caller reads what it needs (the session) then, not now. It has to be
 * disposed with the terminal.
 */
export function createGenUiLinkProvider(terminal: XtermTerminal, open: (id: string) => void, { showTooltip = () => {}, hideTooltip = () => {} }: Partial<GenUiLinkTooltip> = {}): ILinkProvider & IDisposable {
  let disposed = false;
  // Set by a click, cleared when the mouse leaves the link: xterm can hover the link again after the click, when a slower
  // provider (the file links) answers late, and the hint would stay over the dialog.
  let activated = false;
  return {
    dispose() {
      disposed = true;
      hideTooltip();
    },
    provideLinks(y: number, callback: (links: ILink[] | undefined) => void) {
      if (disposed) {
        callback(undefined);
        return;
      }
      const context = logicalLine(terminal, y);
      if (!context) {
        callback(undefined);
        return;
      }
      const cell = (at: number) => present(context.positions[at], 'cell of the link');
      const links: ILink[] = findGenUiLinks(context.text)
        // The rows of the line this request is for: xterm asks once per row.
        .filter((match) => cell(match.start).start.y <= y && cell(match.end - 1).end.y >= y)
        .map((match) => ({
          text: context.text.slice(match.start, match.end),
          range: { start: cell(match.start).start, end: cell(match.end - 1).end },
          decorations: { pointerCursor: true, underline: true },
          activate: () => {
            activated = true;
            hideTooltip();
            if (!disposed) open(match.id);
          },
          hover: (event: MouseEvent) => {
            if (!disposed && !activated) showTooltip(event, GENUI_LINK_HINT);
          },
          leave: () => {
            activated = false;
            hideTooltip();
          },
          dispose: () => hideTooltip(),
        }));
      callback(links.length ? links : undefined);
    },
  };
}
