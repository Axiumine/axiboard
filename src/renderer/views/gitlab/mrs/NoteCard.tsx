// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's description or one of its notes, as GitLab's page shows it: who and when, the text, and what the
// signed-in user may do with it (copy its link, edit it, delete it). Edited in the Write and Preview editor.
import type { MouseEvent, ReactElement } from 'react';
import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import { Icon } from '../../issues/parts';
import { Avatar, When } from '../../pull-requests/commits-checks';
import { prLinkClick } from '../../pull-requests/markdown';
import { PrEditor } from '../../pull-requests/pr-editor';
import { SafeHtml } from '../../pull-requests/pr-markdown';
import { markdownHtml, previewer, webOf } from './markdown';
import { deleteNote, saveDescription, saveNote } from './mr-actions';
import type { MrCtx } from './mr-actions';
import type { MrHead, NoteView, Person } from './model';

/** What a card shows: a note of the timeline, or the description of the merge request. */
export interface CardData {
  /** 'description', or `note:<id>` of a note. */
  key: string;
  author: Person;
  createdAt: string | null;
  edited: boolean;
  body: string;
  /** The signed-in user wrote it. */
  mine: boolean;
  noteId: number | null;
}

export const cardOfNote = (note: NoteView): CardData => ({ key: `note:${note.id}`, author: note.author, createdAt: note.createdAt, edited: note.edited, body: note.body, mine: note.mine, noteId: note.id });

/** The merge request's own description as a card: its author may edit it, and so may whoever may merge. */
export const cardOfDescription = (head: MrHead, me: string | null): CardData => ({
  key: 'description',
  author: head.author,
  createdAt: head.createdAt,
  edited: false,
  body: head.description,
  mine: me !== null && me === head.author.username,
  noteId: null,
});

function moreMenu(ctx: MrCtx, card: CardData, anchor: Element): void {
  const link = card.noteId === null ? ctx.head.url : `${ctx.head.url}#note_${card.noteId}`;
  const items: MenuEntry[] = [
    {
      label: 'Copy link',
      icon: PICONS.link(13),
      onClick: () => {
        void window.api.writeClipboard(link);
      },
    },
  ];
  if (card.mine || (card.noteId === null && ctx.head.canMerge))
    items.push({
      label: 'Edit',
      onClick: () => {
        ctx.detail.editing = card.key;
        ctx.ctl.bump();
      },
    });
  const { noteId } = card;
  if (noteId !== null && card.mine)
    items.push(
      { sep: true },
      {
        label: 'Delete',
        danger: true,
        onClick: () => {
          void deleteNote(ctx, noteId);
        },
      },
    );
  showContextMenu(items, { anchor });
}

function Editing({ ctx, card }: Readonly<{ ctx: MrCtx; card: CardData }>): ReactElement {
  const description = card.noteId === null;
  return (
    <PrEditor
      editorKey={`edit:${card.key}`}
      text={card.body}
      placeholder={description ? 'Describe the merge request' : 'Leave a comment'}
      cancel
      focus
      buttons={[{ act: 'save', label: description ? 'Update description' : 'Update comment', primary: true }]}
      preview={previewer(webOf(ctx.ctl.target))}
      onCancel={() => {
        ctx.detail.editing = null;
        ctx.ctl.bump();
      }}
      onAction={async (_act, text, ui) => {
        const answer = await (card.noteId === null ? saveDescription(ctx, text) : saveNote(ctx, card.noteId, text));
        if (!answer.ok) ui.setError(answer.error || 'GitLab did not take the change.');
      }}
    />
  );
}

function Body({ ctx, card }: Readonly<{ ctx: MrCtx; card: CardData }>): ReactElement | null {
  if (ctx.detail.editing === card.key) return <Editing ctx={ctx} card={card} />;
  if (!card.body.trim()) return card.noteId === null ? <div className="pr-msg-body pr-muted">No description provided.</div> : null;
  return (
    <div onClick={prLinkClick}>
      <SafeHtml className="pr-msg-body pr-md" html={markdownHtml(card.body, webOf(ctx.ctl.target))} fallbackText={card.body} />
    </div>
  );
}

export function NoteCard({ ctx, card, compact = false }: Readonly<{ ctx: MrCtx; card: CardData; compact?: boolean }>): ReactElement {
  const description = card.noteId === null;
  const tools = (event: MouseEvent<HTMLButtonElement>): void => moreMenu(ctx, card, event.currentTarget);
  return (
    <article className={`pr-msg${compact ? ' pr-msg--compact' : ''}`} data-msg={card.key}>
      <header className="pr-msg-head">
        <Avatar login={card.author.username} url={card.author.avatar} size={22} />
        <span className="pr-msg-author">{card.author.username}</span>
        <span className="pr-msg-verb">{description ? 'opened this' : 'commented'}</span>
        <When iso={card.createdAt} />
        {card.edited ? <span className="pr-edited">edited</span> : null}
        {card.author.username === ctx.head.author.username && !description ? <span className="pr-assoc">Author</span> : null}
        <span className="pr-msg-tools">
          <button type="button" className="pr-msg-tool" title="More" aria-label="More" onClick={tools}>
            <Icon name="dots" size={12} />
          </button>
        </span>
      </header>
      <Body ctx={ctx} card={card} />
    </article>
  );
}
