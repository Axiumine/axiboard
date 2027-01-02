// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you": everything that waits for the user, from every project, as the desktop lists it. Under the list, all of
// what the one under the cursor asks, and the keys that answer it. A deny is one key; what allows or runs something is
// its key and then Enter (ui/prepared.tsx).
import type { EveryNeed } from '@axiboard/shared/overview/everywhere';
import { needSub } from '@axiboard/shared/overview/need-words';
import type { RowButton } from '@axiboard/shared/overview/types';
import { agoText } from '@axiboard/shared/overview/when';
import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { canBeRead, endShows, notRead, useOneAnswer, useReadToEnd, useSettled } from '../../ui/guards';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Scroll, useTheme, type ListRow } from '../../ui/kit';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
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
  // Said to be allowed here, with all of it in sight: it is not asked once more.
  const allow = (need: EveryNeed, { action }: RowButton): void => void busy.run(() => runAction(contextOf(need), action, { sources: SOURCES }));
  const others = (need: EveryNeed, buttons: readonly RowButton[]): void => void busy.run(() => pressButtons(contextOf(need), buttons, { asks: need.row.detail, sources: SOURCES }));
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
  return { press, allow, others, open, dismiss };
}

type Actions = ReturnType<typeof useActions>;

interface Asking {
  readonly actions: Actions;
  /** It has stood there: a yes is taken, once all it asks was read. */
  readonly may: boolean;
  /** Does what a yes does, or says why not. */
  readonly whenRead: (run: () => void) => void;
  /** One press answers one need (ui/guards.ts). */
  readonly once: ReturnType<typeof useOneAnswer>;
  /** The answer that waits for Enter. */
  readonly prepared: Yes;
}

/** The buttons that are neither yes nor no. A lone one that does more than open a page runs something: Enter gives it. */
function otherKeys(need: EveryNeed, others: readonly RowButton[], { actions, prepared, whenRead }: Asking): KeyBinding[] {
  const [first] = others;
  if (!first) return [];
  const runs = others.length === 1 && !first.action.op.startsWith('open-');
  const pressed = (): void => actions.others(need, others);
  const label = others.map(({ label: one }) => one.toLowerCase()).join(' / ');
  return [{ key: 'b', label, run: runs ? () => whenRead(() => prepared.prepare(`${first.label}?`, pressed)) : pressed }];
}

/** What may be done to the need on screen: a yes only once the list is still and all it asks was seen. */
function answerKeys(need: EveryNeed, asking: Asking): KeyBinding[] {
  const { actions, may, once, prepared, whenRead } = asking;
  const { yes, no, others } = answersOf(need.row);
  const call = questionOf(need.row);
  const keys: KeyBinding[] = [];
  if (yes && may)
    keys.push({
      key: 'y',
      label: 'allow',
      run: () =>
        whenRead(() =>
          prepared.prepare(
            'Allow it?',
            once(() => actions.allow(need, yes)),
          ),
        ),
    });
  if (no) keys.push({ key: 'n', label: no.label.toLowerCase(), run: once(() => actions.press(need, no)) });
  keys.push(...otherKeys(need, others, asking));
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
  /** Around what is asked, its command last. */
  readonly end: RefObject<BoxRenderable | null>;
  readonly hint: string;
  readonly prepared: Yes;
}

function Detail({ need, focused, box, end, hint, prepared }: DetailProps): ReactNode {
  const theme = useTheme();
  const from = [need.from, agoText(need.at, Date.now())].filter(Boolean).join(' · ');
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Scroll key={needKey(need)} focused={focused} box={box} wrap>
        <box flexDirection="column" flexShrink={0} paddingLeft={1}>
          <box ref={end} flexDirection="column" flexShrink={0}>
            <text fg={theme.text}>
              <b>{need.row.text}</b>
            </text>
            <text fg={theme.muted}>{needSub(need)}</text>
            {/* What a yes is for breaks anywhere: a long word cut at the side would never be seen. */}
            <text fg={theme.text} wrapMode={answersOf(need.row).yes ? 'char' : 'word'}>
              {bodyOf(need.row)}
            </text>
          </box>
          <text fg={theme.muted}>{from}</text>
        </box>
      </Scroll>
      {prepared.asks === null ? <Message text={hint} tone="accent" /> : <Prepared yes={prepared} />}
    </box>
  );
}

