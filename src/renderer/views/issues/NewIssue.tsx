// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New issue, as GitHub's page: the repository's templates to start from (or a blank issue), then a title, a
// description in the Write and Preview editor, and, beside them, the assignees, labels and milestone.
import type { ReactElement } from 'react';
import { PrEditor } from '../pull-requests/pr-editor';
import type { PickItem } from '../pull-requests/side-picker';
import { previewer } from './api';
import type { IssuesController } from './controller';
import { createIssue } from './issue-controller';
import type { NewIssueDraft, IssuesRepoData } from './model';
import { Empty, Icon, NoticeLine, Reading } from './parts';
import type { IssuesRepository } from './page-deps';
import { pickItems, pickMilestone } from './pickers';
import { Labels, MilestoneLine, People, Section } from './Sidebar';
import { TemplateChooser } from './TemplateChooser';

interface ViewProps {
  ctl: IssuesController;
  repo: IssuesRepository;
  data: IssuesRepoData;
  draft: NewIssueDraft;
}

function DraftSidebar({ ctl, repo, draft }: Readonly<Omit<ViewProps, 'data'>>): ReactElement {
  const where = { ctl, path: repo.path };
  const edit =
    <T extends PickItem>(side: 'labels' | 'assignees', held: T[], keep: (chosen: T[]) => void) =>
    (anchor: HTMLElement): void => {
      pickItems({
        where,
        side,
        anchor,
        current: held,
        done: (chosen) => {
          keep(chosen);
          ctl.bump();
        },
      });
    };
  return (
    <aside className="pr-sidebar" aria-label="Assignees, labels and milestone">
      <Section
        title="Assignees"
        onEdit={edit('assignees', draft.assignees, (chosen) => {
          draft.assignees = chosen;
        })}
      >
        <People people={draft.assignees} />
      </Section>
      <Section
        title="Labels"
        onEdit={edit('labels', draft.labels, (chosen) => {
          draft.labels = chosen;
        })}
      >
        <Labels labels={draft.labels} />
      </Section>
      <Section
        title="Milestone"
        onEdit={(anchor) => {
          void pickMilestone(where, anchor, draft.milestone, (milestone) => {
            draft.milestone = milestone;
            ctl.bump();
          });
        }}
      >
        <MilestoneLine milestone={draft.milestone} />
      </Section>
    </aside>
  );
}

function Form({ ctl, repo, data, draft }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <input
          type="text"
          className="pr-title-input iss-new-title"
          id="iss-new-title"
          placeholder="Title"
          aria-label="Title"
          maxLength={256}
          defaultValue={draft.title}
          onChange={(event) => {
            draft.title = event.target.value;
          }}
        />
        <PrEditor
          editorKey="new-issue"
          text={draft.body}
          placeholder="Describe the issue"
          cancel
          buttons={[{ act: 'submit', label: 'Submit new issue', primary: true }]}
          preview={previewer(ctl.project.id, repo.path, data.remote)}
          onTextChange={(text) => {
            draft.body = text;
          }}
          onCancel={() => ctl.go(repo.path, { kind: 'list' })}
          onAction={async (_act, text, ui) => {
            draft.body = text;
            if (!draft.title.trim()) {
              ui.setError('Give the issue a title.');
              return;
            }
            const answer = await createIssue(ctl, repo.path);
            if (!answer.ok) ui.setError(answer.error || 'GitHub did not create the issue.');
          }}
        />
      </div>
      <DraftSidebar ctl={ctl} repo={repo} draft={draft} />
    </div>
  );
}

export function NewIssue({ ctl, repo, data }: Readonly<Omit<ViewProps, 'draft'>>): ReactElement {
  const draft = data.draft;
  let body: ReactElement;
  if (!draft || !draft.templates) body = <Reading what="the templates" />;
  else if (!draft.started) body = <TemplateChooser draft={draft} templates={draft.templates} onChange={() => ctl.bump()} onCancel={() => ctl.go(repo.path, { kind: 'list' })} />;
  else body = <Form ctl={ctl} repo={repo} data={data} draft={draft} />;
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="iss-back" onClick={() => ctl.go(repo.path, { kind: 'list' })}>
          <Icon name="back" size={12} />
          Issues
        </button>
        <b>New issue</b>
      </div>
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(repo.path, null)} />
      {!draft && data.error ? <Empty title="Could not start a new issue">{data.error}</Empty> : body}
    </div>
  );
}
