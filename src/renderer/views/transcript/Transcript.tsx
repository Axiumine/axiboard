// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message viewer's entries as React (the markup jsonl-viewer.js built with
// createElement and innerHTML). Transcript renders what describeEntries
// (entries.ts) worked out; it draws and changes nothing else. The toggles and
// the full screen image act on the DOM, as the legacy handlers did, because the
// message search opens collapsed sections the same way.
import { createContext, Fragment, useContext, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { mountIsland, unmountIsland } from '../../app/mount';
import type { MouseEvent, ReactElement } from 'react';
import type { CollapsibleView, ContentView, EntryView, ItemView, MetaView, ToolBlockView } from './entries';
import { formatDuration } from './text';
import { pageBody } from '../../ui/overlay-target';
import { usePainter } from '../../theme/react';
import { ZoomableImage } from '../../ui/ZoomableImage';
import { onMarkdownClick } from '../chat/ChatMarkdown';
import { openFileRef } from '../chat/open-file';
import { markCodePaths, usePathLinks } from '../chat/path-links';

/** The session whose conversation is shown: its folder resolves the paths a click opens. */
const SessionContext = createContext<string | null>(null);

/** A message's text, with the files it names as links, as in the chat. */
function Text({ html }: Readonly<{ html: string }>): ReactElement {
  const sessionId = useContext(SessionContext);
  const marked = useMemo(() => markCodePaths(html), [html]);
  const linked = usePathLinks(marked, sessionId);
  const markup = useMemo(() => ({ __html: linked }), [linked]);
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- renderJsonlText sanitizes it, or escapes the text when marked is not there
  return <div className="jsonl-text" onClick={(event) => onMarkdownClick(event, sessionId)} dangerouslySetInnerHTML={markup} />;
}

function OpenFile({ file }: Readonly<{ file: string }>): ReactElement | null {
  const sessionId = useContext(SessionContext);
  if (!sessionId) return null;
  return (
    <button type="button" className="chat-link" onClick={(event) => void openFileRef(sessionId, file, { x: event.clientX, y: event.clientY })}>
      Open {file.split(/[\\/]/).pop()}
    </button>
  );
}

/** Show an image over the page; a click on the overlay takes it away. */
export function openScreenshot(src: string): void {
  // The React root's own element, never in the page: the overlay is portalled to the end of the body.
  const root = document.createElement('div');
  const close = () => unmountIsland(root, { sync: true });
  mountIsland(
    root,
    createPortal(
      <div className="jsonl-screenshot-fullscreen" onClick={close}>
        <ZoomableImage src={src} />
      </div>,
      pageBody(),
    ),
    { sync: true },
  );
}

const isStyled = (element: Element): element is HTMLElement => 'style' in element;

function toggle(event: MouseEvent<HTMLDivElement>): void {
  const header = event.currentTarget;
  const body = header.nextElementSibling;
  if (!body || !isStyled(body)) return;
  const showing = body.style.display !== 'none';
  body.style.display = showing ? 'none' : '';
  header.classList.toggle('expanded', !showing);
}

function Collapsible({ view }: Readonly<{ view: CollapsibleView }>): ReactElement {
  return (
    <div className={view.className}>
      <div className={'jsonl-toggle' + (view.expanded ? ' expanded' : '')} onClick={toggle}>
        {view.header}
      </div>
      <pre className="jsonl-tool-body" style={view.expanded ? undefined : { display: 'none' }}>
        {view.body}
      </pre>
    </div>
  );
}

function Content({ view }: Readonly<{ view: ContentView }>): ReactElement {
  switch (view.kind) {
    case 'collapsible':
      return <Collapsible view={view} />;
    case 'cmd':
      return <pre className="jsonl-tool-cmd-block">{view.text}</pre>;
    case 'diff':
      return (
        <pre className="jsonl-tool-diff">
          {view.lines.map((line, i) => (
            <Fragment key={i}>
              <span className={line.sign === '-' ? 'jsonl-diff-del' : 'jsonl-diff-add'}>{line.sign + ' ' + line.text}</span>
              {'\n'}
            </Fragment>
          ))}
        </pre>
      );
    case 'inline':
      return (
        <div className={view.className}>
          <pre className="jsonl-tool-body">{view.body}</pre>
        </div>
      );
    case 'screenshot':
      return <img className="jsonl-tool-screenshot" src={view.src} alt={view.alt} onClick={() => openScreenshot(view.src)} />;
  }
}

function ToolBlock({ block }: Readonly<{ block: ToolBlockView }>): ReactElement {
  const painter = usePainter();
  return (
    <div className={`jsonl-tool-block${block.isFound ? ' jsonl-tool-found' : ''}`}>
      <div className="jsonl-tool-header">
        <span className="jsonl-tool-bullet" style={painter.style({ color: block.color })}>
          ●
        </span>
        <span className="jsonl-tool-name">{block.label}</span>
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- tool-views.ts escapes every value it puts in a summary */}
        {block.summary ? <span className="jsonl-tool-summary" dangerouslySetInnerHTML={{ __html: block.summary }} /> : null}
        {block.file ? <OpenFile file={block.file} /> : null}
      </div>
      {block.content ? (
        <div className="jsonl-tool-content">
          {block.content.map((part, i) => (
            <Content key={i} view={part} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Item({ item }: Readonly<{ item: ItemView }>): ReactElement {
  switch (item.kind) {
    case 'collapsible':
      return <Collapsible view={item} />;
    case 'text':
      return <Text html={item.html} />;
    case 'image':
      return <img className="jsonl-tool-screenshot jsonl-clickable-img" src={item.src} onClick={(event) => openScreenshot(event.currentTarget.src)} />;
    case 'tool':
      return <ToolBlock block={item.block} />;
  }
}

function Time({ time }: Readonly<{ time: string }>): ReactElement | null {
  return time ? (
    <>
      {' '}
      <span className="jsonl-ts">{time}</span>
    </>
  ) : null;
}

function Meta({ meta }: Readonly<{ meta: MetaView }>): ReactElement {
  switch (meta.kind) {
    case 'title':
      return (
        <div className="jsonl-entry jsonl-meta-entry">
          <span className="jsonl-meta-icon">T</span>
          {' Title set: '}
          <strong>{meta.title}</strong>
        </div>
      );
    case 'duration':
      return (
        <div className="jsonl-entry jsonl-meta-entry">
          <span className="jsonl-meta-icon">{'⏱'}</span>
          {' Turn duration: '}
          <strong>{formatDuration(meta.ms)}</strong>
          <Time time={meta.time} />
        </div>
      );
    case 'command':
      return (
        <div className="jsonl-entry jsonl-meta-entry">
          <span className="jsonl-meta-icon">$</span>
          {' Command: '}
          <code className="jsonl-inline-code">{meta.cmd}</code>
          <Time time={meta.time} />
        </div>
      );
    case 'bash':
      return (
        <div className="jsonl-entry jsonl-meta-entry">
          <span className="jsonl-meta-icon">{'►'}</span>
          {' Bash output' + meta.elapsed}
          {meta.output !== null ? <Collapsible view={{ kind: 'collapsible', className: 'jsonl-tool-result', header: 'Output', body: meta.output, expanded: true }} /> : null}
        </div>
      );
  }
}

function Entry({ view }: Readonly<{ view: EntryView }>): ReactElement {
  switch (view.kind) {
    case 'tool':
      return <ToolBlock block={view.block} />;
    case 'meta':
      return <Meta meta={view.meta} />;
    case 'message':
      return (
        <div className={'jsonl-entry ' + (view.visual === 'user' ? 'jsonl-user' : 'jsonl-assistant')}>
          {view.items.map((item, i) => (
            <Item key={i} item={item} />
          ))}
        </div>
      );
  }
}

/** The viewer's body: one element for each entry. */
export function Transcript({ entries, sessionId = null }: Readonly<{ entries: EntryView[]; sessionId?: string | null }>): ReactElement {
  return (
    <SessionContext.Provider value={sessionId}>
      {entries.map((view, i) => (
        <Entry key={i} view={view} />
      ))}
    </SessionContext.Provider>
  );
}
