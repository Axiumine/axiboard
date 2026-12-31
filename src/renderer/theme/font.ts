// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// font — the fonts of the whole app (Settings > Application > Interface
// Font and Code Font), the terminals apart: they keep their own. The style
// sheets draw the app's text with var(--ui-font, <the app's own stack>) and its
// fixed-width text with var(--mono-font, <the app's own stack>); this sets the
// two on <html>, in every window, from a copy of the choices kept in
// localStorage. The settings themselves are `uiFont` and `codeFont` in the
// global settings: AppFont.sync() brings the copies in line with them, and the
// other windows follow through the `storage` event.
//
// With 'default' nothing is set, and the app looks as it always has. The fonts
// the app carries are declared in app-font.css; Visual Studio Code's are the
// ones of the system, which it draws with by default.
import type { AppFontApi, FontSetting, ThemeWindow } from './types';
import { maybe } from '../../common/maybe';
import { present } from '../../common/present';

const DEFAULT = 'default';
const KINDS: Record<FontSetting, { variable: string; attribute: string; stacks: Record<string, string> }> = {
  uiFont: {
    variable: '--ui-font',
    attribute: 'data-ui-font',
    stacks: {
      inter: "'Inter Variable', Inter, sans-serif",
      // Visual Studio Code's workbench: macOS, Windows, Linux.
      vscode: "-apple-system, BlinkMacSystemFont, 'Segoe WPC', 'Segoe UI', system-ui, 'Ubuntu', 'Droid Sans', sans-serif",
    },
  },
  codeFont: {
    variable: '--mono-font',
    attribute: 'data-code-font',
    stacks: {
      jetbrainsMono: "'JetBrains Mono Variable', 'JetBrains Mono', monospace",
      firaCode: "'Fira Code Variable', 'Fira Code', monospace",
      sourceCodePro: "'Source Code Pro Variable', 'Source Code Pro', monospace",
      inconsolata: "'Inconsolata Variable', 'Inconsolata', monospace",
      // Visual Studio Code's editor: macOS, Windows, Linux.
      vscode: "Menlo, Monaco, Consolas, 'Droid Sans Mono', monospace",
    },
  },
};
const SETTINGS: FontSetting[] = ['uiFont', 'codeFont'];

const storageKey = (setting: FontSetting) => `axiboard.${setting}`;

/** A choice the setting accepts; anything else is the default. */
function normalize(setting: FontSetting, id: unknown): string {
  const name = String(id);
  return Object.hasOwn(KINDS[setting].stacks, name) ? name : DEFAULT;
}

// What draws or measures text by itself (the editors) listens to 'app-font-changed'.
function announce(win: ThemeWindow): void {
  try {
    win.dispatchEvent(new win.CustomEvent('app-font-changed'));
  } catch (err) {
    console.warn('[app-font]', err);
  }
}

/** Sets or clears the setting's variable and attribute on <html>. */
function drawChoice(root: HTMLElement, setting: FontSetting, choice: string): void {
  const { variable, attribute, stacks } = KINDS[setting];
  if (choice === DEFAULT) {
    root.style.removeProperty(variable);
    root.removeAttribute(attribute);
  } else {
    root.style.setProperty(variable, present(stacks[choice], 'the fonts of the choice'));
    root.setAttribute(attribute, choice);
  }
}

function stored(win: ThemeWindow, setting: FontSetting): string | null {
  try {
    return win.localStorage.getItem(storageKey(setting));
  } catch {
    return null;
  }
}

function remember(win: ThemeWindow, setting: FontSetting, choice: string): void {
  try {
    if (choice === DEFAULT) win.localStorage.removeItem(storageKey(setting));
    else win.localStorage.setItem(storageKey(setting), choice);
  } catch {
    /* as before */
  }
}

/** Set window.AppFont and paint the stored choices. */
export function installFont(win: ThemeWindow): AppFontApi {
  const document = win.document;
  const shown: Record<FontSetting, string> = { uiFont: DEFAULT, codeFont: DEFAULT };

  function paint(setting: FontSetting, id: unknown): string {
    const choice = normalize(setting, id);
    if (choice === shown[setting]) return choice;
    shown[setting] = choice;
    drawChoice(document.documentElement, setting, choice);
    announce(win);
    return choice;
  }

  for (const setting of SETTINGS) paint(setting, stored(win, setting));
  win.addEventListener('storage', (e) => {
    for (const setting of SETTINGS) if (e.key === storageKey(setting)) paint(setting, e.newValue);
  });
  // A font file arrives after the text that asks for it: its widths are new then.
  // A document may have no FontFaceSet (jsdom's has none), whatever the type says.
  maybe(document.fonts)?.addEventListener('loadingdone', () => announce(win));

  const api: AppFontApi = {
    DEFAULT,
    SETTINGS: [...SETTINGS],
    /** The choices of a setting, the default first. */
    choices: (setting) => [DEFAULT, ...Object.keys(KINDS[setting].stacks)],
    normalize,
    /** The choice this window shows. */
    current: (setting) => shown[setting],
    /** Show a font here and in every other window (the caller saves the setting). */
    apply(setting, id) {
      const choice = paint(setting, id);
      remember(win, setting, choice);
      return choice;
    },
    /** At start and when the settings change elsewhere: the saved ones win over the copies. */
    sync(globalSettings) {
      for (const setting of SETTINGS) {
        const choice = normalize(setting, globalSettings && globalSettings[setting]);
        if (choice !== normalize(setting, stored(win, setting))) this.apply(setting, choice);
      }
    },
  };
  win.AppFont = api;
  return api;
}
