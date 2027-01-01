// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you": everything that waits for the user, from every project, as the desktop lists it. Under the list, all of
// what the one under the cursor asks, and the keys that answer it.
import type { EveryNeed } from '@axiboard/shared/overview/everywhere';
import { needSub } from '@axiboard/shared/overview/need-words';
import type { RowButton } from '@axiboard/shared/overview/types';
import { agoText } from '@axiboard/shared/overview/when';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useOneAnswer, useReadToEnd, useSettled } from '../../ui/guards';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Scroll, useTheme, type ListRow } from '../../ui/kit';
import { attempt, useBusy } from '../attempt';
import { pressButtons, runAction, type ActionContext, type Origin } from '../overview/actions';
import { rowEntries } from '../overview/entries';
import { answersOf, bodyOf, needKey, placeOf, questionOf, type Answers } from './model';
import { useEveryNeed, type Needs } from './use-needs';

/** The rows of the list that show at once: the rest of the screen is for what the one chosen asks. */
const LIST_ROWS = 8;

const SOURCES: Origin['sources'] = ['waiting', 'factory', 'queue', 'mine', 'setup'];

const needRow = (need: EveryNeed): ListRow => {
  const entry = present(rowEntries([need.row])[0], 'the row of the need');
  return { title: entry.text, detail: needSub(need), tone: entry.tone };
};

/** What a need does: where Enter leads, and its buttons. */
function useActions(read: Needs) {
  const shell = useShell();
  const busy = useBusy();
  // A session opens on its terminal, as a need opens its session page on the desktop.
  const contextOf = (need: EveryNeed): ActionContext => ({ shell, projectId: need.projectId ?? '', readAgain: read.readAgain, sessionView: 'terminal.live' });
  const press = (need: EveryNeed, button: RowButton): void => void busy.run(() => runAction(contextOf(need), button.action, { button, sources: SOURCES }));
  const others = (need: EveryNeed, buttons: readonly RowButton[]): void => void busy.run(() => pressButtons(contextOf(need), buttons, { sources: SOURCES }));
  // A row with no place of its own has what its widget opens.
  const open = (need: EveryNeed): void => {
    const place = placeOf(need.row);
    if (place) shell.navigation.open(place.view, place.target);
    else void runAction(contextOf(need), present(need.row.open, 'where the need leads'), { sources: SOURCES });
  };
  const dismiss = async (callId: string): Promise<void> => {
    await attempt(shell.dialogs, () => shell.link.request('dismiss-open-question', callId));
    await read.readAgain();
  };
  return { press, others, open, dismiss };
}

type Actions = ReturnType<typeof useActions>;

interface Asking {
  readonly actions: Actions;
  /** A yes is taken now. */
  readonly may: boolean;
  /** One press answers one need (ui/guards.ts). */
  readonly once: ReturnType<typeof useOneAnswer>;
}

/** What may be done to the need on screen: a yes only once the list is still and all it asks was seen. */
function answerKeys(need: EveryNeed, { actions, may, once }: Asking): KeyBinding[] {
  const { yes, no, others } = answersOf(need.row);
  const call = questionOf(need.row);
  const keys: KeyBinding[] = [];
  if (yes && may) keys.push({ key: 'y', label: 'allow', run: once(() => actions.press(need, yes)) });
  if (no) keys.push({ key: 'n', label: no.label.toLowerCase(), run: once(() => actions.press(need, no)) });
  if (others.length) keys.push({ key: 'b', label: others.map(({ label }) => label.toLowerCase()).join(' / '), run: () => actions.others(need, others) });
  if (call !== null) keys.push({ key: 'x', label: 'dismiss', run: once(() => void actions.dismiss(call)) });
  return keys;
}

interface Held {
  readonly settled: boolean;
  readonly read: boolean;
}

