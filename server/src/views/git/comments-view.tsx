// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments of a repository by file: which ones, for which running session, the message as it will be, then "Put in
// the prompt" or "Copy". Nothing is ever sent: the message waits in the prompt until the user presses Enter there.
import { unfinished, sessionName, type Listed } from '@axiboard/shared/diff-comment-list';
import { useState, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { nameText, plainText } from '../../ui/plain-text';
import { Split } from '../../ui/split';
import { Message } from '../../ui/state';
import { projectOf } from '../../ui/target';
import { useCommentActs, type CommentActs } from './comments-acts';
import { CommentDetail } from './comments-detail';
import { entriesOf, entryRow, type CommentEntry } from './comments-rows';
import { useCommentList, type CommentList } from './comments-state';
import { useVcs } from './vcs';

const NO_SESSION = 'No session of this project is running. Start one, or copy them.';

type Side = 'left' | 'right';

/** To whom they go, or why to nobody. */
function sessionLine({ sessions, session }: CommentList): string {
  if (session) return `Session: ${plainText(sessionName(session, present(sessions.data, 'the sessions')))}`;
  if (sessions.error) return plainText(sessions.error);
  return sessions.data ? NO_SESSION : 'Reading the sessions…';
}

/** The keys of the row under the cursor. */
function rowKeys(one: Listed | undefined, list: CommentList, acts: CommentActs): KeyBinding[] {
  if (!one) return [];
  const { id, text, draft } = one.comment;
  const note = unfinished(text, draft);
  return [...(text ? [{ key: 'space', label: 'choose', run: () => list.picking.toggle(id) }] : []), ...(note && draft?.trim() ? [{ key: 'a', label: text ? 'save comment' : 'add comment', run: () => acts.add(one) }] : []), { key: 'd', label: 'remove', run: () => acts.remove(one) }];
}

interface Keys {
  readonly focused: boolean;
  readonly list: CommentList;
  readonly acts: CommentActs;
  readonly one: Listed | undefined;
  readonly side: Side;
  readonly setSide: (side: Side) => void;
}

function useViewKeys({ focused, list, acts, one, side, setSide }: Keys): void {
  const { navigation } = useShell();
  const back = (): void => {
    if (side === 'right') setSide('left');
    else navigation.close();
  };
  const sessions = list.sessions.data ?? [];
  const { session } = list;
  useKeys(focused, [
    ...(acts.canPut ? [{ key: 'p', label: 'put in the prompt', lead: true, run: acts.put }] : []),
    ...(list.text ? [{ key: 'y', label: 'copy', run: acts.copy }] : []),
    ...(session ? [{ key: 's', label: 'session', run: () => acts.pickSession(sessions, session) }] : []),
    ...(side === 'left' ? rowKeys(one, list, acts) : []),
    { key: side === 'left' ? 'right' : 'left', label: side === 'left' ? 'message' : 'list', run: () => setSide(side === 'left' ? 'right' : 'left') },
    { key: 'escape', label: 'back', run: back },
  ]);
}

function Head({ list, repo, said }: Readonly<{ list: CommentList; repo: string; said: string }>): ReactNode {
  const { listed, elsewhere, comments } = list;
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`Comments (${listed.length}) · ${nameText(repo)}`} tone="accent" />
      {elsewhere ? <Message text={`${elsewhere} more in other repositories of this project.`} /> : null}
      {comments.problem ? <Message text={comments.problem} tone="warning" /> : null}
      <Message text={sessionLine(list)} />
      {said ? <Message text={said} tone="info" /> : null}
    </box>
  );
}

function Comments({ projectId, repo, from, focused }: Readonly<{ projectId: string; repo: string; from: string; focused: boolean }>): ReactNode {
  const list = useCommentList(projectId, useVcs(projectId), repo);
  const acts = useCommentActs(list, { projectId, repo, from });
  const [side, setSide] = useState<Side>('left');
  const [selected, setSelected] = useState<string | null>(null);
  const entries = entriesOf(list.listed);
  const one = list.listed.find((each) => each.comment.id === selected);
  useViewKeys({ focused, list, acts, one, side, setSide });
  const open = (entry: CommentEntry): void => {
    if (entry.kind === 'comment') acts.show(entry.one);
  };
  const left = <List items={entries} keyOf={(entry) => entry.key} row={(entry) => entryRow(entry, list.picking.chosen)} skips={(entry) => entry.kind === 'file'} empty="No comments." focused={focused && side === 'left'} selected={selected} onSelect={(entry) => setSelected(entry.key)} onOpen={open} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Head list={list} repo={repo} said={acts.said} />
      <Split side={side} onSide={setSide} ratio={0.45} left={left} right={<CommentDetail one={one} list={list} focused={focused && side === 'right'} />} />
    </box>
  );
}

export function CommentsView({ target, focused }: ViewProps): ReactNode {
  return <Comments projectId={projectOf(target)} repo={target.folder ?? ''} from={target.focusOn?.['from'] ?? ''} focused={focused} />;
}
