// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An action dialog over the list it was opened from: its fields, what did not go through, and the button (ctrl+s).
// While it runs, esc cancels it, nothing more of it runs, and the line above says how far it is. A long text, as a
// tag's message or git's own words, scrolls to its end. How it ended is said when its view was left meanwhile.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import type { FormValues } from '../../ui/form-model';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { Form, Message, plainText, Scroll, useTheme } from '../../ui/kit';
import { outputText } from '../../ui/plain-text';
import { PlainWords } from '../../ui/long-text';
import { useStillHere } from '../forges/hooks';
import type { ActionDialog, Acts } from './action-dialog';
import { lastLines } from './failure';

interface ActionPanelProps {
  readonly dialog: ActionDialog;
  readonly acts: Acts;
  readonly focused: boolean;
  readonly onClose: () => void;
  /** Cancels what runs. */
  readonly onCancel: () => void;
}

const STOPPED = 'Cancelled: nothing more was run.';

/** As many lines of what went wrong as leave the fields their room. */
const SHORT = 6;

/** With no panel to say it: what a dialog answered once its view was left. */
function sayAway(dialogs: Dialogs, title: string, why: string | null): void {
  if (why === null) dialogs.notice(plainText(`${title}: done`));
  else if (why) dialogs.notice(outputText(`${title}: ${lastLines(why)}`), 'error');
}

/** What the button does, and how it went. */
function useSend({ dialog, acts, onClose, onCancel }: ActionPanelProps) {
  const { dialogs } = useShell();
  const stillHere = useStillHere();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const stopped = useRef(false);
  // A button that pushes to several remotes goes on to the next: not after a cancel.
  const run: Acts['run'] = async (actionId, params) => {
    if (stopped.current) return STOPPED;
    const why = await acts.run(actionId, params);
    // Stopped by the line of a view that came back: nothing more of this one runs either.
    if (why.includes('was cancelled')) stopped.current = true;
    return why;
  };
  const send = async (values: FormValues): Promise<void> => {
    stopped.current = false;
    setBusy(true);
    setError('');
    const why = await dialog.submit(values, { ...acts, run }).catch((failed: unknown) => messageOf(failed));
    if (!stillHere()) {
      sayAway(dialogs, dialog.title, why);
      return;
    }
    if (why === null) {
      onClose();
      return;
    }
    setError(why);
    setBusy(false);
  };
  const stop = (): void => {
    stopped.current = true;
    onCancel();
  };
  return { error, busy, send, stop };
}

interface PanelKeys {
  readonly focused: boolean;
  readonly busy: boolean;
  /** With no field the button has no other key than ctrl+s: enter is it too. */
  readonly bare: boolean;
}

function usePanelKeys({ focused, busy, bare }: PanelKeys, send: () => void, stop: () => void): void {
  useKeys(focused && busy, [
    { key: 'escape', label: 'cancel', run: stop },
    { key: 'x', run: stop },
  ]);
  useKeys(focused && !busy && bare, [{ key: 'return', label: 'confirm', run: send }]);
}

/** An address as the terminal's own link: a press opens it where the terminal can. */
function Link({ url }: Readonly<{ url: string }>): ReactNode {
  return (
    <box paddingLeft={1} flexShrink={0}>
      <text wrapMode="char">
        <a href={url}>{url}</a>
      </text>
    </box>
  );
}

/** Why it did not go through. A long one scrolls with the page keys. */
function Failure({ text, focused }: Readonly<{ text: string; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const box = useRef<ScrollBoxRenderable>(null);
  const long = text.split('\n').length > SHORT;
  const page = (by: number) => (): void => box.current?.scrollBy(by, 'viewport');
  useKeys(focused && long, [
    { key: 'pageup', label: 'scroll', run: page(-0.9) },
    { key: 'pagedown', label: 'scroll', run: page(0.9) },
  ]);
  if (!long) return <Message text={text} tone="danger" />;
  // A height of its own: else the fields below take the room and leave it one line.
  return (
    <box height={SHORT} flexShrink={0} flexDirection="column">
      <Scroll box={box} focused={false} wrap>
        <PlainWords text={text} color={theme.danger} />
      </Scroll>
    </box>
  );
}

/** A text to read to its end, with no field. */
function Reading({ text, focused, onClose }: Readonly<{ text: string; focused: boolean; onClose: () => void }>): ReactNode {
  const theme = useTheme();
  useKeys(focused, [{ key: 'escape', label: 'close', run: onClose }]);
  return (
    <Scroll focused={focused} wrap>
      <PlainWords text={text} color={theme.text} />
    </Scroll>
  );
}

export function ActionPanel(props: ActionPanelProps): ReactNode {
  const { dialog, focused, onClose } = props;
  const theme = useTheme();
  const [values, setValues] = useState<FormValues>({});
  const { error, busy, send, stop } = useSend(props);
  const fields = dialog.fields(values);
  const idle = focused && !busy;
  usePanelKeys({ focused, busy, bare: fields.length === 0 }, () => void send({}), stop);
  // Gone while it runs: a second press of the mouse sends nothing.
  const submit = busy ? undefined : (given: FormValues): void => void send(given);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box paddingLeft={1} flexShrink={0}>
        <text fg={theme.accent}>
          <b>{plainText(dialog.title)}</b>
        </text>
      </box>
      {dialog.note ? <Message text={plainText(dialog.note)} tone="warning" /> : null}
      {dialog.link ? <Link url={plainText(dialog.link)} /> : null}
      {error ? <Failure text={outputText(`Error: ${error}`)} focused={focused} /> : null}
      {busy ? <Message text="Running… (esc cancels)" /> : null}
      {dialog.body === undefined ? <Form fields={fields} focused={idle} submitLabel={dialog.yes} onChange={setValues} onSubmit={submit} onCancel={onClose} /> : <Reading text={plainText(dialog.body)} focused={idle} onClose={onClose} />}
    </box>
  );
}
