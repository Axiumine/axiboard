// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing a comment, a reply or a description: a field in place of the page, with the text drawn as Markdown on ctrl+p.
// What is written is kept as a draft of that message, through escape and a restart, until the forge has taken it. A view
// gives its actions the context `useWriter` answers: a many-lined prompt of theirs opens this instead. A form that holds
// the text itself until it is submitted (a new issue, a new merge request) says so: ctrl+s then sends nothing.
import { useRef, useState, type ReactNode } from 'react';
import type { Dialogs, PromptVerb } from '../../ui/contract';
import { useDrafts } from '../../ui/drafts';
import { useHoldsEscape, useKeys } from '../../ui/hooks';
import { MarkdownText, Message, plainText, TextField } from '../../ui/kit';
import type { Change } from './hooks';
import { ofRepo, useRepoName } from './repo-name';

interface Writing {
  /** Under what its draft is kept. */
  readonly key: string;
  readonly title: string;
  readonly label: string;
  readonly initial: string;
  readonly verb: PromptVerb;
  /** The view holds the text itself: nothing is sent from here, and no draft of it stays. */
  readonly holds: boolean;
  /** null keeps the draft and sends nothing. */
  readonly answer: (text: string | null) => void;
}

/** A short name for a text, so that each message written to keeps a draft of its own. */
function hashOf(text: string): string {
  let hash = 5381;
  for (let at = 0; at < text.length; at += 1) hash = (Math.imul(hash, 33) ^ text.charCodeAt(at)) >>> 0;
  return hash.toString(36);
}

function WriteBox({ writing, focused, dialogs }: Readonly<{ writing: Writing; focused: boolean; dialogs: Dialogs }>): ReactNode {
  const drafts = useDrafts();
  const [text, setText] = useState(() => drafts.read(writing.key) || writing.initial);
  const [preview, setPreview] = useState(false);
  const write = (next: string): void => {
    setText(next);
    drafts.keep(writing.key, next === writing.initial ? '' : next);
  };
  // What was written is thrown away only after a yes; with nothing written there is nothing to ask.
  const startOver = async (): Promise<void> => {
    const asked = { title: 'Start over?', text: `What you wrote in “${writing.title}” is thrown away.`, yes: 'Start over', danger: true };
    if (text === writing.initial || (await dialogs.confirm(asked))) write(writing.initial);
  };
  // The page under it keeps its escape to itself while this is there.
  useHoldsEscape(focused);
  const says = writing.holds ? 'keeps the text' : `${writing.verb}s`;
  useKeys(focused, [
    { key: 'ctrl+s', label: writing.holds ? 'done' : writing.verb, run: () => writing.answer(text) },
    { key: 'ctrl+p', label: preview ? 'write' : 'preview', run: () => setPreview((was) => !was) },
    { key: 'ctrl+r', label: 'start over', run: () => void startOver() },
    { key: 'escape', label: 'keep the draft', run: () => writing.answer(null) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(preview ? `${writing.title} · preview` : writing.title)} tone="accent" />
      {writing.label ? <Message text={plainText(writing.label)} /> : null}
      {preview ? (
        <MarkdownText content={text || '*Nothing to preview.*'} focused={focused} />
      ) : (
        <box flexDirection="row" flexShrink={0} paddingLeft={1} paddingRight={1}>
          <TextField value={text} onChange={write} focused={focused} multiline />
        </box>
      )}
      <Message text={`ctrl+s ${says} · ctrl+p previews · ctrl+r starts over · esc keeps the draft`} />
    </box>
  );
}

export interface Writes {
  readonly dialogs: Dialogs;
  readonly change: Change;
  /** The repository written to, which the box names where the project has several. */
  readonly ref?: { readonly folder: string };
}

export interface Writer<C> {
  /** The context given, writing here and dropping a draft once it was taken. */
  readonly context: C;
  readonly writing: boolean;
  /** What stands in place of the page while writing. */
  readonly box: ReactNode;
}

/** `scope` names the request: a draft of one is not offered to another. `holds`: see the top of the file. */
export function useWriter<C extends Writes>(context: C, scope: string, focused: boolean, holds = false): Writer<C> {
  const drafts = useDrafts();
  const nameOf = useRepoName();
  const [writing, setWriting] = useState<Writing | null>(null);
  const toSend = useRef<string | null>(null);
  const prompt: Dialogs['prompt'] = (asked) => {
    if (!asked.multiline) return context.dialogs.prompt(asked);
    const { label = '', initial = '' } = asked;
    const title = ofRepo(nameOf(context.ref?.folder ?? ''), asked.title);
    const asWas = `${label}\n${initial}`;
    const key = `forge-text:${scope}:${title}:${hashOf(asWas)}`;
    return new Promise((resolve) => {
      const answer = (text: string | null): void => {
        setWriting(null);
        // Held by the view from now: a draft left here would come back in the next new one.
        if (holds && text !== null) drafts.keep(key, '');
        else if (text?.trim()) toSend.current = key;
        resolve(text);
      };
      setWriting({ key, title, label, initial, verb: asked.verb, holds, answer });
    });
  };
  const send: Change['send'] = async (run, done, failed) => {
    const key = toSend.current;
    toSend.current = null;
    const ok = await context.change.send(run, done, failed);
    if (ok && key !== null) drafts.keep(key, '');
    return ok;
  };
  const written: C = { ...context, dialogs: { ...context.dialogs, prompt }, change: { ...context.change, send } };
  return { context: written, writing: writing !== null, box: writing ? <WriteBox key={writing.key} writing={writing} focused={focused} dialogs={context.dialogs} /> : null };
}

/** The page under a writer, or under what else stands in its place: kept as it was, out of sight. */
export function Under({ hidden, children }: Readonly<{ hidden: boolean; children: ReactNode }>): ReactNode {
  return (
    <box flexDirection="column" visible={!hidden} {...(hidden ? { height: 0 } : { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 1 })}>
      {children}
    </box>
  );
}
