// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A review to send: a comment, an approval or a request for changes, with what it says.
import { useState, type ReactNode } from 'react';
import { useUnsaved } from '../../ui/hooks';
import { Form, Message } from '../../ui/kit';
import type { MessageContext } from './message-actions';
import { reviewEvents, submitReview } from './pull-edits';

export function PullReview({ context, focused, onDone }: Readonly<{ context: MessageContext; focused: boolean; onDone: () => void }>): ReactNode {
  const { head } = context;
  const fields = [
    { kind: 'choice' as const, id: 'event', label: 'Your review', value: 'COMMENT', choices: reviewEvents(head.mine) },
    { kind: 'text' as const, id: 'body', label: 'Comment', value: '', multiline: true, placeholder: 'Leave a comment' },
  ];
  const [edited, setEdited] = useState(false);
  const saved = useUnsaved(edited ? `your review of #${head.number}` : null);
  const submit = async (chosen: string, body: string): Promise<void> => {
    // The form chooses among these only.
    for (const { id } of reviewEvents(head.mine).filter((one) => one.id === chosen)) {
      if (!(await submitReview(context, id, body))) continue;
      setEdited(false);
      saved();
      onDone();
    }
  };
  return (
    <>
      <Message text={`Review #${head.number}`} tone="text" />
      {head.mine ? <Message text="GitHub does not let you approve or request changes on your own pull request." /> : null}
      <Form fields={fields} focused={focused} submitLabel="Submit review" onSubmit={(values) => void submit(String(values['event']), String(values['body']))} onChange={() => setEdited(true)} />
    </>
  );
}
