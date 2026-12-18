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
import type { IssueTemplate, Label, NewIssueDraft, Person, IssuesRepoData } from './model';
import { Empty, Icon, NoticeLine, Reading } from './parts';
import type { IssuesRepository } from './page-deps';
import { pickItems, pickMilestone } from './pickers';
import { Labels, MilestoneLine, People, Section } from './Sidebar';

interface ViewProps {
  ctl: IssuesController;
  repo: IssuesRepository;
  data: IssuesRepoData;
  draft: NewIssueDraft;
}

function Templates({ ctl, repo, draft, templates }: Readonly<Omit<ViewProps, 'data'> & { templates: IssueTemplate[] }>): ReactElement {
  const start = (title: string, body: string): void => { Object.assign(draft, { title, body, started: true }); ctl.bump(); };
  return (
    <div className="iss-templates">
      <h3>Choose a template</h3>
      {draft.templatesError ? <div className="pr-muted is-error">{draft.templatesError}</div> : null}
      {templates.map(template => (
        <div key={template.name} className="iss-template">
          <div><b>{template.name}</b><div className="pr-muted">{template.about}</div></div>
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => start(template.title, template.body)}>Get started</button>
        </div>
      ))}
      <div className="iss-template">
        <div><b>Open a blank issue</b><div className="pr-muted">Create an issue that is not from a template.</div></div>
        <button type="button" className="ws-btn ws-btn--sm" id="iss-blank" onClick={() => start('', '')}>Open</button>
      </div>
      <div><button type="button" className="ws-btn ws-btn--sm" onClick={() => ctl.go(repo.path, { kind: 'list' })}>Cancel</button></div>
    </div>
  );
}

function DraftSidebar({ ctl, repo, draft }: Readonly<Omit<ViewProps, 'data'>>): ReactElement {
  const where = { ctl, path: repo.path };
  const edit = (side: 'labels' | 'assignees', held: PickItem[]) => (anchor: HTMLElement): void => {
    pickItems({
      where, side, anchor, current: held,
      done: (chosen) => {
        if (side === 'labels') draft.labels = chosen as unknown as Label[];
        else draft.assignees = chosen as unknown as Person[];
        ctl.bump();
      },
    });
  };
  return (
    <aside className="pr-sidebar" aria-label="Assignees, labels and milestone">
      <Section title="Assignees" onEdit={edit('assignees', draft.assignees)}><People people={draft.assignees} /></Section>
      <Section title="Labels" onEdit={edit('labels', draft.labels)}><Labels labels={draft.labels} /></Section>
      <Section title="Milestone" onEdit={(anchor) => { void pickMilestone(where, anchor, draft.milestone, (milestone) => { draft.milestone = milestone; ctl.bump(); }); }}>
        <MilestoneLine milestone={draft.milestone} />
      </Section>
    </aside>
  );
}

function Form({ ctl, repo, data, draft }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <input type="text" className="pr-title-input iss-new-title" id="iss-new-title" placeholder="Title" aria-label="Title" maxLength={256} defaultValue={draft.title} onChange={(event) => { draft.title = event.target.value; }} />
        <PrEditor
          editorKey="new-issue" text={draft.body} placeholder="Describe the issue" cancel
          buttons={[{ act: 'submit', label: 'Submit new issue', primary: true }]}
          preview={previewer(ctl.project.id, repo.path, data.remote)}
          onTextChange={(text) => { draft.body = text; }}
          onCancel={() => ctl.go(repo.path, { kind: 'list' })}
          onAction={async (_act, text, ui) => {
            draft.body = text;
            if (!draft.title.trim()) { ui.setError('Give the issue a title.'); return; }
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
  else if (!draft.started) body = <Templates ctl={ctl} repo={repo} draft={draft} templates={draft.templates} />;
  else body = <Form ctl={ctl} repo={repo} data={data} draft={draft} />;
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="iss-back" onClick={() => ctl.go(repo.path, { kind: 'list' })}><Icon name="back" size={12} />Issues</button>
        <b>New issue</b>
      </div>
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(repo.path, null)} />
      {!draft && data.error ? <Empty title="Could not start a new issue">{data.error}</Empty> : body}
    </div>
  );
}
