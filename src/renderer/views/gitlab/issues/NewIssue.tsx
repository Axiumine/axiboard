// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New issue, as GitLab's page: the project's templates to start from (or a blank issue), then a title, a description in
// the Write and Preview editor, and, beside them, the assignees, labels, milestone and whether it is confidential.
import type { ReactElement } from 'react';
import { TemplateChooser } from '../../issues/TemplateChooser';
import { PrEditor } from '../../pull-requests/pr-editor';
import { Empty, Reading } from '../parts';
import type { IssuesController } from './controller';
import { createIssue } from './issue-controller';
import { previewer } from './markdown';
import type { IssuesTarget, Label, NewIssueDraft, Person } from './model';
import { Icon, NoticeLine } from './parts';
import { pickItems, pickMilestone } from './pickers';
import { Labels, MilestoneLine, People, Section } from './side';

interface ViewProps {
  ctl: IssuesController;
  target: IssuesTarget;
  draft: NewIssueDraft;
}

function ConfidentialBox({ ctl, draft }: Readonly<Omit<ViewProps, 'target'>>): ReactElement {
  return (
    <label className="iss-confidential-box">
      <input
        type="checkbox"
        checked={draft.confidential}
        onChange={(event) => {
          draft.confidential = event.target.checked;
          ctl.bump();
        }}
      />
      {' This issue is confidential'}
    </label>
  );
}

function DraftSidebar({ ctl, draft }: Readonly<Omit<ViewProps, 'target'>>): ReactElement {
  const editLabels = (anchor: HTMLElement): void => {
    pickItems<Label>({
      ctl,
      side: 'labels',
      anchor,
      current: draft.labels,
      done: (chosen) => {
        draft.labels = chosen;
        ctl.bump();
      },
    });
  };
  const editPeople = (anchor: HTMLElement): void => {
    pickItems<Person>({
      ctl,
      side: 'assignees',
      anchor,
      current: draft.assignees,
      done: (chosen) => {
        draft.assignees = chosen;
        ctl.bump();
      },
    });
  };
  return (
    <aside className="pr-sidebar" aria-label="Assignees, labels and milestone">
      <Section title="Assignees" onEdit={editPeople}>
        <People people={draft.assignees} />
      </Section>
      <Section title="Labels" onEdit={editLabels}>
        <Labels labels={draft.labels} />
      </Section>
      <Section
        title="Milestone"
        onEdit={(anchor) => {
          void pickMilestone(ctl, anchor, draft.milestone, (milestone) => {
            draft.milestone = milestone;
            ctl.bump();
          });
        }}
      >
        <MilestoneLine milestone={draft.milestone} />
      </Section>
      <ConfidentialBox ctl={ctl} draft={draft} />
    </aside>
  );
}

function Form({ ctl, target, draft }: Readonly<ViewProps>): ReactElement {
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
          buttons={[{ act: 'submit', label: 'Create issue', primary: true }]}
          preview={previewer(target)}
          onTextChange={(text) => {
            draft.body = text;
          }}
          onCancel={() => ctl.go({ kind: 'list' })}
          onAction={async (_act, text, ui) => {
            draft.body = text;
            if (!draft.title.trim()) {
              ui.setError('Give the issue a title.');
              return;
            }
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
  else if (!draft.started) body = <TemplateChooser draft={draft} templates={draft.templates} onChange={() => ctl.bump()} onCancel={() => ctl.go({ kind: 'list' })} />;
  else body = <Form ctl={ctl} target={target} draft={draft} />;
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="iss-back" onClick={() => ctl.go({ kind: 'list' })}>
          <Icon name="back" size={12} />
          Issues
        </button>
        <b>New issue</b>
      </div>
      <NoticeLine notice={ctl.data.notice} onClose={() => ctl.notice(null)} />
      {!draft && ctl.data.error ? <Empty title="Could not start a new issue">{ctl.data.error}</Empty> : body}
    </div>
  );
}
