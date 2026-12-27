// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a theme paints beside the recoloured style sheets (part of app-themes.ts): the regions VS Code paints on
// their own, the terminal, the editors and highlighted code.
import { accentOf, baseOf } from './app-themes-base';
import { byte, legible, luminance, mix, over, ratio, readableOn, rgba, themeColor, toHex, withAlpha } from './app-themes-color';
import type { AppTheme, Base, CodeKind, CodeTokenStyle, EditorPalette, Recolor, Region, RegionColors, Rgba, SyntaxKind, TerminalPalette } from './app-themes-types';

// ── Palettes ───────────────────────────────────────────────────────

type Colors = AppTheme['colors'];

/** The first of the values that is set, else ''. */
const first = (...values: (string | false | undefined)[]): string => values.reduce<string>((found, value) => found || value || '', '');

/** How a region's colours are made over a theme's base. */
function regionTools(base: Base, c: Colors) {
  const solid = (value: string): Rgba => over(themeColor(value), base.bg);
  const opaque = (value: string, under: string = c['editor.background']): string => (themeColor(value).a >= 1 ? value : toHex(over(themeColor(value), solid(under))));
  const textOn = (value: string, background: string, min: number = 3): string => {
    const back = solid(background);
    const front = over(themeColor(value), back);
    if (ratio(front, back) >= min) return value;
    return toHex(legible(front, [back], min, luminance(back) > 0.18));
  };
  return { base, c, solid, opaque, textOn };
}

type Tools = ReturnType<typeof regionTools>;
/** What the regions share. */
interface Shared {
  background: string;
  foreground: string;
  border: string;
  accent: string;
}

/**
 * The line between the regions. panel.border can be an accent line (Dracula's
 * purple) that VS Code draws around the panel alone: it separates the other
 * regions only when it is as quiet as a separator.
 */
function regionBorder({ base, c }: Tools): string {
  const contrast = base.hc ? c.contrastBorder : undefined;
  const quiet = (value: string | undefined): string | undefined => (value && ratio(over(themeColor(value), base.bg), base.bg) < 2.5 ? value : undefined);
  return first(contrast, c['sideBar.border'], quiet(c['panel.border']), toHex(mix(base.bg, base.fg, 0.16)));
}

/** The selected row of a list and the text on it. */
function selectionRegion({ base, c, solid, textOn }: Tools, { foreground, accent }: Shared): RegionColors['selection'] {
  const sideBar = c['sideBar.background'];
  const listed = c['list.activeSelectionBackground'];
  const listSelection = first(listed, c['editor.selectionBackground']);
  // A high contrast theme outlines a selected row instead of filling it with its editor's solid
  // selection, and a selection all but the side bar's own colour (Solarized Light) would not
  // show: a tint of the accent for both.
  const shows = base.hc ? Boolean(listed) : ratio(over(themeColor(listSelection), solid(sideBar)), solid(sideBar)) >= 1.1;
  const tint = base.hc ? 0.3 : 0.22;
  const selection = shows ? listSelection : toHex(withAlpha(themeColor(accent), tint));
  const selectionSolid = toHex(over(themeColor(selection), solid(sideBar)));
  const selectionText = first(shows && c['list.activeSelectionForeground'], c['sideBar.foreground'], foreground);
  return { background: selection, foreground: textOn(selectionText, selectionSolid) };
}

function activityBarRegion({ c, textOn }: Tools, border: string, recolor: Recolor): RegionColors['activityBar'] {
  return {
    background: c['activityBar.background'],
    foreground: textOn(c['activityBar.foreground'], c['activityBar.background']),
    inactiveForeground: first(c['activityBar.inactiveForeground'], recolor.color('#7a7a90')),
    border: first(c['activityBar.border'], border),
  };
}

function titlebarRegion({ c, textOn }: Tools, border: string): Region {
  return {
    background: c['titleBar.activeBackground'],
    foreground: textOn(first(c['titleBar.activeForeground'], c['sideBar.foreground']), c['titleBar.activeBackground']),
    border: first(c['titleBar.border'], border),
  };
}

