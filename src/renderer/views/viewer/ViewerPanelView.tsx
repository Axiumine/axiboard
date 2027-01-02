// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The markup of a viewer panel (viewer-panel.ts) as a React tree: the editor's
// slot, the find bar's anchor and the preview, with the notice and conflict bars
// above and the compare slot after the editor, in the order and with the
// classes, attributes and text the hand-built panel had. It renders INTO the
// panel's container (a root of its own: the toolbar, which the panel puts first,
// is a sibling React does not touch).
//
// What stays imperative is only what the panel hosts: CodeMirror attaches into
// the editor slot (`viewer-panel-editor`) and the compare slot, the preview's
// find bar into the anchor, and the frames of the previews (an iframe is made
// again for each draw, as before, never moved). The slots are rendered without
// children, so a render never touches what is attached in them.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { JsonReaderTree } from './JsonReaderTree';
import type { JsonReaderNode, JsonReaderState } from './json-reader';
import { present } from '../../../common/present';
import { ZoomableImage } from '../../ui/ZoomableImage';
import { DocumentBar, DocumentEmpty, DocumentNotice } from '../../documents/DocumentParts';
import type { DocumentNoticeState, EmptyContent } from '../../documents/DocumentParts';
import type { DocumentToolbarItem } from '../../../../shared/src/document-protocol';
import type { BoardFile } from '../../../../shared/src/workboard/file';
import { Drawing } from '../workboard/widgets/Drawing';

/** What the preview shows (nothing when null). `key` is new for each draw: a new element, as the hand-built panel made. */
export type ViewerPreviewContent =
  | { kind: 'markdown'; html: string }
  | { kind: 'frame'; key: number; title: string; src?: string; srcDoc?: string; isolated: boolean; onLoad?: (frame: HTMLIFrameElement) => void }
  | { kind: 'image'; key: number; alt: string; src: string }
  | { kind: 'json'; key: number; tree: JsonReaderNode; state: JsonReaderState; firstRender: boolean }
  | { kind: 'json-error'; key: number; message: string; onJump: () => void }
  | { kind: 'drawing'; key: number; label: string; file: BoardFile }
  | ({ kind: 'document-empty'; key: number } & EmptyContent);

/** Which of the two bars above the editor exist, last made first (each was put right under the toolbar). */
export type ViewerPanelBar = 'notice' | 'conflict';

/** The panel's state the markup is drawn from. */
export interface ViewerPanelUi {
  editorHidden: boolean;
  /** The compare slot (after the editor) exists. */
  compareHost: boolean;
  /** The conflict bar says it compares (Back to Editor). */
  comparing: boolean;
  bars: ViewerPanelBar[];
  noticeText: string;
  noticeHidden: boolean;
  conflictHidden: boolean;
  previewClass: string;
  previewDisplay: 'none' | 'block' | 'flex';
  preview: ViewerPreviewContent | null;
  /** The toolbar and the notice of a document (viewer-documents.ts). */
  documentBar: DocumentToolbarItem[] | null;
  documentNotice: DocumentNoticeState | null;
}

export function initialViewerPanelUi(): ViewerPanelUi {
  return {
    editorHidden: false,
    compareHost: false,
    comparing: false,
    bars: [],
    noticeText: '',
    noticeHidden: false,
    conflictHidden: false,
    previewClass: 'markdown-preview',
    previewDisplay: 'none',
    preview: null,
    documentBar: null,
    documentNotice: null,
  };
}

/** The elements the panel keeps (a ref callback each) and the handlers of its markup. */
export interface ViewerPanelHooks {
  editor: (element: HTMLDivElement | null) => void;
  compare: (element: HTMLDivElement | null) => void;
  findAnchor: (element: HTMLDivElement | null) => void;
  preview: (element: HTMLDivElement | null) => void;
  notice: (element: HTMLDivElement | null) => void;
  conflict: (element: HTMLDivElement | null) => void;
  onPreviewClick: (event: MouseEvent) => void;
  onConflictClick: (event: MouseEvent) => void;
  /** A button of a document's toolbar, or of its notice. */
  onDocumentCommand?: (id: string) => void;
  onDocumentAction?: (id: string) => void;
}

const CONFLICT_TEXT = 'This file changed on disk, and you have unsaved changes.';
const COMPARE_TEXT = 'Red is the file on disk, green your unsaved changes.';

function ConflictBar({ ui, hooks }: Readonly<{ ui: ViewerPanelUi; hooks: ViewerPanelHooks }>): ReactElement {
  return (
    <div className="viewer-conflict-bar" role="alert" hidden={ui.conflictHidden} ref={hooks.conflict} onClick={(event) => hooks.onConflictClick(event.nativeEvent)}>
      {'\n        '}
      <span className="viewer-conflict-text">{ui.comparing ? COMPARE_TEXT : CONFLICT_TEXT}</span>
      {'\n        '}
      <button type="button" className="viewer-conflict-btn" data-act="reload" title="Take the file as it is on disk; your changes are lost">
        Reload
      </button>
      {'\n        '}
      <button type="button" className="viewer-conflict-btn" data-act="keep" title="Keep your changes; saving writes them over the file">
        Keep Mine
      </button>
      {'\n        '}
      <button type="button" className="viewer-conflict-btn" data-act="compare" title="See the file on disk next to your changes">
        {ui.comparing ? 'Back to Editor' : 'Compare'}
      </button>
    </div>
  );
}

