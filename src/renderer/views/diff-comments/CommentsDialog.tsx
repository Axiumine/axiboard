// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on a repository's diffs on their way to a session: which ones, to whom, and the message as it will be.
// It is put in the prompt and never sent. The comments stay, marked, as the user may still lose what is in a prompt.
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as KeyPress, ReactElement } from 'react';
import type { DiffCommentsRequest } from '../../../common/diff-comments';
import type { DiffCommentSession } from '../../../common/ipc/diff-comments-api';
import { useGlobalEvent } from '../sidebar/owner-document';
import type { CommentSide } from './anchor';
import { removedNote, savedNote, toldAgain } from './comment-words';
import { CommentRow } from './CommentRow';
import { commentsStore, type KeptComment } from './comments-store';
import type { DiffSource } from './diff-source';
import { putComments } from './put-comments';
import { added } from './use-line-comments';
import { sentOf, useListed, useMessage, useSessions, type Listed } from './use-message';

interface Props {
  projectId: string;
  repo: string;
  source: DiffSource;
  onClose: () => void;
}

const STATES: Record<DiffCommentSession['state'], string> = { idle: '', working: 'working', waiting: 'waiting for you' };

function sessionName({ title, state, isHere }: DiffCommentSession): string {
  const notes = [STATES[state], isHere ? '' : 'in another folder'].filter((one) => one);
  return notes.length ? `${title} (${notes.join(', ')})` : title;
}

/** The session picked, else the one comments last went to, else the best one. */
function sessionOf(sessions: readonly DiffCommentSession[], picked: string | null, listed: readonly Listed[]): DiffCommentSession | null {
  const puts = listed.flatMap(({ comment }) => comment.put ?? []).sort((a, b) => b.at - a.at);
  const wanted = [picked, ...puts.map((one) => one.sessionId)];
  return wanted.map((id) => sessions.find((one) => one.sessionId === id)).find((one) => !!one) ?? sessions[0] ?? null;
}

/** What goes, or why nothing can yet. */
function requestOf(repo: string, chosen: readonly Listed[]): { request: DiffCommentsRequest | null; why: string } {
  if (!chosen.length) return { request: null, why: 'Choose at least one comment.' };
  const comments = chosen.map(sentOf).filter((one) => one !== null);
  return comments.length === chosen.length ? { request: { repo, comments }, why: '' } : { request: null, why: 'Reading the diff…' };
}

/** Once the list is drawn again, the focus goes to the row asked for. */
function useRowFocus() {
  const list = useRef<HTMLDivElement>(null);
  const focusRow = useRef<number | null>(null);
  useEffect(() => {
    const row = focusRow.current;
    if (row === null) return;
    focusRow.current = null;
    list.current?.querySelectorAll('.git-comments-row').item(row).querySelector<HTMLElement>('input:not(:disabled), button')?.focus();
  });
  return { list, focusRow };
}

interface ListProps {
  props: Props;
  listed: readonly Listed[];
  chosen: ReadonlySet<string>;
  onChoose: (id: string, isChosen: boolean) => void;
  onSay: (said: string) => void;
}

