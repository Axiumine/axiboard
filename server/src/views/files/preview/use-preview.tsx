// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The switch between a file's source and its preview (ctrl+t), as the desktop's viewer has it: Markdown and JSON open
// as they were last switched, preview at first; HTML opens as its preview; a file opened at a line shows its source.
// The preview draws the text as it is in the editor, saved or not.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCommands } from '../../../ui/command-registry';
import type { KeyBinding, ViewTarget } from '../../../ui/contract';
import { escapeIsHeld } from '../../../ui/hooks';
import { preference, usePreference } from '../../../ui/preferences';
import { refPath, type FileRef } from '../document';
import { htmlToMarkdown } from './html-markdown';
import { JsonPreview } from './json-view';
import { previewKind, type PreviewKind } from './kind';
import { MarkdownPreview } from './markdown-view';

interface PreviewAsked {
  readonly file: FileRef;
  /** The editor's text now. */
  readonly text: () => string;
  readonly focused: boolean;
  readonly about: ViewTarget;
  /** A file with nothing in it that is not there yet: it opens to be written. */
  readonly fresh: boolean;
  /** Puts the editor's cursor there, once the source shows. */
  readonly jump: (line: number, column: number) => void;
  /** What the editor does when its text changes. */
  readonly changed: () => void;
  /** Leaves the editor: the preview has its own Escape, as the text has the editor's. */
  readonly close: () => void;
}

interface Previewing {
  /** The preview stands where the text is. */
  readonly on: boolean;
  readonly keys: readonly KeyBinding[];
  readonly node: ReactNode;
  /** To be told of each change of the text: it is drawn again. */
  readonly onChange: () => void;
  /** Back to the text, as for a find, which searches it. */
  readonly source: () => void;
}

const flag = (stored: unknown): boolean | undefined => (typeof stored === 'boolean' ? stored : undefined);
const MARKDOWN = preference('files.previewMarkdown', true, flag);
const JSON_TREE = preference('files.previewJson', true, flag);

/** What the target says of this file. The tabs share one target: another file's line or section is not this one's. */
function focusOf({ file, about }: PreviewAsked): Readonly<Record<string, string>> {
  const asked: Readonly<Record<string, string>> = { ...about.focusOn };
  const named = asked['filePath'] ?? `${about.folder}/${asked['path']}`;
  return named === refPath(file) ? asked : {};
}

/** Whether the preview shows, and how that is switched and remembered. */
function useMode(kind: PreviewKind | null, asked: PreviewAsked): { on: boolean; set: (on: boolean, keep: boolean) => void } {
  const { about, fresh } = asked;
  const line = focusOf(asked)['line'];
  const [markdown, keepMarkdown] = usePreference(MARKDOWN);
  const [json, keepJson] = usePreference(JSON_TREE);
  const remembered = { markdown, json, html: true };
  const [first] = useState(() => kind !== null && !line && !(kind === 'markdown' && fresh) && remembered[kind]);
  const [on, setOn] = useState(first);
  // A file that is open already, asked for at a line, shows the line in its source.
  useEffect(() => {
    if (line) setOn(false);
  }, [about, line]);
  const set = (next: boolean, keep: boolean): void => {
    setOn(next);
    if (!keep) return;
    if (kind === 'markdown') keepMarkdown(next);
    if (kind === 'json') keepJson(next);
  };
  return { on, set };
}

/** A page is turned into Markdown once for each text of it, not at each draw. */
function HtmlPreview({ source, ...shown }: Readonly<Parameters<typeof MarkdownPreview>[0]>): ReactNode {
  const content = useMemo(() => htmlToMarkdown(source), [source]);
  return <MarkdownPreview source={content} {...shown} />;
}

function previewOf(kind: PreviewKind, asked: PreviewAsked, source: () => void): ReactNode {
  const { file, text, about, focused, jump } = asked;
  const path = refPath(file);
  if (kind === 'json') {
    const go = (line: number, column: number): void => {
      source();
      jump(line, column);
    };
    return <JsonPreview source={text()} path={path} focused={focused} jump={go} />;
  }
  const Page = kind === 'html' ? HtmlPreview : MarkdownPreview;
  return <Page source={text()} path={path} about={{ ...about, focusOn: focusOf(asked) }} focused={focused} />;
}

export function usePreview(asked: PreviewAsked): Previewing {
  const kind = previewKind(refPath(asked.file));
  const { on, set } = useMode(kind, asked);
  const [, setDrawn] = useState(0);
  const toggle = (): void => set(!on, true);
  // Going to the text for a while, as to where a file is broken, is not a choice to stop reading its preview.
  const source = (): void => set(false, false);
  const label = on ? 'source' : 'preview';
  useCommands(kind && asked.focused ? [{ id: 'file-preview', label: on ? 'Back to editor' : 'Preview file', group: 'File', run: toggle }] : []);
  const leave = (): void => {
    // A filter of the preview holds Escape.
    if (!escapeIsHeld()) asked.close();
  };
  const keys: KeyBinding[] = kind ? [{ key: 'ctrl+t', label, run: toggle }] : [];
  return {
    on,
    keys: on ? [...keys, { key: 'escape', label: 'close', run: leave }] : keys,
    node: on && kind ? previewOf(kind, asked, source) : null,
    source,
    onChange: () => {
      asked.changed();
      if (on) setDrawn((drawn) => drawn + 1);
    },
  };
}
