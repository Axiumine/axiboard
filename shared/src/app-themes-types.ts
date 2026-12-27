// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of the app themes (app-themes.ts): a theme, what it paints and the maths behind it.
import type * as DATA from './app-theme-data';

type AppThemeType = 'dark' | 'light' | 'hcDark' | 'hcLight';

interface AppThemeInfo {
  id: string;
  name: string;
  category: 'builtin' | 'community';
  type: AppThemeType;
}

type SyntaxKind = 'comment' | 'keyword' | 'control' | 'string' | 'number' | 'constant' | 'function' | 'variable' | 'type' | 'operator' | 'tag' | 'attribute' | 'regex' | 'invalid';

interface AppTheme extends AppThemeInfo {
  /** The theme's VS Code colours, by their keys ('editor.background' …). */
  readonly colors: Readonly<DATA.ThemeData['colors']>;
  readonly syntax: Readonly<Record<SyntaxKind, string>>;
  /** The 16 ANSI terminal colours: black … white, then the bright ones. */
  readonly ansi: Readonly<DATA.ThemeData['ansi']>;
}

interface Recolor {
  /**
   * One literal colour of the app in the theme's terms. `property` (CSS or React
   * Native name, e.g. 'borderColor') lets high contrast themes give borders
   * their own colour. var(), currentColor, transparent and relative colours come
   * back as they are. A hex colour comes back as hex, a function as a function.
   */
  color<T>(value: T, property?: string): T;
  /**
   * A style sheet, a list of declarations or a single value, recoloured: only
   * the colours in its values (also those var() falls back on), `--accent`, and
   * `color-scheme: dark` on light themes.
   */
  text<T>(css: T): T;
}

interface Region {
  background: string;
  foreground: string;
  border: string;
}

interface RegionColors {
  light: boolean;
  highContrast: boolean;
  /** The main area (the editor's background in VS Code). */
  background: string;
  foreground: string;
  mutedForeground: string;
  accent: string;
  border: string;
  focus: string;
  sidebar: Region;
  activityBar: Region & { inactiveForeground: string };
  titlebar: Region;
  tabs: {
    bar: string;
    activeBackground: string;
    activeForeground: string;
    inactiveBackground: string;
    inactiveForeground: string;
    border: string;
    activeBorder: string;
  };
  statusBar: Region;
  panel: Region;
  widget: Region;
  input: Region & { placeholder: string };
  /** `border` is 'transparent' when the theme draws none. */
  button: Region & { hoverBackground: string };
  badge: { background: string; foreground: string };
  selection: { background: string; foreground: string };
  hover: { background: string };
}

/** The theme of an xterm.js terminal. */
interface TerminalPalette {
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selectionBackground: string;
  /** High contrast themes only. */
  selectionForeground?: string;
  selectionInactiveBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

interface CodeTokenStyle {
  color?: string;
  fontStyle?: 'italic';
  fontWeight?: 'bold';
  textDecoration?: 'underline' | 'line-through';
}

interface CodeRule {
  /** Lezer tags by name, 'name' or 'modifier(name)': see lezerTags. */
  tags: string[];
  style: CodeTokenStyle;
}

interface EditorPalette {
  dark: boolean;
  background: string;
  /** Also the colour of code no rule colours. */
  foreground: string;
  cursor: string;
  selection: string;
  selectionInactive: string;
  selectionMatch: string;
  /** Translucent: it is drawn over the selection. */
  lineHighlight: string;
  gutterBackground: string;
  lineNumber: string;
  lineNumberActive: string;
  indentGuide: string;
  matchingBracket: string;
  searchMatch: string;
  searchMatchSelected: string;
  /** The line a search result or a link points at. */
  markedLine: string;
  accent: string;
  border: string;
  widget: Region;
  tokens: Record<SyntaxKind, CodeTokenStyle>;
  /** In order, for CodeMirror's HighlightStyle.define or Lezer's tagHighlighter. */
  rules: CodeRule[];
}

// Internal shapes of the colour maths and of the mapping.
interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}
interface Lab {
  L: number;
  A: number;
  B: number;
}
interface Lch {
  L: number;
  C: number;
  h: number;
}
interface Base {
  light: boolean;
  hc: boolean;
  bg: Rgba;
  fg: Rgba;
  end: Rgba;
  surface1: Rgba;
  surface2: Rgba;
  backs: Rgba[];
  text: Rgba;
  strong: Rgba;
  contrastBorder: Rgba | null;
  /** Never none, from the darkest up. */
  anchors: [[number, Lab], ...[number, Lab][]];
}
interface FillInfo {
  accent?: true;
  paper?: true;
  color?: string;
}
interface Decl {
  property: string;
  value: string;
  start: number;
  end: number;
}
interface Block {
  selector: string;
  declarations: Decl[];
}
type CodeKind = SyntaxKind | 'foreground' | null;

/**
 * Where a colour of the app's style sheets sits, and what it is: what a theme
 * paints there depends only on this, and on the theme.
 * - `plain`, `border`: a literal colour (`text`), mapped as a colour of a border or not;
 * - `onFill`: grey, white or black text (`text`, of alpha `alpha`) on a solid fill: whatever reads on
 *   that fill (the accent, or the literal colour `fill.color`);
 * - `accentDecl`: the value of `--accent`, which becomes the theme's accent;
 * - `scheme`: the `dark` of `color-scheme`, which light themes make `light`.
 */
type Slot = { kind: 'plain'; text: string } | { kind: 'border'; text: string } | { kind: 'onFill'; text: string; alpha: number; fill: { accent: true } | { color: string } } | { kind: 'accentDecl'; text: string } | { kind: 'scheme'; text: string };

/** A colour of a style sheet: css.slice(start, end) is its slot's text. */
interface Use {
  start: number;
  end: number;
  slot: Slot;
}

export type { AppThemeType, AppThemeInfo, SyntaxKind, AppTheme, Recolor, Region, RegionColors, TerminalPalette, CodeTokenStyle, CodeRule, EditorPalette, Rgba, Lab, Lch, Base, FillInfo, Decl, Block, CodeKind, Slot, Use };
