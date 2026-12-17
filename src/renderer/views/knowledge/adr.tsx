// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's ADR view (legacy renderKnowledgeAdr, knLoadAdr in
// project-knowledge-analysis.js): manage_adr, the folder's architecture decision record, kept by
// CBM beside its graph (not in the repository), read as Markdown and edited in the app's editor
// (the app's createCodeEditor, made once in a slot React never fills) or in a textarea.
import { memo, useRef, useState } from 'react';
import type { MouseEvent, RefObject } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { AdrOutline } from '../../../../shared/src/knowledge-model';
import { editorGlobal } from '../../editor/factories';
import { pageDomPurify, pageMarked } from '../../app/page-vendors';
import { escapeHtml } from '../../ui/utils';
import { pathBasename } from '../worktrees/worktrees-list';
import { KnIcon, KnNotice } from './components';
import { knErrorText, useFullRedraw, useOnceAfterDraw, useWhileDrawn, viewConnected } from './explore-common';
import type { KnowledgeViewProps } from './registry';
import { knCall, knNumber, knToastError, knViewData } from './state';
import type { KnProject, KnResult, KnTabState } from './state';

export const KN_ADR_TEMPLATE = `# Architecture decisions

## Context
What the system is, and the forces that shape it.

## Decision
What was decided, and what it rules out.

## Consequences
What becomes easier, what becomes harder.

## Status
Accepted
`;

/** The ADR view's data of a folder (legacy knAdrState). */
export interface AdrView {
  init?: boolean;
  content: string | null;
  outline: AdrOutline | null;
  loading: boolean;
  error: unknown;
  editing: boolean;
  draft: string;
  [key: string]: unknown;
}

export function knAdrState(s: KnTabState, folder: string): AdrView {
  const d = knViewData<AdrView>(s, 'adr', folder);
  if (!d.init) Object.assign(d, { init: true, content: null, outline: null, loading: false, error: null, editing: false, draft: '' });
  return d;
}

export async function knLoadAdr(project: KnProject, folder: string, d: AdrView): Promise<void> {
  d.loading = true;
  const [got, outline] = await Promise.all([
    knCall<KnResult & { content?: unknown }>('knowledgeAdr', project.id, folder, { mode: 'get' }),
    knCall('knowledgeAdr', project.id, folder, { mode: 'outline' }),
  ]);
  d.loading = false;
  d.error = got?.error || null;
  d.content = got?.error ? null : (typeof got?.content === 'string' ? got.content : '');
  d.outline = outline?.error ? null : KnowledgeModel.adrOutline(outline);
}

interface MarkdownApi {
  parse(text: string): string;
}

interface SanitizerApi {
  sanitize(html: string): string;
}

/** Markdown as safe HTML (legacy knMarkdownHtml): the plain text when the page has no parser or sanitizer. */
export function knMarkdownHtml(text: unknown): string {
  const marked: MarkdownApi | null = pageMarked() as MarkdownApi | null;
  const purify: SanitizerApi | null = pageDomPurify();
  const raw = marked ? marked.parse(String(text || '')) : `<pre>${escapeHtml(String(text ?? ''))}</pre>`;
  return purify ? purify.sanitize(raw) : `<pre>${escapeHtml(String(text ?? ''))}</pre>`;
}

/** The members of the app's editor this view calls (a CodeMirror view). */
interface KnEditor {
  focus(): void;
  destroy(): void;
}

type CodeEditorFn = (host: HTMLElement, options: { doc: string; language: string; wrap: boolean; onChange: () => void }) => KnEditor;

/** What the record's editor is made in and found from: its slot or the textarea that stands in for it, and the tab's host. */
interface AdrEditorParts {
  slot: RefObject<HTMLDivElement | null>;
  area: RefObject<HTMLTextAreaElement | null>;
  hostRef: KnowledgeViewProps['hostRef'];
  editable: CodeEditorFn | null;
}

/** The record's editor: made when the page is on screen, destroyed with it (a view left alone keeps its listeners on window). */
function useAdrEditor({ slot, area, hostRef, editable }: Readonly<AdrEditorParts>, d: AdrView, changed: () => void): void {
  useWhileDrawn(() => {
    const host = slot.current;
    if (!editable || !host) { area.current?.focus(); return undefined; }
    // The app's editor, in Markdown: find and replace, go to a heading, the rest.
    const getText = editorGlobal('cmGetText') as unknown as ((editor: KnEditor) => string) | null;
    const editor = editable(host, { doc: d.draft, language: 'markdown', wrap: true, onChange: () => { d.draft = getText ? getText(editor) : ''; changed(); } });
    // Cmd/Ctrl+S saves, as the Save button.
    const onKeySave = (e: Event): void => {
      e.stopPropagation();
      const button = hostRef.current?.querySelector<HTMLButtonElement>('[data-kn-act="save"]');
      if (button && !button.disabled) button.click();
    };
    host.addEventListener('cm-save', onKeySave);
    editor.focus();
    return () => { host.removeEventListener('cm-save', onKeySave); editor.destroy(); };
  });
}