function hintOf({ yes, no, others }: Answers, { settled, read }: Held): string {
  const refuse = no ? [`n ${no.label.toLowerCase()}`] : [];
  // The details scroll while they have the keyboard.
  if (yes && !read) return ['There is more below: tab, then scroll to the end to allow.', ...refuse].join(' · ');
  const allow = settled ? 'y allow' : 'y allow (wait a moment)';
  const rest = others.length ? [`b ${others.map(({ label }) => label.toLowerCase()).join(' / ')}`] : [];
  return [...(yes ? [allow] : []), ...refuse, ...rest, 'enter open', 'tab details'].join(' · ');
}

interface DetailProps {
  readonly need: EveryNeed;
  readonly focused: boolean;
  readonly box: RefObject<ScrollBoxRenderable | null>;
  readonly hint: string;
}

function Detail({ need, focused, box, hint }: DetailProps): ReactNode {
  const theme = useTheme();
  const from = [need.from, agoText(need.at, Date.now())].filter(Boolean).join(' · ');
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Scroll key={needKey(need)} focused={focused} box={box} wrap>
        <box flexDirection="column" flexShrink={0} paddingLeft={1}>
          <text fg={theme.text}>
            <b>{need.row.text}</b>
          </text>
          <text fg={theme.muted}>{needSub(need)}</text>
          {/* What a yes is for breaks anywhere: a long word cut at the side would never be seen. */}
          <text fg={theme.text} wrapMode={answersOf(need.row).yes ? 'char' : 'word'}>
            {bodyOf(need.row)}
          </text>
          <text fg={theme.muted}>{from}</text>
        </box>
      </Scroll>
      <Message text={hint} tone="accent" />
    </box>
  );
}

/** The need under the cursor: the one asked for, kept by its key while the list is read again. */
function useChosen(needs: readonly EveryNeed[], asked: string | undefined) {
  const [selected, setSelected] = useState(asked);
  useEffect(() => setSelected((was) => asked ?? was), [asked]);
  const shown = needs.find((need) => needKey(need) === selected) ?? needs[0];
  return { shown, choose: (need: EveryNeed) => setSelected(needKey(need)) };
}

function Board({ read, needs, asked, focused }: Readonly<{ read: Needs; needs: readonly EveryNeed[]; asked: string | undefined; focused: boolean }>): ReactNode {
  const { shown, choose } = useChosen(needs, asked);
  const actions = useActions(read);
  const [pane, setPane] = useState<'list' | 'details'>('list');
  const key = shown ? needKey(shown) : '';
  const box = useRef<ScrollBoxRenderable>(null);
  const seen = useReadToEnd(box, `${key}\n${shown ? bodyOf(shown.row) : ''}`);
  const settled = useSettled(`${needs.map(needKey).join()}\n${key}`);
  const once = useOneAnswer(key);
  const inDetails = pane === 'details';
  const keys: KeyBinding[] = shown ? [{ key: 'tab', label: 'list or details', run: () => setPane(inDetails ? 'list' : 'details') }, ...answerKeys(shown, { actions, may: settled && seen, once })] : [];
  if (shown && inDetails) keys.push({ key: 'return', label: 'open', run: () => actions.open(shown) });
  useKeys(focused, keys);
  if (!shown) return <Message text="Nothing needs you" />;
  return (
    <>
      <box flexDirection="column" height={Math.min(needs.length, LIST_ROWS)} flexShrink={0}>
        <List items={needs} keyOf={needKey} row={needRow} focused={focused && !inDetails} selected={key} onSelect={choose} onOpen={actions.open} />
      </box>
      <Detail need={shown} focused={focused && inDetails} box={box} hint={hintOf(answersOf(shown.row), { settled, read: seen })} />
    </>
  );
}

export function NeedsView({ target, focused }: ViewProps): ReactNode {
  const tree = useLoaded('needs-projects', (link) => link.request('get-project-tree', false), ['projects-changed']);
  const read = useEveryNeed(tree.data?.projects ?? null);
  const error = tree.error ?? read.error;
  const loading = read.needs === null && !error;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {error ? <Message text={`Error: ${error}`} tone="danger" /> : null}
      {loading ? <Message text="Loading…" /> : null}
      {read.needs ? <Board read={read} needs={read.needs} asked={target.focusOn?.['need']} focused={focused} /> : null}
    </box>
  );
}
