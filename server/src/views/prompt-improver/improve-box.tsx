// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's "Improve prompt" window over the page: the prompt read from the session's terminal, to correct, the
// context for this run, then the rewrite with the original under it, and Try again, Copy, Insert and Replace.
import { sourceNote } from '@axiboard/shared/prompt-improver-apply';
import { cliLabel } from '@axiboard/shared/prompt-improver-model';
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding } from '../../ui/contract';
import { Button } from '../../ui/dialog-box';
import { useKeys } from '../../ui/hooks';
import { Scroll } from '../../ui/scroll';
import { Message } from '../../ui/state';
import { useStore } from '../../ui/store';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';
import { change, discard, improve, stop, typeIn, type Panel, type PanelDeps } from './panel';

interface Press {
  readonly label: string;
  readonly press: () => void;
}

interface Drawn {
  readonly panel: Panel;
  readonly deps: PanelDeps;
  /** Ends the window, and a run going on with it. */
  readonly leave: () => void;
}

const MODES = { recent: 'Prompt and the last turns', none: 'Prompt only' } as const;

function promptButtons({ panel, deps, leave }: Drawn): Press[] {
  return [panel.run ? { label: 'Stop', press: () => stop(deps) } : { label: 'Cancel', press: leave }, { label: `Context: ${MODES[panel.mode]}`, press: () => change(deps, { mode: panel.mode === 'recent' ? 'none' : 'recent' }) }, { label: panel.run ? 'Improving…' : 'Improve', press: () => improve(deps) }];
}

function resultButtons({ deps, leave }: Drawn, copy: () => void): Press[] {
  return [
    { label: 'Close', press: leave },
    { label: 'Try again', press: () => improve(deps) },
    { label: 'Copy', press: copy },
    { label: 'Insert', press: () => typeIn(deps, 'insert', leave) },
    { label: 'Replace in terminal', press: () => typeIn(deps, 'replace', leave) },
  ];
}

/** The keys: tab goes round the text, the original and the buttons; the desktop's Mod+Enter is ctrl+s. */
function keysOf(drawn: Drawn, { first, buttons }: { first: number; buttons: readonly Press[] }): KeyBinding[] {
  const { panel, deps, leave } = drawn;
  const count = first + buttons.length;
  const go = (by: number): void => change(deps, { at: (panel.at + by + count) % count });
  const button = buttons[panel.at - first];
  const how = panel.blocker ? 'insert' : 'replace';
  return [
    panel.run ? { key: 'escape', label: 'stop', run: () => stop(deps) } : { key: 'escape', label: 'close', run: leave },
    { key: 'tab', label: 'next', run: () => go(1) },
    { key: 'shift+tab', run: () => go(-1) },
    ...(button
      ? [
          { key: 'left', label: 'choose', run: () => go(-1) },
          { key: 'right', label: 'choose', run: () => go(1) },
          { key: 'return', label: 'press', run: button.press },
        ]
      : []),
    panel.run ? { key: 'ctrl+x', label: 'stop', run: () => stop(deps) } : { key: 'ctrl+r', label: 'improve', run: () => improve(deps) },
    panel.improved === null ? { key: 'ctrl+s', run: () => improve(deps) } : { key: 'ctrl+s', label: how, run: () => typeIn(deps, how, leave) },
  ];
}

/** Before the rewrite: where the text came from, and who rewrites it. */
function Before({ panel }: Readonly<{ panel: Panel }>): ReactNode {
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden">
      <Message text={sourceNote(panel.read)} />
      <Message text={`${cliLabel(panel.engine)} rewrites it with your subscription, out of sight.`} />
      {panel.run ? <Message text="Improving…" tone="accent" /> : null}
    </box>
  );
}

/** After it: the original, and what may be done with the rewrite. */
function After({ panel, focused }: Readonly<{ panel: Panel; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden">
      <Message text="Original prompt" tone={focused ? 'accent' : 'muted'} />
      <Scroll focused={focused} wrap>
        <text fg={theme.muted}>{panel.source}</text>
      </Scroll>
      <Message text={panel.blocker ?? 'Nothing is sent: check it in the terminal, then press Enter there.'} />
    </box>
  );
}

function titleOf({ improved, cli, engine, ms }: Panel): string {
  return improved === null ? `Prompt for ${cliLabel(cli)}` : `Improved prompt · ${cliLabel(engine)} · ${(ms / 1000).toFixed(1)} s`;
}

function Window(drawn: Drawn): ReactNode {
  const { panel, deps } = drawn;
  const theme = useTheme();
  const { height } = useTerminalDimensions();
  const copier = useCopy();
  const { improved } = panel;
  const after = improved !== null;
  const first = after ? 2 : 1;
  const buttons = improved === null ? promptButtons(drawn) : resultButtons(drawn, () => copier(improved.trim()));
  useKeys(true, keysOf(drawn, { first, buttons }));
  const write = (text: string): void => change(deps, after ? { improved: text } : { source: text });
  return (
    <box position="absolute" left={0} top={0} width="100%" height={height - 1} zIndex={80} border borderStyle="rounded" borderColor={theme.accent} backgroundColor={theme.raised} title=" Improve prompt " titleColor={theme.text} flexDirection="column" paddingLeft={1} paddingRight={1}>
      <Message text={`Goes into ${panel.title} · ${cliLabel(panel.cli)} · ${panel.folder}: the session this was opened for.`} />
      <Message text={titleOf(panel)} tone="accent" />
      <box flexDirection="row" flexShrink={0}>
        <TextField key={after ? 'improved' : 'source'} value={panel.improved ?? panel.source} onChange={write} focused={panel.at === 0 && !panel.run} multiline atStart={after} placeholder="The prompt" />
      </box>
      {after ? <After panel={panel} focused={panel.at === 1} /> : <Before panel={panel} />}
      {panel.error ? <Message text={panel.error} tone="danger" /> : null}
      <box flexDirection="row" flexWrap="wrap" flexShrink={0}>
        {buttons.map(({ label, press }, at) => (
          <Button key={label} label={label} focused={panel.at === first + at} onPress={press} />
        ))}
      </box>
    </box>
  );
}

export function ImproveBox({ deps, close }: Readonly<{ deps: PanelDeps; close: () => void }>): ReactNode {
  const panel = useStore(deps.store);
  const leave = (): void => {
    discard(deps);
    close();
  };
  return panel ? <Window panel={panel} deps={deps} leave={leave} /> : null;
}