/** The record being written: the editor (or a textarea), its size against the limit, Cancel and Save. */
function AdrEdit({ project, folder, d, hostRef, full }: { project: KnProject; folder: string; d: AdrView; hostRef: KnowledgeViewProps['hostRef']; full: (sync?: boolean) => void }) {
  const [init] = useState(() => ({ draft: d.draft, editable: editorGlobal('createCodeEditor') as unknown as CodeEditorFn | null }));
  const [bytes, setBytes] = useState(() => KnowledgeModel.utf8Bytes(init.draft));
  const save = useRef<HTMLButtonElement | null>(null);
  const slot = useRef<HTMLDivElement | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);

  const changed = (): void => {
    const size = KnowledgeModel.utf8Bytes(d.draft);
    setBytes(size);
    if (save.current) save.current.disabled = size > 8000;
  };
  const onSave = async (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.disabled = true;
    const r = await knCall('knowledgeAdr', project.id, folder, { mode: 'update', content: d.draft });
    // Legacy enabled the button again here through event.currentTarget, which is gone after the await: it stays disabled.
    if (knToastError(r)) return;
    d.editing = false;
    d.content = null;
    full();
  };

  // The editor is made once, when the page is drawn (not by an update of it).
  useAdrEditor({ slot, area, hostRef, editable: init.editable }, d, changed);

  return (
    <div className="kn-adr-edit">
      {init.editable
        ? <div className="kn-adr-text kn-adr-editor" ref={slot} />
        : <textarea className="ws-input mono kn-adr-text" data-kn-field="draft" spellCheck aria-label="Decision record" defaultValue={init.draft} ref={area} onChange={(e) => { d.draft = e.target.value; changed(); }} />}
      <div className="kn-adr-foot"><span className={`ws-help${bytes > 8000 ? ' kn-error-text' : ''}`} data-kn-bytes="">{`${knNumber(bytes)} / 8,000 bytes`}</span><span className="kn-spacer" />
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="cancel" onClick={() => { d.editing = false; full(); }}>Cancel</button>
        <button type="button" className="ws-btn ws-btn--primary" data-kn-act="save" disabled={bytes > 8000} ref={save} onClick={(e) => { void onSave(e); }}>Save</button></div>
    </div>
  );
}

const AdrPageView = memo(function AdrPageView({ project, folder, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knAdrState(s, folder);
  const loadsNow = d.content == null && !d.loading && !d.error;
  useOnceAfterDraw(() => {
    // Legacy: drawing the view without the record reads it, once (a draw while it reads does not).
    if (d.content == null && !d.loading && !d.error) {
      void knLoadAdr(project, folder, d).then(() => { if (viewConnected(hostRef)) full(); });
    }
  });
  if (loadsNow || d.loading) return <div className="kn-page"><div className="kn-loading">Reading the decision record…</div></div>;

  // The Edit button is drawn for a record that has text only.
  const edit = () => { d.editing = true; d.draft = d.content as string; full(); };
  let content;
  if (d.editing) content = <AdrEdit project={project} folder={folder} d={d} hostRef={hostRef} full={full} />;
  else if (d.error) content = <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  else if (!d.content || !d.content.trim()) {
    content = (
      <KnNotice title="No decision record yet" text="The ADR is the folder's architecture decisions in Markdown, kept by codebase-memory-mcp beside the graph (not in the repository). Agents read it with manage_adr; decisions found in the repository's own docs show up as ADR nodes in the graph."
        actions={<button type="button" className="ws-btn ws-btn--primary" data-kn-act="start" onClick={() => { d.editing = true; d.draft = KN_ADR_TEMPLATE; full(); }}><KnIcon name="plus" size={12} /><span>Start one</span></button>} />
    );
  } else {
    const toc = d.outline && d.outline.headings.length
      ? <nav className="kn-adr-toc">{d.outline.headings.map((h, i) => <span className="kn-adr-toc-item" style={{ paddingLeft: `${(h.level - 1) * 12}px` }} key={i}>{h.title}</span>)}</nav>
      : null;
    content = <div className="kn-adr">{toc}<article className="kn-adr-body markdown-body" dangerouslySetInnerHTML={{ __html: knMarkdownHtml(d.content) }} /></div>;
  }
  return (
    <div className="kn-page">
      <div className="kn-section-title"><span>{`Architecture decisions of ${pathBasename(folder)}`}</span>
        {!d.editing && d.content && d.content.trim() ? <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="edit" onClick={edit}><KnIcon name="pencil" size={11} /><span>Edit</span></button> : null}</div>
      {content}
    </div>
  );
});

export function KnowledgeAdr(props: KnowledgeViewProps) {
  const [gen, full] = useFullRedraw();
  return <AdrPageView key={gen} {...props} full={full} />;
}
