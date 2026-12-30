// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's record panel draws: its placeholders, the head of the Uncommitted Changes, the file open in the
// record (under the commit's text, in a window of its own, expanded) and the people of a commit. details.tsx gives them
// the page's icons and what their buttons do. A leaf: it imports only leaves of the view.
import { Fragment, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../../ui/Icon';
import { issueUrlOf } from './view-values';
import { gitGraphDetailsKey } from './inline-scrolls';
import { gitGraphFileStatusGlyph } from './render';
import type { GgOpenFile, GgState } from './types';

type UncommittedProps = Readonly<{
  repoPath: string;
  repoName: string;
  maximized: boolean;
  maximizeIcon: string;
  windowIcon: string;
  onMaximize: () => void;
  onWindow: () => void;
  onClose: () => void;
  /** The Changes of the repository. */
  children: ReactNode;
}>;

export function GgUncommittedView({ repoPath, repoName, maximized, maximizeIcon, windowIcon, onMaximize, onWindow, onClose, children }: UncommittedProps): ReactElement {
  const maxLabel = maximized ? 'Back among the commits' : 'Expand over the History';
  return (
    <div className={`gg-uncommitted${maximized ? ' is-maximized' : ''}`} id="gg-uncommitted">
      <div className="gg-uncommitted-head">
        <span className="gg-uncommitted-title">Uncommitted Changes</span>
        <span className="gg-uncommitted-repo mono" title={repoPath}>
          {repoName}
        </span>
        <span className="gg-details-diff-actions">
          {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (gitGraphIcon, a fixed name) */}
          <button type="button" className="gg-icon-btn" id="gg-uncommitted-max" title={maxLabel} aria-label={maxLabel} aria-pressed={maximized} onClick={onMaximize} dangerouslySetInnerHTML={{ __html: maximizeIcon }} />
          {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (gitGraphIcon, a fixed name) */}
          <button type="button" className="gg-icon-btn" id="gg-uncommitted-window" title="Open in a window of its own" aria-label="Open in a window of its own" onClick={onWindow} dangerouslySetInnerHTML={{ __html: windowIcon }} />
          <button type="button" className="gg-icon-btn gg-details-diff-close" id="gg-uncommitted-close" title="Close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </span>
      </div>
      {children}
    </div>
  );
}

/** The note after a file's name, by how it was opened. */
function fileNote(kind: string): string {
  if (kind === 'revision') return 'At this revision';
  return kind === 'working' ? 'With the working file' : '';
}

/** A renamed file's old name, before its new one. */
const renamedFrom = (file: GgOpenFile): string => (file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ` : '');

type OpenFileProps = Readonly<{
  file: GgOpenFile;
  /** The file's status, as text, and its letter ('' when it has none). */
  status: string;
  glyph: string;
  expandIcon: string;
  windowIcon: string;
  onExpand: () => void;
  onWindow: () => void;
  onClose: () => void;
}>;

export function GgOpenFileView({ file, status, glyph, expandIcon, windowIcon, onExpand, onWindow, onClose }: OpenFileProps): ReactElement {
  const note = fileNote(file.kind);
  const renamed = renamedFrom(file);
  return (
    <div className="gg-details-diff" id="gg-details-diff">
      <div className="gg-details-diff-head">
        {glyph ? <span className={`gg-file-status gg-file-status-${status}`}>{glyph}</span> : null}
        <span className="gg-details-diff-path mono" title={renamed + file.path}>
          {renamed + file.path}
        </span>
        {note ? <span className="gg-details-diff-note">{note}</span> : null}
        <span className="gg-details-diff-actions">
          {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (gitGraphIcon, a fixed name) */}
          <button type="button" className="gg-icon-btn" id="gg-file-expand" title="Expand over the window" aria-label="Expand over the window" onClick={onExpand} dangerouslySetInnerHTML={{ __html: expandIcon }} />
          {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (gitGraphIcon, a fixed name) */}
          <button type="button" className="gg-icon-btn" id="gg-file-window" title="Open in a window of its own" aria-label="Open in a window of its own" onClick={onWindow} dangerouslySetInnerHTML={{ __html: windowIcon }} />
          <button type="button" className="gg-icon-btn gg-details-diff-close" id="gg-file-close" title="Close the file" aria-label="Close the file" onClick={onClose}>
            ×
          </button>
        </span>
      </div>
      <div className="gg-inline-diff-body" id="gg-inline-diff-body"></div>
    </div>
  );
}

type FileWindowProps = Readonly<{ file: GgOpenFile; spec: Readonly<{ label?: string; subject?: string }>; status: string; glyph: string }>;

export function GgFileWindowView({ file, spec, status, glyph }: FileWindowProps): ReactElement {
  const note = fileNote(file.kind);
  const renamed = renamedFrom(file);
  return (
    <div className="gg-file-in-window">
      <div className="gg-details-diff-head gg-file-window-head">
        {spec.label ? <span className="mono gg-file-window-commit">{spec.label}</span> : null}
        {spec.subject ? (
          <span className="gg-file-window-subject" title={spec.subject}>
            {spec.subject}
          </span>
        ) : null}
        {glyph ? <span className={`gg-file-status gg-file-status-${status}`}>{glyph}</span> : null}
        <span className="gg-details-diff-path mono" title={renamed + file.path}>
          {renamed + file.path}
        </span>
        {note ? <span className="gg-details-diff-note">{note}</span> : null}
      </div>
      <div className="gg-inline-diff-body" id="gg-file-window-body"></div>
    </div>
  );
}

type PeopleProps = Readonly<{
  authorName: string;
  authorEmail: string;
  committerName: string;
  /** The author's avatar, when avatars are on. */
  avatar: ReactNode;
  authorDate: string;
  /** When the commit date is another one than the author's. */
  committed: string | null;
  signatureHtml: string;
}>;

/** Who wrote a commit, when, and who committed it. */
export function GgCommitPeople({ authorName, authorEmail, committerName, avatar, authorDate, committed, signatureHtml }: PeopleProps): ReactElement {
  return (
    <>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Author:</span> {avatar}
        {authorName}
        {' <'}
        <a className="gg-link" href={`mailto:${authorEmail}`}>
          {authorEmail}
        </a>
        {'>'}
      </div>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Date:</span> {authorDate}
        {committed === null ? null : (
          <>
            {' '}
            <span className="gg-detail-secondary">(committed {committed})</span>
          </>
        )}
      </div>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Committer:</span> {committerName}
        <Icon svg={signatureHtml} />
      </div>
    </>
  );
}

/** Tree or List, for the record that is open. */
export function GgFileViewButtons({ fileViewType, onChoose }: Readonly<{ fileViewType: string; onChoose: (view: string) => void }>): ReactElement {
  return (
    <div className="gg-file-view-toggle">
      <button type="button" className={`gg-toggle-btn${fileViewType !== 'list' ? ' active' : ''}`} data-view="tree" onClick={() => onChoose('tree')}>
        Tree
      </button>
      <button type="button" className={`gg-toggle-btn${fileViewType === 'list' ? ' active' : ''}`} data-view="list" onClick={() => onChoose('list')}>
        List
      </button>
    </div>
  );
}

type GridProps = Readonly<{
  onClose: () => void;
  /** Tree/List and Code Review, above the files. */
  bar: ReactNode;
  files: ReactNode;
  /** The commit's own text, or what is compared. */
  header: ReactNode;
  /** The file open from the list, or null. */
  file: ReactNode;
}>;

/** The files on the left, with their bar on top; on the right the text, and under it the open file, filling the rest of the panel. */
export function GgRecordGrid({ onClose, bar, files, header, file }: GridProps): ReactElement {
  return (
    <>
      <button type="button" className="gg-details-close" id="gg-details-close" onClick={onClose}>
        ×
      </button>
      <div className={`gg-details-grid${file ? ' gg-details-has-file' : ''}`}>
        <div className="gg-details-files">
          <div className="gg-details-files-bar">{bar}</div>
          {files}
        </div>
        <div className="gg-details-side">
          <div className="gg-details-text">{header}</div>
          {file}
        </div>
      </div>
    </>
  );
}

/** The slot of the expanded file's viewer (gitGraphEnsureDiffHost), under its close button. */
export function GgDiffHostView({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  return (
    <>
      <button type="button" className="gg-details-close" onClick={onClose}>
        ×
      </button>
      <div className="gg-diff-host-content"></div>
    </>
  );
}

/** The repository's Issue Regex and Issue URL, as its config holds them. */
export interface GgIssueLinking {
  regex?: string;
  url?: string;
}

type LinkMenu = (e: ReactMouseEvent<HTMLElement>) => void;

type SubjectLinksProps = Readonly<{ value: string; re: RegExp; url: string; onLinkMenu: LinkMenu }>;

/** A subject with the Issue Regex's matches as links to their Issue URL. */
export function GgSubjectLinks({ value, re, url: template, onLinkMenu }: SubjectLinksProps): ReactElement {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    if (m[0] === '') {
      re.lastIndex += 1;
      continue;
    } // never loop forever on a zero-width match
    const url = issueUrlOf(template, m);
    if (m.index > lastIndex) parts.push(value.slice(lastIndex, m.index));
    parts.push(
      <a key={parts.length} className="gg-link" data-gg-kind="link" href={url} target="_blank" rel="noopener" onContextMenu={onLinkMenu}>
        {m[0]}
      </a>,
    );
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  return <>{parts}</>;
}

type ParentLinksProps = Readonly<{ parents: readonly string[]; onMenu: LinkMenu; onOpen: (e: ReactMouseEvent<HTMLElement>, hash: string) => void }>;

/** A commit's parents by plain hash, each a link to its row. */
export function GgParentLinks({ parents, onMenu, onOpen }: ParentLinksProps): ReactElement {
  if (!parents.length) return <>none (root commit)</>;
  return (
    <>
      {parents.map((p, i) => (
        <Fragment key={p}>
          {i > 0 ? ', ' : null}
          <a className="gg-link mono" data-gg-kind="link" data-gg-hash={p} href="#" onContextMenu={onMenu} onClick={(e) => onOpen(e, p)}>
            {p}
          </a>
        </Fragment>
      ))}
    </>
  );
}

export function GgLoading(): ReactElement {
  return (
    <div className="gg-loading">
      <span className="gg-loading-dot"></span>Loading…
    </div>
  );
}

type CommitFieldsProps = Readonly<{ hash: string; subject: ReactNode; parents: ReactNode; people: ReactNode; bodyHtml: string; onBodyMenu: (e: ReactMouseEvent<HTMLElement>) => void }>;

/** A commit of the record: its hash, subject and parents, its people and dates, then its body (HTML already escaped). */
export function GgCommitFields({ hash, subject, parents, people, bodyHtml, onBodyMenu }: CommitFieldsProps): ReactElement {
  return (
    <>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Commit:</span> <span className="mono">{hash}</span>
      </div>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Subject:</span> {subject}
      </div>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Parents:</span> {parents}
      </div>
      {people}
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitGraphLinkifyBody escapes the body first; its link addresses can hold no quote or angle bracket */}
      <div className="gg-detail-body" onContextMenu={onBodyMenu} dangerouslySetInnerHTML={{ __html: bodyHtml }} />
    </>
  );
}

export function GgDetailsDiffNone({ message }: Readonly<{ message: string | null }>): ReactElement {
  return <div className="gg-details-diff-none">{message}</div>;
}

/** The file open in the record that is open now, or null. */
export function gitGraphOpenFileFor(state: GgState): GgOpenFile | null {
  const file = state.openFile;
  return file && file.detailsKey === gitGraphDetailsKey(state) ? file : null;
}

/** A file in a window of its own: its commit and subject, its name, and the slot of its diff. */
export function GgFileWindow({ file, spec }: Readonly<{ file: GgOpenFile; spec: { label?: string; subject?: string } }>): ReactElement {
  return <GgFileWindowView file={file} spec={spec} status={file.status ?? ''} glyph={file.status ? gitGraphFileStatusGlyph(file.status) : ''} />;
}
