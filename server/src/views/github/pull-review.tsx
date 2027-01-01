// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A review to send: a comment, an approval or a request for changes, with what it says, drawn as Markdown on ctrl+p.
// What it says is kept as a draft of that pull request until GitHub has taken it.
import { useState, type ReactNode } from 'react';
import { useDrafts } from '../../ui/drafts';
import { useKeys, useUnsaved } from '../../ui/hooks';
import { Form, MarkdownText, Message } from '../../ui/kit';
import { useStillHere } from '../forges/hooks';
import { ofRepo, useRepoName } from '../forges/repo-name';
import type { MessageContext } from './message-actions';
import { reviewEvents, submitReview } from './pull-edits';

/** The review being written: its words come from the draft and go back to it. */
function useReview({ ref, head }: MessageContext) {
  const drafts = useDrafts();
  const key = `forge-review:${ref.folder}:${head.number}`;
  const [body, setBody] = useState(() => drafts.read(key));
  const [event, setEvent] = useState('COMMENT');
  const [edited, setEdited] = useState(false);
  const saved = useUnsaved(edited ? `your review of #${head.number}` : null);
  const write = (chosen: string, words: string): void => {
    setEvent(chosen);
    setBody(words);
    setEdited(true);
    drafts.keep(key, words);
  };
  const sent = (): void => {
    drafts.keep(key, '');
    setEdited(false);
    saved();
  };
  return { body, event, write, sent };
}

export function PullReview({ context, focused, onDone }: Readonly<{ context: MessageContext; focused: boolean; onDone: () => void }>): ReactNode {
  const { head } = context;
  const name = useRepoName()(context.ref.folder);
  const review = useReview(context);
  const stillHere = useStillHere();
  const [preview, setPreview] = useState(false);
  useKeys(focused, [{ key: 'ctrl+p', label: preview ? 'write' : 'preview', run: () => setPreview((was) => !was) }]);
  const fields = [
    { kind: 'choice' as const, id: 'event', label: 'Your review', value: review.event, choices: reviewEvents(head.mine) },
    { kind: 'text' as const, id: 'body', label: 'Comment', value: review.body, multiline: true, placeholder: 'Leave a comment' },
  ];
  const submit = async (chosen: string, body: string): Promise<void> => {
    // The form chooses among these only.
    for (const { id } of reviewEvents(head.mine).filter((one) => one.id === chosen)) {
      if (!(await submitReview(context, id, body))) continue;
      review.sent();
      // Left while it was being sent: the page it would go back from is another.
      if (stillHere()) onDone();
    }
  };
  return (
    <>
      <Message text={ofRepo(name, `Review #${head.number}`)} tone="text" />
      {head.mine ? <Message text="GitHub does not let you approve or request changes on your own pull request." /> : null}
      {preview ? (
        <MarkdownText content={review.body || '*Nothing to preview.*'} focused={focused} />
      ) : (
        <Form fields={fields} focused={focused} submitLabel="Submit review" onSubmit={(values) => void submit(String(values['event']), String(values['body']))} onChange={(values) => review.write(String(values['event']), String(values['body']))} />
      )}
    </>
  );
}