/** The list by file, with the focus kept in it when a row changes or goes. */
function CommentList({ props: { projectId, repo, source, onClose }, listed, chosen, onChoose, onSay }: Readonly<ListProps>): ReactElement {
  const store = commentsStore(projectId);
  const { list, focusRow } = useRowFocus();
  const add = ({ comment, at }: Listed, text: string, row: number): void => {
    focusRow.current = row;
    store.save(added(comment, text));
    onChoose(comment.id, true);
    onSay(savedNote({ ...comment, ...at }, store.addedIn(repo)));
  };
  const remove = ({ id }: KeptComment, row: number): void => {
    const left = listed.length - 1;
    focusRow.current = Math.min(row, left - 1);
    store.remove(id);
    if (left) {
      onSay(removedNote(left));
      return;
    }
    onClose();
    // This dialog is gone, and what it says with it.
    store.tellDone(repo, removedNote(left));
  };
  const show = ({ id, path }: KeptComment, side: CommentSide): void => {
    onClose();
    source.show(path, side).querySelector<HTMLElement>(`[data-comment="${id}"] :is(.git-comment-edit, textarea)`)?.focus();
  };
  const rows = listed.map((one, row) => ({ one, row }));
  return (
    <div ref={list} className="git-comments-list">
      {[...new Set(listed.map((one) => one.comment.path))].map((path, file) => (
        <div key={path} role="group" aria-labelledby={`git-comments-file-${file}`}>
          <h4 className="mono" id={`git-comments-file-${file}`}>
            {path}
          </h4>
          <ul>
            {rows
              .filter(({ one }) => one.comment.path === path)
              .map(({ one, row }) => (
                <CommentRow key={one.comment.id} listed={one} isChosen={chosen.has(one.comment.id)} onChoose={(isChosen) => onChoose(one.comment.id, isChosen)} onAdd={(text) => add(one, text, row)} onShow={(side) => show(one.comment, side)} onRemove={() => remove(one.comment, row)} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

interface DeliveryProps {
  projectId: string;
  chosen: readonly Listed[];
  session: DiffCommentSession | null;
  request: DiffCommentsRequest | null;
  text: string;
  onTried: () => void;
  /** What was done last here or in the list, which one region tells. */
  said: string;
  onSay: (said: string) => void;
}

/** Put in the prompt, Copy, and what came of it. */
function Delivery({ projectId, chosen, session, request, text, onTried, said, onSay }: Readonly<DeliveryProps>): ReactElement {
  const isBusy = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const put = async (to: DiffCommentSession, asked: DiffCommentsRequest): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    onSay('Putting them in the prompt…');
    const outcome = await putComments(to, asked);
    isBusy.current = false;
    onSay(outcome.said);
    const { sessionId, title } = to;
    if (outcome.isPut) for (const { comment } of chosen) commentsStore(projectId).mark(comment.id, { sessionId, title, at: Date.now() });
    // The Chat they went to may have taken the focus, under this dialog.
    button.current?.focus();
    onTried();
  };
  const copy = async (): Promise<void> => {
    await window.api.writeClipboard(text);
    onSay('Copied.');
  };
  return (
    <div className="agp-check-buttons">
      {session ? (
        <button ref={button} type="button" className="ws-btn ws-btn--sm" disabled={!text} onClick={() => request && void put(session, request)}>
          Put in the prompt
        </button>
      ) : null}
      <button type="button" className="ws-btn ws-btn--sm" disabled={!text} onClick={() => void copy()}>
        Copy
      </button>
      <span className="agp-dim" role="status">
        {said}
      </span>
    </div>
  );
}

function SessionSelect({ sessions, session, onPick }: Readonly<{ sessions: readonly DiffCommentSession[]; session: DiffCommentSession | null; onPick: (sessionId: string) => void }>): ReactElement {
  if (!session) return <div className="agp-dim">No session of this project is running. Start one, or copy them.</div>;
  return (
    <label className="git-comments-to">
      <span>Session</span>
      <select className="settings-select" value={session.sessionId} onChange={(event) => onPick(event.target.value)}>
        {sessions.map((one) => (
          <option key={one.sessionId} value={one.sessionId}>
            {sessionName(one)}
          </option>
        ))}
      </select>
    </label>
  );
}

const isNew = ({ comment: { text, put } }: Listed): boolean => text !== '' && !put;

/** Who gets them, the message, and the way there. */
function Message({ projectId, repo, listed, chosen, said, onSay }: Readonly<Pick<Props, 'projectId' | 'repo'> & Pick<DeliveryProps, 'chosen' | 'said' | 'onSay'> & { listed: readonly Listed[] }>): ReactElement {
  const { sessions, error: unread, reload } = useSessions(projectId, repo);
  const [picked, setPicked] = useState<string | null>(null);
  const session = sessions && sessionOf(sessions, picked, listed);
  const { request, why } = requestOf(repo, chosen);
  const { text, error } = useMessage(session?.sessionId ?? null, sessions || unread ? request : null);
  return (
    <>
      {unread ? (
        <div className="agp-warning" role="alert">
          {unread}
        </div>
      ) : null}
      {sessions ? <SessionSelect sessions={sessions} session={session} onPick={setPicked} /> : null}
      {error ? (
        <div className="session-config-error" role="alert">
          {error}
        </div>
      ) : (
        <pre className="agp-check-output git-comments-preview" role="region" tabIndex={0} aria-label="The message">
          {text || why}
        </pre>
      )}
      <Delivery projectId={projectId} chosen={chosen} session={session} request={request} text={text} onTried={() => void reload()} said={said} onSay={onSay} />
    </>
  );
}

export function CommentsDialog(props: Readonly<Props>): ReactElement {
  const { projectId, repo, source, onClose } = props;
  const { listed, elsewhere } = useListed(projectId, repo, source);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(listed.filter(isNew).map((one) => one.comment.id)));
  const [said, setSaid] = useState('');
  const say = (text: string): void => setSaid((before) => toldAgain(before, text));
  const choose = (id: string, isChosen: boolean): void => setChosen((before) => new Set(isChosen ? [...before, id] : [...before].filter((one) => one !== id)));
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
  });
  // From inside it goes no further: the History would close the Changes behind too.
  const onKeyDown = (event: KeyPress): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  };
  const title = `Comments (${listed.length})`;
  return (
    <div className="new-session-overlay" onKeyDown={onKeyDown}>
      <div className="new-session-dialog agp-check-dialog git-comments-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <div className="agp-dim">Repository: {repo}</div>
        {elsewhere ? <div className="agp-dim">{elsewhere} more in other repositories of this project.</div> : null}
        <CommentList props={props} listed={listed} chosen={chosen} onChoose={choose} onSay={say} />
        <Message projectId={projectId} repo={repo} listed={listed} chosen={listed.filter((one) => chosen.has(one.comment.id) && one.comment.text)} said={said} onSay={say} />
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
