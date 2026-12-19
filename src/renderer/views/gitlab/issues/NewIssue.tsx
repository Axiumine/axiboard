// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New issue, as GitLab's page: the project's templates to start from (or a blank issue), then a title, a description in
// the Write and Preview editor, and, beside them, the assignees, labels, milestone and whether it is confidential.
import type { ReactElement } from 'react';
import { PrEditor } from '../../pull-requests/pr-editor';
import type { PickItem } from '../../pull-requests/side-picker';
import { Empty, Reading } from '../parts';
import type { IssuesController } from './controller';
import { createIssue } from './issue-controller';
import { previewer } from './markdown';
import type { IssueTemplate, IssuesTarget, Label, NewIssueDraft, Person } from './model';
import { Icon, NoticeLine } from './parts';
import { pickItems, pickMilestone } from './pickers';
import { Labels, MilestoneLine, People, Section } from './side';

interface ViewProps {
  ctl: IssuesController;
  target: IssuesTarget;
  draft: NewIssueDraft;
}

function Templates({ ctl, draft, templates }: Readonly<Omit<ViewProps, 'target'> & { templates: IssueTemplate[] }>): ReactElement {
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
      <div><button type="button" className="ws-btn ws-btn--sm" onClick={() => ctl.go({ kind: 'list' })}>Cancel</button></div>
    </div>
  );
}

function DraftSidebar({ ctl, draft }: Readonly<Omit<ViewProps, 'target'>>): ReactElement {
  const edit = (side: 'labels' | 'assignees', held: PickItem[]) => (anchor: HTMLElement): void => {
    pickItems({
      ctl, side, anchor, current: held,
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
      <Section title="Milestone" onEdit={(anchor) => { void pickMilestone(ctl, anchor, draft.milestone, (milestone) => { draft.milestone = milestone; ctl.bump(); }); }}>
        <MilestoneLine milestone={draft.milestone} />
      </Section>
      <label className="iss-confidential-box">
        <input type="checkbox" checked={draft.confidential} onChange={(event) => { draft.confidential = event.target.checked; ctl.bump(); }} />
        {' This issue is confidential'}
      </label>
    </aside>
  );
}

function Form({ ctl, target, draft }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <input type="text" className="pr-title-input iss-new-title" id="iss-new-title" placeholder="Title" aria-label="Title" maxLength={256} defaultValue={draft.title} onChange={(event) => { draft.title = event.target.value; }} />
        <PrEditor
          editorKey="new-issue" text={draft.body} placeholder="Describe the issue" cancel
          buttons={[{ act: 'submit', label: 'Create issue', primary: true }]}
          preview={previewer(target)}
          onTextChange={(text) => { draft.body = text; }}
          onCancel={() => ctl.go({ kind: 'list' })}
          onAction={async (_act, text, ui) => {
            draft.body = text;
            if (!draft.title.trim()) { ui.setError('Give the issue a title.'); return; }
            const answer = await createIssue(ctl);
            if (!answer.ok) ui.setError(answer.error || 'GitLab did not create the issue.');
          }}
        />
      </div>
      <DraftSidebar ctl={ctl} draft={draft} />
    </div>
  );
}

export function NewIssue({ ctl, target }: Readonly<Omit<ViewProps, 'draft'>>): ReactElement {
  const { draft } = ctl.data;
  let body: ReactElement;
  if (!draft?.templates) body = <Reading what="the templates" />;
  else if (!draft.started) body = <Templates ctl={ctl} draft={draft} templates={draft.templates} />;
  else body = <Form ctl={ctl} target={target} draft={draft} />;
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="iss-back" onClick={() => ctl.go({ kind: 'list' })}><Icon name="back" size={12} />Issues</button>
        <b>New issue</b>
      </div>
      <NoticeLine notice={ctl.data.notice} onClose={() => ctl.notice(null)} />
      {!draft && ctl.data.error ? <Empty title="Could not start a new issue">{ctl.data.error}</Empty> : body}
    </div>
  );
}