function tabsRegion({ c, opaque, textOn }: Tools, { foreground, border, accent }: Shared): RegionColors['tabs'] {
  const bar = opaque(c['editorGroupHeader.tabsBackground']);
  const activeTab = opaque(c['tab.activeBackground'], bar);
  const inactiveTab = opaque(c['tab.inactiveBackground'], bar);
  const tabText = c['tab.activeForeground'] || foreground;
  return {
    bar,
    activeBackground: activeTab,
    activeForeground: textOn(tabText, activeTab),
    inactiveBackground: inactiveTab,
    inactiveForeground: textOn(first(c['tab.inactiveForeground'], c['sideBar.foreground']), inactiveTab),
    border: first(c['tab.border'], border),
    activeBorder: first(c['tab.activeBorderTop'], c['tab.activeBorder'], accent),
  };
}

/** The panel, the floating widgets and the fields. */
function surfaceRegions({ c, opaque, textOn }: Tools, { foreground, border }: Shared, recolor: Recolor): Pick<RegionColors, 'panel' | 'widget' | 'input'> {
  const panel = opaque(c['panel.background']);
  const input = opaque(c['input.background']);
  const widget = opaque(first(c['editorWidget.background'], c['sideBar.background']));
  return {
    panel: { background: panel, foreground: textOn(foreground, panel), border: first(c['panel.border'], border) },
    widget: { background: widget, foreground: textOn(foreground, widget), border: first(c['editorWidget.border'], border) },
    input: {
      background: input,
      foreground: textOn(first(c['input.foreground'], foreground), input),
      border: first(c['input.border'], border),
      placeholder: recolor.color('#6a6a80'),
    },
  };
}

function buttonRegion({ base, c, opaque, textOn }: Tools): RegionColors['button'] {
  const contrast = base.hc ? c.contrastBorder : undefined;
  const button = opaque(c['button.background']);
  const buttonText = first(c['button.foreground'], readableOn(button));
  return {
    background: button,
    foreground: textOn(buttonText, button),
    hoverBackground: opaque(first(c['button.hoverBackground'], toHex(mix(themeColor(button), base.fg, 0.12)))),
    border: first(c['button.border'], contrast, 'transparent'),
  };
}

function badgeRegion({ c, opaque, textOn }: Tools, { background, accent }: Shared): RegionColors['badge'] {
  const badge = opaque(first(c['badge.background'], c['activityBarBadge.background'], accent));
  const badgeText = first(c['badge.foreground'], c['activityBarBadge.foreground'], readableOn(badge, background));
  return { background: badge, foreground: textOn(badgeText, badge) };
}

/**
 * The colours of the regions VS Code paints on their own, with fallbacks for
 * what a theme does not set (`recolor` is the theme's). Backgrounds are the
 * theme's, and opaque: a translucent one is painted over what is behind it. A
 * text colour that would not read on its background is adjusted. Selection,
 * hover and borders may be translucent, as the theme has them.
 */
function regionColorsOf(theme: AppTheme, recolor: Recolor): RegionColors {
  const base = baseOf(theme);
  const c = theme.colors;
  const tools = regionTools(base, c);
  const { textOn } = tools;
  const background = c['editor.background'];
  const foreground = textOn(c['editor.foreground'], background, 4.5);
  const border = regionBorder(tools);
  const accent = accentOf(theme);
  const shared: Shared = { background, foreground, border, accent };
  const sideBar = c['sideBar.background'];
  const { panel, widget, input } = surfaceRegions(tools, shared, recolor);
  return {
    light: base.light,
    highContrast: base.hc,
    background,
    foreground,
    mutedForeground: recolor.color('#8a8aa0'),
    accent,
    border,
    focus: c.focusBorder,
    sidebar: { background: sideBar, foreground: textOn(c['sideBar.foreground'], sideBar), border: first(c['sideBar.border'], border) },
    activityBar: activityBarRegion(tools, border, recolor),
    titlebar: titlebarRegion(tools, border),
    tabs: tabsRegion(tools, shared),
    statusBar: {
      background: c['statusBar.background'],
      foreground: textOn(c['statusBar.foreground'], c['statusBar.background']),
      border: first(c['statusBar.border'], border),
    },
    panel,
    widget,
    input,
    button: buttonRegion(tools),
    badge: badgeRegion(tools, shared),
    selection: selectionRegion(tools, shared),
    hover: { background: first(c['list.hoverBackground'], toHex(withAlpha(base.fg, 0.08))) },
  };
}

