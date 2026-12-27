// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor's find bar is made of (editor/find.ts): its icons and its markup.
import { FIND_OPTION_ICONS } from './find-icons';

/** The icons of the bar's toggle and buttons: the options' are shared with FindWidget (find-icons.ts). */
export const FIND_ICONS = {
  chevronRight: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  chevronDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  matchCase: FIND_OPTION_ICONS.matchCase,
  wholeWord: FIND_OPTION_ICONS.wholeWord,
  regex: FIND_OPTION_ICONS.isRegex,
  inSelection: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M1 3h14v1H1zm0 9h14v1H1zM3 6h10v1H3zm0 3h7v1H3z"/><path d="M1 5.5h1v5H1zm13 0h1v5h-1z" opacity=".6"/></svg>',
  preserveCase:
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M5.6 11.5h-1.2l-.7-2H1.2l-.7 2H-.6L2 3.8h1.1zM3.4 8.4 2.5 5.6l-1 2.8zM7 3.8h2.7c1.6 0 2.4.7 2.4 1.9 0 .8-.4 1.3-1.1 1.6.9.2 1.4.9 1.4 1.8 0 1.5-1 2.4-2.7 2.4H7zm1.1 3.2h1.4c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1H8.1zm0 3.5h1.6c1 0 1.6-.5 1.6-1.3s-.6-1.2-1.6-1.2H8.1z"/><path d="M13 13h3v1h-3z"/></svg>',
  replaceOne: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM3 9h4v1H3zm6 0h4v5H9zm1 1v3h2v-3zM3 11h4v1H3zm0 2h4v1H3z"/></svg>',
  replaceAll: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM1 9h6v1H1zm0 2h6v1H1zm0 2h6v1H1zm8-4h6v6H9zm1 1v4h4v-4z"/></svg>',
};

/** The markup of the bar; `keyHint` says a key for the platform: the Mac's first, then the others'. */
export function findBarMarkup(keyHint: (mac: string, other: string) => string): string {
  return `
    <button type="button" class="cm-find-toggle" title="Toggle Replace" aria-label="Toggle Replace" aria-expanded="false">${FIND_ICONS.chevronRight}</button>
    <div class="cm-find-rows">
      <div class="cm-find-row">
        <span class="cm-find-box">
          <textarea rows="1" wrap="off" class="terminal-search-input cm-find-input" placeholder="Find" aria-label="Find" spellcheck="false" title="Find (↑↓ for history, Ctrl+Enter for a new line)"></textarea>
          <button type="button" class="cm-find-opt" data-opt="matchCase" title="Match Case (${keyHint('⌥⌘C', 'Alt+C')})" aria-pressed="false">${FIND_ICONS.matchCase}</button>
          <button type="button" class="cm-find-opt" data-opt="wholeWord" title="Match Whole Word (${keyHint('⌥⌘W', 'Alt+W')})" aria-pressed="false">${FIND_ICONS.wholeWord}</button>
          <button type="button" class="cm-find-opt" data-opt="isRegex" title="Use Regular Expression (${keyHint('⌥⌘R', 'Alt+R')})" aria-pressed="false">${FIND_ICONS.regex}</button>
        </span>
        <span class="terminal-search-count" aria-live="polite"></span>
        <button type="button" class="terminal-search-prev" title="Previous Match (Shift+Enter, ${keyHint('⇧⌘G', 'Shift+F3')})" aria-label="Previous Match">&#x25B2;</button>
        <button type="button" class="terminal-search-next" title="Next Match (Enter, ${keyHint('⌘G', 'F3')})" aria-label="Next Match">&#x25BC;</button>
        <button type="button" class="cm-find-opt cm-find-in-selection" data-opt="inSelection" title="Find in Selection (${keyHint('⌥⌘L', 'Alt+L')})" aria-pressed="false">${FIND_ICONS.inSelection}</button>
        <button type="button" class="terminal-search-close" title="Close (Escape)" aria-label="Close">&times;</button>
      </div>
      <div class="cm-find-row cm-replace-row" hidden>
        <span class="cm-find-box">
          <textarea rows="1" wrap="off" class="terminal-search-input cm-replace-input" placeholder="Replace" aria-label="Replace" spellcheck="false" title="Replace (↑↓ for history, Ctrl+Enter for a new line)"></textarea>
          <button type="button" class="cm-find-opt" data-opt="preserveCase" title="Preserve Case (${keyHint('⌥⌘P', 'Alt+P')})" aria-pressed="false">${FIND_ICONS.preserveCase}</button>
        </span>
        <button type="button" class="cm-replace-one" title="Replace (Enter)" aria-label="Replace">${FIND_ICONS.replaceOne}</button>
        <button type="button" class="cm-replace-all" title="Replace All (${keyHint('⌘Enter', 'Ctrl+Alt+Enter')})" aria-label="Replace All">${FIND_ICONS.replaceAll}</button>
      </div>
    </div>
  `;
}
