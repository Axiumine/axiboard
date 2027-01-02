// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing on an issue or a merge request: a comment, which may close or open it again as the desktop's box does, or a
// text that is there. What is written stays a draft until it is sent, so leaving and coming back keeps it.
import { useState } from 'react';

import { setPullDraft, usePullDraft } from '@/pulls/queries';
import { CommentForm, type SendText } from './CommentForm';

type Params = Record<string, unknown>;
type Answer = { ok?: boolean; error?: string; message?: string };

type Props = {
  service: 'GitHub' | 'GitLab';
  subject?: 'issue' | 'merge request';
  /** Where the draft is kept; a text to edit is handed over there. */
  draftKey?: string;
  /** The text that is changed; without it a comment is written. */
  edit?: 'description' | 'comment';
  /** Sends a change; null when the screen was opened without a repository. */
  onChange: ((params: Params) => Promise<Answer>) | null;
  onDone: (message: string) => void;
  /** The parameters of a new comment, and of the changed text. */
  comment: (body: string) => Params;
  save: (body: string) => Params;
  /** What may be done to the issue with a comment, or with none. */
  states: readonly { label: string; destructive?: boolean; params: Params }[];
};

const WORDS = {
  description: { name: 'Edit description', button: 'Update description' },
  comment: { name: 'Edit comment', button: 'Update comment' },
};

export function IssueWriter({ service, subject = 'issue', draftKey = '', edit, onChange, onDone, comment, save, states }: Props) {
  // What it starts from: after that the field has the text.
  const [initial] = useState(() => usePullDraft.getState().drafts[draftKey] ?? '');
  const keep = (text: string | null) => {
    if (draftKey) setPullDraft(draftKey, text);
  };

  // A comment that is there when what came after it was refused: it is not sent again with the next try.
  const [commented, setCommented] = useState('');

  /** Sends the changes one after the other, and stops at the first that is refused. */
  const send = async (change: NonNullable<Props['onChange']>, changes: readonly Params[]): Promise<string | null> => {
    let message = '';
    for (const params of changes) {
      const answer = await change(params);
      if (!answer.ok) return answer.error || `${service} did not take it.`;
      if (params.kind === 'comment') setCommented(String(params.body));
      keep(null);
      message = answer.message || 'Done.';
    }
    onDone(message);
    return null;
  };
  const sender = (changesOf: (text: string) => Params[]): SendText | null => onChange && ((text) => send(onChange, changesOf(text)));
  const withComment = (params: Params) => (text: string) => (text.trim() && text !== commented ? [comment(text), params] : [params]);

  if (edit) return <CommentForm {...WORDS[edit]} placeholder={edit === 'description' ? `Describe the ${subject}` : 'Leave a comment'} service={service} initial={initial} onText={keep} mayBeEmpty={edit === 'description'} onSend={sender((text) => [save(text)])} />;
  return <CommentForm name="Comment" placeholder="Leave a comment" service={service} initial={initial} onText={keep} onSend={sender((text) => [comment(text)])} also={states.map(({ label, destructive, params }) => ({ label, destructive, onSend: sender(withComment(params)) }))} />;
}