/**
 * A preview's iframe. It is made once per draw (a new key makes a new one) and
 * its navigation is started here, as the hand-built panel did: the load listener
 * (it fires once), then the referrer policy, then the address or the text. The
 * title and the sandbox are drawn with it, before it navigates.
 */
function PreviewFrame({ content }: Readonly<{ content: Extract<ViewerPreviewContent, { kind: 'frame' }> }>): ReactElement {
  const frame = useRef<HTMLIFrameElement>(null);
  // StrictMode runs the effect twice: the frame navigates once.
  const started = useRef(false);
  const { onLoad, isolated, src, srcDoc } = content;
  useLayoutEffect(() => {
    // The ref is set before a layout effect runs.
    const element = present(frame.current, 'frame of the preview');
    const listener = (): void => {
      if (onLoad) onLoad(element);
    };
    element.addEventListener('load', listener, { once: true });
    if (!started.current) {
      started.current = true;
      if (isolated) element.referrerPolicy = 'no-referrer';
      if (srcDoc !== undefined) element.srcdoc = srcDoc;
      else if (src !== undefined) element.src = src;
    }
    return () => element.removeEventListener('load', listener);
  }, [onLoad, isolated, src, srcDoc]);
  return <iframe ref={frame} className="viewer-preview-frame" title={content.title} sandbox={isolated ? 'allow-scripts' : undefined} />;
}

/** An image, or what says it could not be shown (the picture is gone then, as before). */
function PreviewImage({ alt, src }: Readonly<{ alt: string; src: string }>): ReactElement {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className="viewer-preview-error">This image could not be displayed. The file may be damaged or use an unsupported image format.</div>;
  }
  return <ZoomableImage alt={alt} src={src} onError={() => flushSync(() => setFailed(true))} />;
}

function JsonError({ message, onJump }: Readonly<{ message: string; onJump: () => void }>): ReactElement {
  return (
    <div className="json-reader-error">
      <div>{message}</div>
      <button type="button" className="json-reader-jump" onClick={onJump}>
        Show in editor
      </button>
    </div>
  );
}

function previewChildren(content: ViewerPreviewContent | null): ReactElement | null {
  if (!content || content.kind === 'markdown') return null;
  switch (content.kind) {
    case 'frame':
      return <PreviewFrame key={content.key} content={content} />;
    case 'image':
      return <PreviewImage key={content.key} alt={content.alt} src={content.src} />;
    case 'json':
      return <JsonReaderTree key={content.key} tree={content.tree} state={content.state} firstRender={content.firstRender} />;
    case 'drawing':
      return <Drawing key={content.key} elements={content.file.elements} pictures={content.file.assets} label={content.label} isWhole />;
    case 'document-empty':
      return <DocumentEmpty key={content.key} title={content.title} detail={content.detail} onOpen={content.onOpen} onReveal={content.onReveal} />;
    // The last kind: 'json-error'.
    default:
      return <JsonError key={content.key} message={content.message} onJump={content.onJump} />;
  }
}

export function ViewerPanelView({ ui, hooks }: Readonly<{ ui: ViewerPanelUi; hooks: ViewerPanelHooks }>): ReactElement {
  const markdown = ui.preview?.kind === 'markdown' ? ui.preview.html : null;
  return (
    <>
      {ui.bars.map((bar) =>
        bar === 'notice' ? (
          <div key="notice" className="viewer-conflict-bar viewer-notice-bar" role="alert" hidden={ui.noticeHidden} ref={hooks.notice}>
            {ui.noticeText}
          </div>
        ) : (
          <ConflictBar key="conflict" ui={ui} hooks={hooks} />
        ),
      )}
      {ui.documentBar?.length ? <DocumentBar items={ui.documentBar} onCommand={(id) => hooks.onDocumentCommand?.(id)} /> : null}
      {ui.documentNotice ? <DocumentNotice notice={ui.documentNotice} onAction={(id) => hooks.onDocumentAction?.(id)} /> : null}
      <div className="viewer-panel-editor" style={ui.editorHidden ? { display: 'none' } : undefined} ref={hooks.editor} />
      {ui.compareHost ? <div className="viewer-panel-editor viewer-compare" ref={hooks.compare} /> : null}
      <div className="viewer-find-anchor" ref={hooks.findAnchor} />
      <div className={ui.previewClass} style={{ display: ui.previewDisplay }} tabIndex={-1} ref={hooks.preview} onClick={(event) => hooks.onPreviewClick(event.nativeEvent)} dangerouslySetInnerHTML={markdown === null ? undefined : { __html: markdown }}>
        {markdown === null ? previewChildren(ui.preview) : undefined}
      </div>
    </>
  );
}
