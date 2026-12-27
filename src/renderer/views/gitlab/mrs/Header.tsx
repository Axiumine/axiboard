// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The head of a merge request's page, as GitLab's: its title (editable), its state, who wants to merge what into what, the tools of
// its address and Start, and the tabs (overview, commits, changes, pipelines).
import type { ReactElement } from 'react';
import { When } from '../../pull-requests/commits-checks';
import { itemTextOf, promptOf } from './MrRow';
import type { MrSource } from './MrRow';
import { saveTitle } from './mr-actions';
import type { MrCtx } from './mr-actions';
import { setTab } from './mr-controller';
import type { Tab } from './model';
import { StateBadge, Tools } from './parts';
import { fieldsIn } from '../../../../common/unknown-values';

function TitleForm({ ctx, onStop }: Readonly<{ ctx: MrCtx; onStop: () => void }>): ReactElement {
  return (
    <form
      className="iss-title iss-title-edit"
      onSubmit={(event) => {
        event.preventDefault();
        void saveTitle(ctx, String(fieldsIn(event.currentTarget.elements.namedItem('title')).value));
      }}
    >
      <input
        name="title"
        type="text"
        className="pr-title-input"
        defaultValue={ctx.head.title}
        maxLength={256}
        aria-label="Title"
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Escape') onStop();
        }}
      />
      <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary">
        Save
      </button>
      <button type="button" className="ws-btn ws-btn--sm" onClick={onStop}>
        Cancel
      </button>
    </form>
  );
}

function Title({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  if (detail.editing !== 'title') {
    return (
      <h2 className="iss-title">
        <span>{head.title}</span>
        <span className="pr-number">{` !${head.iid}`}</span>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="mr-title-edit"
          onClick={() => {
            detail.editing = 'title';
            ctl.bump();
          }}
        >
          Edit
        </button>
      </h2>
    );
  }
  const stop = (): void => {
    detail.editing = null;
    ctl.bump();
  };
  return <TitleForm ctx={ctx} onStop={stop} />;
}

const TABS: readonly [Tab, string][] = [
  ['overview', 'Overview'],
  ['commits', 'Commits'],
  ['changes', 'Changes'],
  ['pipelines', 'Pipelines'],
];

function Tabs({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { head, detail, ctl, iid } = ctx;
  const counts: Record<Tab, number | null> = { overview: null, commits: detail.commits.data?.length ?? null, changes: head.changesCount || null, pipelines: detail.pipelines.data?.length ?? null };
  return (
    <div className="pr-tabs" role="tablist" aria-label={`Merge request !${head.iid}`}>
      {TABS.map(([tab, label]) => (
        <button key={tab} type="button" className={`pr-tab${detail.tab === tab ? ' on' : ''}`} role="tab" aria-selected={detail.tab === tab} data-tab={tab} onClick={() => setTab(ctl, iid, tab)}>
          {label}
          {counts[tab] === null ? null : <span className="pr-tab-count">{counts[tab]}</span>}
        </button>
      ))}
    </div>
  );
}

export function Header({ ctx, source }: Readonly<{ ctx: MrCtx; source: MrSource }>): ReactElement {
  const { head } = ctx;
  return (
    <div className="iss-header">
      <Title ctx={ctx} />
      <div className="iss-header-line">
        <StateBadge mr={head} />
        <span className="pr-muted">
          {`${head.author.username} wants to merge ${head.sourceBranch} into ${head.targetBranch} `}
          <When iso={head.createdAt} />
        </span>
        <span className="iss-header-tools">
          <Tools project={source.project} itemText={itemTextOf(source, head.iid)} prompt={promptOf(source, head)} mr={head} />
        </span>
      </div>
      <Tabs ctx={ctx} />
    </div>
  );
}
