// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the clicks in the tabs and the conversation of an open pull request do:
// the handlers its components are given.
import type { PrdLive } from './conversation';
import { prdEditorProps, prdFocusEditor, prdLoadMoreTimeline, prdMessageMenuItems, prdReactionMenuItems, prdSimpleChange, prdToggleReaction, showMenu } from './detail-actions';
import { prdLoad, prdRefresh, prdRepaint } from './detail-data';
import { prdOpenSidePicker, prdReviewDialog } from './detail-flows';
import { setPrDetailTab, type DetailCtx } from './detail-model';

export function detailLive(ctx: DetailCtx): PrdLive {
  const { d } = ctx;
  return {
    tab: (key) => {
      if (d.tab === key) return;
      d.tab = key;
      setPrDetailTab(d.tab);
      prdRepaint(ctx);
    },
    review: () => {
      prdReviewDialog(ctx);
    },
    retry: () => {
      void prdLoad(ctx, 'conversation');
    },
    more: (message, anchor) => showMenu(prdMessageMenuItems(ctx, message), { anchor }),
    showHidden: (id) => {
      d.shownHidden.add(id);
      prdRefresh(ctx);
    },
    reactAdd: (message, anchor) => showMenu(prdReactionMenuItems(ctx, message), { anchor }),
    react: (message, content) => {
      void prdToggleReaction(ctx, message, content);
    },
    threadToggle: (thread) => {
      if (d.openThreads.has(thread.id)) d.openThreads.delete(thread.id);
      else d.openThreads.add(thread.id);
      prdRefresh(ctx);
    },
    threadReply: (thread) => {
      d.editors.add(`reply:${thread.id}`);
      prdRefresh(ctx);
      prdFocusEditor(ctx, `reply:${thread.id}`);
    },
    change: (params, opts) => prdSimpleChange(ctx, params, opts?.tabs ? { tabs: opts.tabs } : {}),
    timelineMore: () => {
      void prdLoadMoreTimeline(ctx);
    },
    sideEdit: (side, anchor) => prdOpenSidePicker(ctx, side, anchor),
    editor: ({ key, message }) => prdEditorProps(ctx, key, message),
  };
}
