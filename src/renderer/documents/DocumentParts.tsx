// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a viewer draws around a document: the toolbar the editor's page listed, the notices, and what stands in the place of
// a document that cannot be shown.
import type { ReactElement } from 'react';
import type { DocumentToolbarItem } from '../../../shared/src/document-protocol';
import { Icon } from '../ui/Icon';
import { documentIcon } from './document-icons';
import type { EmptyDocument } from './kinds';

export interface DocumentNoticeState {
  text: string;
  actions: { id: string; label: string; title?: string }[];
}

/** A list of the page's: styles, how the changes are shown. */
function BarSelect({ item, onCommand }: Readonly<{ item: DocumentToolbarItem; onCommand: (id: string) => void }>): ReactElement {
  return (
    <select className="viewer-document-select" title={item.title} aria-label={item.title} value={item.value ?? ''} disabled={item.disabled} onChange={(event) => onCommand(`${item.id}:${event.target.value}`)}>
      {item.options?.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function BarButton({ item, onCommand }: Readonly<{ item: DocumentToolbarItem; onCommand: (id: string) => void }>): ReactElement {
  const icon = documentIcon(item.icon);
  return (
    <button
      type="button"
      className={item.pressed ? 'viewer-document-btn on' : 'viewer-document-btn'}
      title={item.title}
      aria-label={item.title}
      aria-pressed={item.pressed}
      disabled={item.disabled}
      // The selection in the page stays while a tool is picked.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onCommand(item.id)}
    >
      {icon ? <Icon svg={icon} /> : null}
      {item.text ? <span>{item.text}</span> : null}
    </button>
  );
}

export function DocumentBar({ items, onCommand }: Readonly<{ items: DocumentToolbarItem[]; onCommand: (id: string) => void }>): ReactElement {
  return (
    <div className="viewer-document-bar" role="toolbar" aria-label="Document">
      {items.map((item, index) => (
        <span key={item.id} className={index > 0 && items[index - 1]?.group !== item.group ? 'viewer-document-item set-apart' : 'viewer-document-item'}>
          {item.options ? <BarSelect item={item} onCommand={onCommand} /> : <BarButton item={item} onCommand={onCommand} />}
        </span>
      ))}
    </div>
  );
}

export function DocumentNotice({ notice, onAction }: Readonly<{ notice: DocumentNoticeState; onAction: (id: string) => void }>): ReactElement {
  return (
    <div className="viewer-conflict-bar viewer-document-notice" role="alert">
      <span className="viewer-conflict-text">{notice.text}</span>
      {notice.actions.map((action) => (
        <button key={action.id} type="button" className="viewer-conflict-btn" title={action.title} onClick={() => onAction(action.id)}>
          {action.label}
        </button>
      ))}
    </div>
  );
}

export interface EmptyContent extends EmptyDocument {
  onOpen: () => void;
  onReveal: () => void;
}

export function DocumentEmpty({ title, detail, onOpen, onReveal }: Readonly<EmptyContent>): ReactElement {
  return (
    <div className="viewer-document-empty">
      <h2>{title}</h2>
      <p>{detail}</p>
      <div>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" onClick={onOpen}>
          Open in the default app
        </button>
        <button type="button" className="ws-btn ws-btn--sm" onClick={onReveal}>
          {window.api.platform === 'darwin' ? 'Reveal in Finder' : 'Show in folder'}
        </button>
      </div>
    </div>
  );
}