/** `selection`, made translucent when text on it would not read. */
function readableSelection(selection: string, text: Rgba, bg: Rgba): string {
  const parsed = themeColor(selection);
  if (ratio(text, over(parsed, bg)) >= 3) return selection;
  return toHex(withAlpha(parsed, parsed.a * 0.35));
}

/** The theme of an xterm.js terminal (ITheme); null for the default theme. */
function terminalPalette(theme: AppTheme): TerminalPalette;
function terminalPalette(theme: AppTheme | null): TerminalPalette | null;
function terminalPalette(theme: AppTheme | null): TerminalPalette | null {
  if (!theme) return null;
  const base = baseOf(theme);
  const c = theme.colors;
  const background = c['terminal.background'] || c['editor.background'];
  const back = over(themeColor(background), base.bg);
  const foreground = toHex(over(themeColor(c['terminal.foreground'] || c['editor.foreground']), back));
  const selection = c['editor.selectionBackground'];
  // High contrast themes keep a solid selection and recolour the text on it, as VS Code does.
  const selected = base.hc ? { selectionBackground: selection, selectionForeground: base.light ? '#ffffff' : '#000000' } : { selectionBackground: readableSelection(selection, themeColor(foreground), back) };
  const [black, red, green, yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite] = theme.ansi;
  return {
    background,
    foreground,
    cursor: toHex(over(themeColor(c['editorCursor.foreground'] || foreground), back)),
    cursorAccent: background,
    ...selected,
    selectionInactiveBackground: c['editor.inactiveSelectionBackground'] || toHex(withAlpha(themeColor(selected.selectionBackground), themeColor(selected.selectionBackground).a * 0.6)),
    black,
    brightBlack,
    red,
    brightRed,
    green,
    brightGreen,
    yellow,
    brightYellow,
    blue,
    brightBlue,
    magenta,
    brightMagenta,
    cyan,
    brightCyan,
    white,
    brightWhite,
  };
}

// Which of a theme's syntax colours each kind of code takes: Lezer tags
// ("name" or "modifier(name)", see lezerTags), the same for the editors
// (CodeMirror's HighlightStyle) and the phone's highlighter.
const CODE_RULES: [CodeKind, string[], CodeTokenStyle?][] = [
  ['keyword', ['keyword', 'operatorKeyword', 'modifier', 'self']],
  ['control', ['controlKeyword', 'moduleKeyword']],
  ['variable', ['name', 'deleted', 'character', 'macroName', 'propertyName', 'definition(name)']],
  ['string', ['processingInstruction', 'string', 'inserted', 'special(string)', 'attributeValue', 'monospace']],
  ['function', ['function(variableName)', 'function(propertyName)', 'function(definition(variableName))', 'labelName', 'annotation']],
  ['constant', ['color', 'constant(name)', 'standard(name)', 'atom', 'bool', 'special(variableName)']],
  ['type', ['typeName', 'className', 'namespace']],
  ['number', ['number', 'changed']],
  ['operator', ['operator']],
  ['tag', ['tagName']],
  ['attribute', ['attributeName']],
  ['regex', ['url', 'escape', 'regexp']],
  ['comment', ['comment'], { fontStyle: 'italic' }],
  ['comment', ['meta']],
  ['foreground', ['separator']],
  [null, ['strong'], { fontWeight: 'bold' }],
  [null, ['emphasis'], { fontStyle: 'italic' }],
  ['regex', ['link'], { textDecoration: 'underline' }],
  ['keyword', ['heading'], { fontWeight: 'bold' }],
  ['invalid', ['invalid']],
  [null, ['strikethrough'], { textDecoration: 'line-through' }],
];

/** The style of each kind of code: the theme's colour, comments in italics. */
const tokenStyles = (s: AppTheme['syntax']): Record<SyntaxKind, CodeTokenStyle> => ({
  comment: { color: s.comment, fontStyle: 'italic' },
  keyword: { color: s.keyword },
  control: { color: s.control },
  string: { color: s.string },
  number: { color: s.number },
  constant: { color: s.constant },
  function: { color: s.function },
  variable: { color: s.variable },
  type: { color: s.type },
  operator: { color: s.operator },
  tag: { color: s.tag },
  attribute: { color: s.attribute },
  regex: { color: s.regex },
  invalid: { color: s.invalid },
});