interface Choice {
  readonly key: string | undefined;
  /** Where it stood: the neighbour that takes its place once it is gone. */
  readonly at: number;
}

/**
 * The need under the cursor, followed by its id over every new order and read of the list. While the list is away the
 * choice is kept; once the need is gone from a list there is, its neighbour is chosen.
 */
function useChosen(needs: readonly EveryNeed[] | null, asked: string | undefined) {
  const [held, setHeld] = useState<Choice>({ key: asked, at: 0 });
  useEffect(() => setHeld((was) => (asked ? { key: asked, at: 0 } : was)), [asked]);
  const list = needs ?? [];
  const found = list.findIndex((need) => needKey(need) === held.key);
  const at = found >= 0 ? found : Math.max(0, Math.min(held.at, list.length - 1));
  const shown = list[at];
  if (shown && (needKey(shown) !== held.key || at !== held.at)) setHeld({ key: needKey(shown), at });
  return { shown, choose: (need: EveryNeed) => setHeld({ key: needKey(need), at: list.indexOf(need) }) };
}

interface BoardProps {
  readonly read: Needs;
  readonly needs: readonly EveryNeed[];
  readonly chosen: ReturnType<typeof useChosen>;
  readonly focused: boolean;
}

function Board({ read, needs, chosen, focused }: BoardProps): ReactNode {
  const { shown, choose } = chosen;
  const actions = useActions(read);
  const [pane, setPane] = useState<'list' | 'details'>('list');
  const key = shown ? needKey(shown) : '';
  const box = useRef<ScrollBoxRenderable>(null);
  const end = useRef<BoxRenderable>(null);
  const asks = `${key}\n${shown ? bodyOf(shown.row) : ''}`;
  const seen = useReadToEnd(box, asks, end);
  const { dialogs } = useShell();
  const whenRead = (run: () => void): void => {
    if (seen || endShows(box.current, end.current)) run();
    else dialogs.notice(notRead(box.current), 'error');
  };
  const settled = useSettled(`${needs.map(needKey).join()}\n${key}`);
  const once = useOneAnswer(key);
  const prepared = usePrepared(asks, focused, () => canBeRead(box.current));
  const inDetails = pane === 'details';
  const keys: KeyBinding[] = shown ? [{ key: 'tab', label: 'list or details', run: () => setPane(inDetails ? 'list' : 'details') }, ...answerKeys(shown, { actions, may: settled, whenRead, once, prepared })] : [];
  if (shown && inDetails) keys.push({ key: 'return', label: 'open', run: () => actions.open(shown) });
  useKeys(focused, keys);
  if (!shown) return <Message text="Nothing needs you" />;
  return (
    <>
      <box flexDirection="column" height={Math.min(needs.length, LIST_ROWS)} flexShrink={0}>
        <List items={needs} keyOf={needKey} row={needRow} focused={focused && !inDetails} selected={key} onSelect={choose} onOpen={actions.open} />
      </box>
      <Detail need={shown} focused={focused && inDetails} box={box} end={end} hint={hintOf(answersOf(shown.row), { settled, read: seen })} prepared={prepared} />
    </>
  );
}

export function NeedsView({ target, focused }: ViewProps): ReactNode {
  const tree = useLoaded('needs-projects', (link) => link.request('get-project-tree', false), ['projects-changed']);
  const read = useEveryNeed(tree.data?.projects ?? null);
  // Held here: the board goes while the list is away.
  const chosen = useChosen(read.needs, target.focusOn?.['need']);
  const error = tree.error ?? read.error;
  const loading = read.needs === null && !error;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {error ? <Message text={`Error: ${error}`} tone="danger" /> : null}
      {loading ? <Message text="Loading…" /> : null}
      {read.needs ? <Board read={read} needs={read.needs} chosen={chosen} focused={focused} /> : null}
    </box>
  );
}
