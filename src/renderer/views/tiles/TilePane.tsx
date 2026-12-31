// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A split pane's content in React: the header (dot, name, id head and tail,
// spacer, state in words, IDE Emulation, the buttons) over the body, which shows
// "state · Resume" while the pane has no terminal. Same elements, classes,
// attributes and text as the legacy tile-view.js built with createElement.
//
// The `.tile-pane` div is made by createTilePane (tile-view.ts), which mounts
// this into it with mountIsland(pane, ..., { sync: true }): React draws the
// header and the body as the pane's two children. What other code sets on those
// elements by hand stays out of React's props, so a render never overwrites it:
// header.draggable and its dragstart listener (tilePaneFor) and the Resume
// button's `disabled` (resumeTilePane).
//
// `.tile-pane-body` is a <TerminalSlot> (terminal/TerminalSlot.tsx) that holds
// the session's existing terminal: it takes it when the pane is filled
// (claimTilePaneTerminal: fillTilePane, the Overview's dock), never on mount,
// so a pane leaves a terminal in an Overview card until then; the pane's own
// ResizeObserver fits it (`fit={false}`). The body has no React children while
// the pane has a terminal.
//
// What the legacy code set imperatively after the first paint is `painted`
// here: null until the first paint, so no attribute that legacy code set only
// when painting (the status title, the id spans and title, aria-pressed,
// hidden, the window button's label) is there before it.
import type { MouseEvent } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { TerminalSlot } from '../../terminal/TerminalSlot';
import { terminalRegistry } from '../../terminal/registry';
import { canAsk } from '../agent-profiles/ask-dialog';
import { AskReturn } from '../agent-profiles/AskReturn';
import { ResumeNote } from '../agent-profiles/QualityBar';

/** What one paint says of a pane's session (paintTilePaneState). */
export interface TilePanePaint {
  /** The dot: busy (mid-turn), running or stopped. */
  dot: 'busy' | 'running' | 'stopped';
  /** The pty runs: the state word and the status span's class. */
  running: boolean;
  /** The state in words: Running, Running · IDE off, Stopped. */
  label: string;
  /** The status span's tooltip: why the IDE is off, or empty. */
  statusTitle: string;
  /** The session id as painted: the head always, the tail when the pane is wide, all in the tooltip. */
  id: string;
  /** IDE Emulation is on. */
  ide: boolean;
  /** Which buttons the session has. */
  commands: boolean;
  improve: boolean;
  window: boolean;
  split: boolean;
  stop: boolean;
  /** The window button says Show window instead of Open in new window. */
  windowOpen: boolean;
  /** Browse files is pressed (the panel of this session is open). */
  filesOpen: boolean;
  /** Maximize is pressed (the pane fills the layout). */
  zoomed: boolean;
}

/** What the React content draws; patched by renderTilePane. */
export interface TilePaneModel {
  /** The name span's text. */
  name: string;
  /** The body shows "state · Resume" (the pane has no terminal). */
  stopped: boolean;
  /** The last paint; null until the first. */
  painted: TilePanePaint | null;
}

/** The SVG (or empty) each button shows, made once when the pane is. */
export interface TilePaneIcons {
  commands: string;
  improve: string;
  ask: string;
  files: string;
  window: string;
  split: string;
  max: string;
  remove: string;
  stop: string;
  more: string;
}

/** What the content calls: each button gets itself (the menus anchor to it), the header the event. */
export interface TilePaneHandlers {
  commands: (button: HTMLButtonElement) => void;
  improve: (button: HTMLButtonElement) => void;
  ask: (button: HTMLButtonElement) => void;
  files: (button: HTMLButtonElement) => void;
  window: (button: HTMLButtonElement) => void;
  split: (button: HTMLButtonElement) => void;
  max: (button: HTMLButtonElement) => void;
  remove: (button: HTMLButtonElement) => void;
  stop: (button: HTMLButtonElement) => void;
  more: (button: HTMLButtonElement) => void;
  resume: (button: HTMLButtonElement) => void;
  headerClick: (e: MouseEvent<HTMLElement>) => void;
  headerDoubleClick: (e: MouseEvent<HTMLElement>) => void;
  headerContextMenu: (e: MouseEvent<HTMLElement>) => void;
}