/** The line of the cursor is drawn over the selection, so it must let it show:
 * an opaque colour becomes the translucent one that looks the same on the background. */
function lineHighlightOf(c: AppTheme['colors'], base: Base): string {
  const lineHighlight = c['editor.lineHighlightBackground'] || toHex(withAlpha(base.fg, 0.05));
  const line = themeColor(lineHighlight);
  if (line.a < 1) return lineHighlight;
  const twice = (k: 'r' | 'g' | 'b'): number => byte(line[k] * 2 - base.bg[k]);
  return toHex(rgba(twice('r'), twice('g'), twice('b'), 0.5));
}

/** The lines and boxes around the code. */
function frameColors(c: AppTheme['colors'], base: Base): { widgetBackground: string; border: string; lineNumber: string } {
  return {
    widgetBackground: c['editorWidget.background'] || c['sideBar.background'],
    border: c.contrastBorder || c['editorWidget.border'] || c['panel.border'] || toHex(mix(base.bg, base.fg, 0.16)),
    lineNumber: c['editorLineNumber.foreground'] || toHex(mix(base.bg, base.fg, 0.45)),
  };
}

/** The cursor, the line numbers and the guides, where a theme has its own. */
function markColors(c: AppTheme['colors'], base: Base, foreground: string): { cursor: string; lineNumberActive: string; indentGuide: string } {
  return {
    cursor: c['editorCursor.foreground'] || foreground,
    lineNumberActive: c['editorLineNumber.activeForeground'] || foreground,
    indentGuide: c['editorIndentGuide.background'] || toHex(withAlpha(base.fg, 0.14)),
  };
}

/**
 * The colours of the editors and of highlighted code; null for the default
 * theme. `tokens` has a style per kind of code, `rules` the same by Lezer tag.
 */
function editorPalette(theme: AppTheme): EditorPalette;
function editorPalette(theme: AppTheme | null): EditorPalette | null;
function editorPalette(theme: AppTheme | null): EditorPalette | null {
  if (!theme) return null;
  const base = baseOf(theme);
  const c = theme.colors;
  const accent = themeColor(accentOf(theme));
  const background = c['editor.background'];
  const foreground = toHex(base.fg);
  const selection = readableSelection(c['editor.selectionBackground'], base.fg, base.bg);
  const faded = (color: string, k: number): string => toHex(withAlpha(themeColor(color), themeColor(color).a * k));
  const lineHighlight = lineHighlightOf(c, base);
  const { widgetBackground, border, lineNumber } = frameColors(c, base);
  const { cursor, lineNumberActive, indentGuide } = markColors(c, base, foreground);
  return {
    dark: !base.light,
    background,
    foreground,
    cursor,
    selection,
    selectionInactive: c['editor.inactiveSelectionBackground'] || faded(selection, 0.6),
    selectionMatch: faded(selection, 0.5),
    lineHighlight,
    gutterBackground: background,
    lineNumber,
    lineNumberActive,
    indentGuide,
    matchingBracket: toHex(withAlpha(base.fg, 0.18)),
    searchMatch: toHex(withAlpha(accent, 0.25)),
    searchMatchSelected: toHex(withAlpha(accent, 0.45)),
    markedLine: toHex(withAlpha(accent, 0.22)),
    accent: toHex(accent),
    border,
    widget: { background: widgetBackground, foreground, border },
    tokens: tokenStyles(theme.syntax),
    rules: CODE_RULES.map(([kind, tags, extra]) => ({
      tags: [...tags],
      style: { ...(kind ? { color: kind === 'foreground' ? foreground : theme.syntax[kind] } : null), ...extra },
    })),
  };
}

/** The rules of editorPalette without a theme's colours, in the same order: { kind, tags }. */
function codeRules(): { kind: CodeKind; tags: string[] }[] {
  return CODE_RULES.map(([kind, tags]) => ({ kind, tags: [...tags] }));
}

export { regionColorsOf, terminalPalette, editorPalette, codeRules };
