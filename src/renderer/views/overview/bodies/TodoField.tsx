// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The field for a new todo. What is being written in it outlives the field, which goes with its tab: it is kept by the
// widget it is in (shared/src/overview/drafts.ts).
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { ReactElement, SubmitEvent } from 'react';
import { createDrafts } from '../../../../../shared/src/overview/drafts';
import { useRunning, type RunAction } from './parts';

const drafts = createDrafts();

/** The name of the widget's field: its project and its id. */
export const FieldName = createContext('');

/** Enter adds the todo, and the next one can be written at once; the text stays when it could not be added. */
export function TodoField({ placeholder = 'Add a todo', onAction }: Readonly<{ placeholder?: string; onAction: RunAction }>): ReactElement {
  const name = useContext(FieldName);
  const text = useSyncExternalStore(drafts.subscribe, () => drafts.read(name));
  const [isRunning, run] = useRunning();
  const add = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const anchor = event.currentTarget;
    const wanted = text.trim();
    if (wanted) run(async () => { if (await onAction({ op: 'add-todo', text: wanted }, { anchor, confirm: undefined })) drafts.sent(name, text); });
  };
  return (
    <form className="ov-w-field" onSubmit={add}>
      <input type="text" className="ws-input" placeholder={placeholder} aria-label="Add a todo" value={text} aria-busy={isRunning || undefined} onChange={event => drafts.write(name, event.currentTarget.value)} />
    </form>
  );
}