export interface TilePaneConfig {
  icons: TilePaneIcons;
  /** The Browse files button is hidden (the pane's actions have no `files`). */
  filesHidden: boolean;
  handlers: TilePaneHandlers;
}

interface TileButtonProps {
  name: string;
  title: string;
  icon: string;
  hidden?: boolean | undefined;
  active?: boolean;
  pressed?: boolean | undefined;
  onPress: (button: HTMLButtonElement) => void;
}

/** A header button: a press stops there, as the legacy tileButton did. */
function TileButton({ name, title, icon, hidden, active, pressed, onPress }: Readonly<TileButtonProps>) {
  return (
    <button
      type="button"
      className={`tile-btn tile-btn-${name}${active ? ' active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      hidden={hidden}
      onClick={(e) => {
        e.stopPropagation();
        onPress(e.currentTarget);
      }}
      // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG, from its tables or written in paneIcons
      dangerouslySetInnerHTML={{ __html: icon }}
    />
  );
}

/** The terminal the body holds: whose, and how many times the pane has taken it (TerminalSlot's claim). */
export interface TilePaneSlot {
  id: string;
  claim: number;
}

const NO_SLOT: TilePaneSlot = { id: '', claim: 0 };

type PaneProps = Readonly<{ model: TilePaneModel; config: TilePaneConfig }>;

/** Hidden as the last paint says (the session has no such thing); left to the markup before the first. */
const hiddenWithout = (p: TilePanePaint | null, has: 'ide' | 'commands' | 'improve' | 'window' | 'split' | 'stop') => (p ? !p[has] : undefined);

/** The state in a word; nothing before the first paint. */
function stateWord(p: TilePanePaint | null): string {
  if (!p) return '';
  return p.running ? 'Running' : 'Stopped';
}

/** The dot, name, id, state in words and IDE Emulation. */
function PaneTitle({ name, p }: Readonly<{ name: string; p: TilePanePaint | null }>) {
  return (
    <>
      <span className={`tile-pane-dot grid-card-dot ${p ? p.dot : 'stopped'}`} />
      <span className="tile-pane-name">{name}</span>
      <span className="tile-pane-id" title={p ? p.id : undefined}>
        {p && (
          <>
            <span className="tile-pane-id-head">{p.id.slice(0, 8)}</span>
            <span className="tile-pane-id-tail">{p.id.slice(8)}</span>
          </>
        )}
      </span>
      <span className="tile-pane-spacer" />
      {p && p.split ? <AskReturn key={p.id} sessionId={p.id} /> : null}
      <span className={`tile-pane-status ${p && p.running ? 'running' : 'stopped'}`} title={p ? p.statusTitle : undefined}>
        {p ? p.label : ''}
      </span>
      <span className="tile-pane-ide mcp-toggle enabled" title="IDE Emulation is active. Go to Global Settings to disable." hidden={hiddenWithout(p, 'ide')}>
        IDE Emulation
      </span>
    </>
  );
}

/** The session's buttons, ⋯ last. */
function PaneButtons({ model, config }: PaneProps) {
  const { icons, handlers } = config;
  const p = model.painted;
  const windowLabel = p && p.windowOpen ? 'Show window' : 'Open in new window';
  return (
    <>
      <TileButton name="commands" title="Commands" icon={icons.commands} hidden={hiddenWithout(p, 'commands')} onPress={handlers.commands} />
      <TileButton name="improve" title="Improve prompt" icon={icons.improve} hidden={hiddenWithout(p, 'improve')} onPress={handlers.improve} />
      <TileButton name="ask" title="Ask an agent" icon={icons.ask} hidden={!canAsk() || hiddenWithout(p, 'split')} onPress={handlers.ask} />
      <TileButton name="files" title="Browse project files" icon={icons.files} hidden={config.filesHidden} active={!!p && p.filesOpen} pressed={p ? p.filesOpen : undefined} onPress={handlers.files} />
      <TileButton name="window" title={windowLabel} icon={icons.window} hidden={hiddenWithout(p, 'window')} onPress={handlers.window} />
      <TileButton name="split" title="Split" icon={icons.split} hidden={hiddenWithout(p, 'split')} onPress={handlers.split} />
      <TileButton name="max" title="Maximize" icon={icons.max} active={!!p && p.zoomed} onPress={handlers.max} />
      <TileButton name="remove" title="Remove from split" icon={icons.remove} onPress={handlers.remove} />
      <TileButton name="stop" title="Stop session" icon={icons.stop} hidden={hiddenWithout(p, 'stop')} onPress={handlers.stop} />
      <TileButton name="more" title="More" icon={icons.more} onPress={handlers.more} />
    </>
  );
}

export function TilePaneContent({ model, config, slot = NO_SLOT }: Readonly<{ model: TilePaneModel; config: TilePaneConfig; slot?: TilePaneSlot }>) {
  const { handlers } = config;
  const p = model.painted;
  return (
    <>
      <div className="tile-pane-header" onClick={handlers.headerClick} onDoubleClick={handlers.headerDoubleClick} onContextMenu={handlers.headerContextMenu}>
        <PaneTitle name={model.name} p={p} />
        <PaneButtons model={model} config={config} />
      </div>
      {p && p.split ? <ResumeNote key={p.id} sessionId={p.id} /> : null}
      <TerminalSlot id={slot.id} claim={slot.claim} fit={false} className="tile-pane-body">
        {model.stopped && (
          <div className="tile-pane-stopped">
            <span className="tile-pane-state">{stateWord(p)}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              className="tile-resume-btn"
              onClick={(e) => {
                e.stopPropagation();
                handlers.resume(e.currentTarget);
              }}
            >
              Resume
            </button>
          </div>
        )}
      </TerminalSlot>
    </>
  );
}

interface PaneEntry {
  config: TilePaneConfig;
  model: TilePaneModel;
  slot: TilePaneSlot;
}
const panes = new WeakMap<Element, PaneEntry>();

function draw(pane: HTMLElement, entry: PaneEntry): void {
  mountIsland(pane, <TilePaneContent model={entry.model} config={entry.config} slot={entry.slot} />, { sync: true });
}

/** Mounts the content into the pane `.tile-pane` div, before it is painted. */
export function mountTilePane(pane: HTMLElement, config: TilePaneConfig): void {
  const entry: PaneEntry = { config, model: { name: '', stopped: false, painted: null }, slot: NO_SLOT };
  panes.set(pane, entry);
  draw(pane, entry);
}

/** Renders the pane again with `patch` applied to what it draws, before returning; false when the pane has no content (disposed). */
export function renderTilePane(pane: HTMLElement, patch: Partial<TilePaneModel>): boolean {
  const entry = panes.get(pane);
  if (!entry) return false;
  entry.model = { ...entry.model, ...patch };
  draw(pane, entry);
  return true;
}

/**
 * The pane's body (its TerminalSlot) takes the session's terminal now, wherever
 * it is: the same xterm moves into `.tile-pane-body`, at its end, with no fit
 * (the pane's ResizeObserver fits it). False when the pane has no content.
 */
export function claimTilePaneTerminal(pane: HTMLElement, id: string): boolean {
  const entry = panes.get(pane);
  if (!entry) return false;
  entry.slot = { id, claim: entry.slot.claim + 1 };
  draw(pane, entry);
  return true;
}

/**
 * The pane's body gives its terminal back to `to` (#terminals): the slot's
 * ownership ends. A terminal the body holds that the slot does not own (put
 * there by other code) goes there too. True when one was in the body.
 */
export function releaseTilePaneTerminal(pane: HTMLElement, to: Node): boolean {
  const body = pane.querySelector('.tile-pane-body');
  const container = body?.querySelector<HTMLElement>(':scope > .terminal-container');
  if (!body || !container) return false;
  return terminalRegistry.giveBack(container, body, { to });
}

/** What the pane draws now. */
export function tilePaneModel(pane: HTMLElement): TilePaneModel | null {
  return panes.get(pane)?.model ?? null;
}

/** Takes the content out of the pane (disposeTilePane). */
export function unmountTilePane(pane: HTMLElement): void {
  panes.delete(pane);
  unmountIsland(pane);
}
