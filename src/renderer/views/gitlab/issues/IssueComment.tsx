// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's description or one of its notes, as GitLab's page shows it: who and when, the text, the reactions, and what
// the account may do (react, edit, delete, copy the link).
import type { MouseEvent, ReactElement } from 'react';
import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import { Avatar, When } from '../../pull-requests/commits-checks';
import { prLinkClick } from '../../pull-requests/markdown';
import { PrEditor } from '../../pull-requests/pr-editor';
import { SafeHtml } from '../../pull-requests/pr-markdown';
import { deleteComment, react, saveText } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { previewer, renderMarkdown } from './markdown';
import type { Message, Reaction } from './model';
import { Icon } from './parts';
import { REACTIONS, emojiOf } from '../../../../../shared/src/gitlab-reactions';

/** The reactions asked for a message: a menu of the eight GitLab's own, the ones already given ticked. */
function reactionMenu(ctx: IssueCtx, message: Message, anchor: Element): void {
  const mine = new Set(message.reactions.filter((item) => item.mine).map((item) => item.name));
  showContextMenu(
    REACTIONS.map(([name, emoji, words]) => ({
      label: `${emoji} ${words}`,
      ...(mine.has(name) && { hint: 'given' }),
      onClick: () => {
        void react(ctx, message, name);
      },
    })),
    { anchor },
  );
}

/** Whether the account may edit this message: the description is the issue's, a note is its writer's (or a maintainer's). */
const mayEdit = (ctx: IssueCtx, message: Message, description: boolean): boolean => (description ? ctx.head.can.update : message.can.update);

function moreMenu(ctx: IssueCtx, message: Message, description: boolean, anchor: Element): void {
  const items: MenuEntry[] = [
    {
      label: 'Copy link',
      icon: PICONS.link(13),
      onClick: () => {
        void window.api.writeClipboard(message.url);
      },
    },
  ];
  if (mayEdit(ctx, message, description))
    items.push({
      label: 'Edit',
      onClick: () => {
        ctx.detail.editing = message.id;
        ctx.ctl.bump();
      },
    });
  if (!description && message.can.delete)
    items.push(
      { sep: true },
      {
        label: 'Delete',
        danger: true,
        onClick: () => {
          void deleteComment(ctx, message);
        },
      },
    );
  showContextMenu(items, { anchor });
}

function Reactions({ ctx, message }: Readonly<{ ctx: IssueCtx; message: Message }>): ReactElement | null {
  if (!message.reactions.length) return null;
  return (
    <div className="pr-reactions">
      {message.reactions.map((item: Reaction) => (
        <button
          key={item.name}
          type="button"
          className={`pr-reaction${item.mine ? ' mine' : ''}`}
          aria-pressed={item.mine}
          disabled={!message.can.react}
          title={item.users.join(', ')}
          onClick={() => {
            void react(ctx, message, item.name);
          }}
        >
          {emojiOf(item.name)}
          <span>{item.count}</span>
        </button>
      ))}
    </div>
  );
}

function Editing({ ctx, message, description }: Readonly<{ ctx: IssueCtx; message: Message; description: boolean }>): ReactElement {
  return (
    <PrEditor
      editorKey={`edit:${message.id}`}
      text={message.body}
      placeholder={description ? 'Describe the issue' : 'Leave a comment'}
      cancel
      focus
      buttons={[{ act: 'save', label: description ? 'Update description' : 'Update comment', primary: true }]}
      preview={previewer(ctx.target)}
      onCancel={() => {
        ctx.detail.editing = null;
        ctx.ctl.bump();
      }}
      onAction={async (_act, text, ui) => {
        const answer = await saveText(ctx, message, text);
        if (!answer.ok) ui.setError(answer.error || 'GitLab did not take the change.');
      }}
    />
  );
}

function Body({ ctx, message, description }: Readonly<{ ctx: IssueCtx; message: Message; description: boolean }>): ReactElement | null {
  if (ctx.detail.editing === message.id) return <Editing ctx={ctx} message={message} description={description} />;
  if (!message.body.trim()) return description ? <div className="pr-msg-body pr-muted">No description provided.</div> : null;
  return (
    <div onClick={prLinkClick}>
      <SafeHtml className="pr-msg-body pr-md" html={renderMarkdown(message.body, ctx.target)} fallbackText={message.body} />
    </div>
  );
}

export function IssueComment({ ctx, message }: Readonly<{ ctx: IssueCtx; message: Message }>): ReactElement {
  const description = message.id === ctx.head.id;
  const tool = (title: string, onClick: (event: MouseEvent<HTMLButtonElement>) => void, text: ReactElement | string): ReactElement => (
    <button type="button" className="pr-msg-tool" title={title} aria-label={title} onClick={onClick}>
      {text}
    </button>
  );
  return (
    <article className="pr-msg" data-msg={message.id}>
      <header className="pr-msg-head">
        <Avatar login={message.author} url={message.avatar} size={22} />
        <span className="pr-msg-author" title={message.authorName}>
          {message.author}
        </span>
        <span className="pr-msg-verb">{description ? 'opened this' : 'commented'}</span>
        <When iso={message.createdAt} />
        {message.editedAt ? (
          <span className="pr-edited" title={`Edited ${message.editedAt}`}>
            edited
          </span>
        ) : null}
        {message.author === ctx.head.message.author && !description ? <span className="pr-assoc">Author</span> : null}
        {message.internal ? <span className="pr-assoc">Internal note</span> : null}
        <span className="pr-msg-tools">
          {message.can.react ? tool('Add a reaction', (event) => reactionMenu(ctx, message, event.currentTarget), '☺︎') : null}
          {tool('More', (event) => moreMenu(ctx, message, description, event.currentTarget), <Icon name="dots" size={12} />)}
        </span>
      </header>
      <Body ctx={ctx} message={message} description={description} />
      {ctx.detail.editing === message.id ? null : <Reactions ctx={ctx} message={message} />}
    </article>
  );
}
