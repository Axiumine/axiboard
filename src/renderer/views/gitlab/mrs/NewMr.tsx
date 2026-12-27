// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New merge request, as GitLab's page: the branch it comes from and the one it goes into, a title, a description in the
// Write and Preview editor (starting from a template of the repository when there are any), and, beside them, the
// assignees, reviewers, labels and milestone.
import type { ReactElement } from 'react';
import { showContextMenu } from '../../../ui/context-menu';
import { Icon, NoticeLine } from '../../issues/parts';
import { Labels, MilestoneLine, Section } from '../../issues/Sidebar';
import { PrEditor } from '../../pull-requests/pr-editor';
import { Reading } from '../parts';
import type { MrsController } from './controller';
import { previewer, webOf } from './markdown';
import { createMr, applyTemplate } from './mr-controller';
import { titleFromBranch } from './model';
import type { MrsData, NewMrDraft } from './model';
import { pickBranch, pickLabels, pickMilestone, pickPeople } from './pickers';
import { People } from './Sidebar';

interface ViewProps {
  ctl: MrsController;
  draft: NewMrDraft;
}

function Branches({ ctl, draft }: Readonly<ViewProps>): ReactElement {
  const choose =
    (head: string, current: string, set: (name: string) => void) =>
    (event: { currentTarget: Element }): void => {
      void pickBranch({
        ctl,
        anchor: event.currentTarget,
        current,
        done: (name) => {
          set(name);
          ctl.bump();
        },
        head,
      });
    };
  const from = (name: string): void => {
    draft.source = name;
    if (!draft.title.trim()) draft.title = titleFromBranch(name);
  };
  return (
    <div className="iss-header-line">
      <button type="button" className="ws-btn ws-btn--sm" id="mr-source" onClick={choose('Source branch', draft.source, from)}>
        {draft.source ? `From ${draft.source}` : 'Choose the source branch'}
      </button>
      <span className="pr-muted">into</span>
      <button
        type="button"
        className="ws-btn ws-btn--sm"
        id="mr-target"
        onClick={choose('Target branch', draft.target, (name) => {
          draft.target = name;
        })}
      >
        {draft.target || 'Choose the target branch'}
      </button>
    </div>
  );
}

function Templates({ ctl, templates }: Readonly<{ ctl: MrsController; templates: NonNullable<NewMrDraft['templates']> }>): ReactElement | null {
  if (!templates.length) return null;
  const show = (event: { currentTarget: Element }): void => {
    showContextMenu(
      [
        { head: 'Start from a template' },
        ...templates.map((template) => ({
          label: template.name,
          onClick: () => {
            void applyTemplate(ctl, template.path);
          },
        })),
      ],
      { anchor: event.currentTarget },
    );
  };
  return (
    <div>
      <button type="button" className="ws-btn ws-btn--sm" id="mr-templates" aria-haspopup="menu" onClick={show}>
        Use a template
      </button>
    </div>
  );
}

function Options({ ctl, draft }: Readonly<ViewProps>): ReactElement {
  const box = (field: 'draft' | 'squash' | 'removeSourceBranch', label: string): ReactElement => (
    <label>
      <input
        type="checkbox"
        checked={draft[field]}
        onChange={(event) => {
          draft[field] = event.target.checked;
          ctl.bump();
        }}
      />
      {` ${label}`}
    </label>
  );
  return (
    <div className="pr-status-update">
      {box('draft', 'Mark as a draft')}
      {box('squash', 'Squash commits when merging')}
      {box('removeSourceBranch', 'Delete the source branch when merged')}
    </div>
  );
}

function DraftPeople({ ctl, draft, field, title }: Readonly<ViewProps & { field: 'assignees' | 'reviewers'; title: string }>): ReactElement {
  return (
    <Section
      title={title}
      onEdit={(anchor) =>
        pickPeople({
          ctl,
          anchor,
          current: draft[field],
          done: (chosen) => {
            draft[field] = chosen;
            ctl.bump();
          },
        })
      }
    >
      <People people={draft[field]} />
    </Section>
  );
}

function DraftSidebar({ ctl, draft }: Readonly<ViewProps>): ReactElement {
  const bump = (): void => ctl.bump();
  return (
    <aside className="pr-sidebar" aria-label="Assignees, reviewers, labels and milestone">
      <DraftPeople ctl={ctl} draft={draft} field="assignees" title="Assignees" />
      <DraftPeople ctl={ctl} draft={draft} field="reviewers" title="Reviewers" />
      <Section
        title="Labels"
        onEdit={(anchor) =>
          pickLabels({
            ctl,
            anchor,
            current: draft.labels,
            done: (chosen) => {
              draft.labels = chosen;
              bump();
            },
          })
        }
      >
        <Labels labels={draft.labels} />
      </Section>
      <Section
        title="Milestone"
        onEdit={(anchor) => {
          void pickMilestone(ctl, anchor, draft.milestone, (milestone) => {
            draft.milestone = milestone;
            bump();
          });
        }}
      >
        <MilestoneLine milestone={draft.milestone} />
      </Section>
    </aside>
  );
}

/** What is wrong with the draft, in words, or null. */
export function refusal(draft: NewMrDraft): string | null {
  if (!draft.source) return 'Choose the branch the merge request comes from.';
  if (!draft.target) return 'Choose the branch it goes into.';
  if (draft.source === draft.target) return 'The source and the target branch must differ.';
  return draft.title.trim() ? null : 'Give the merge request a title.';
}

function Form({ ctl, draft, templates }: Readonly<ViewProps & { templates: NonNullable<NewMrDraft['templates']> }>): ReactElement {
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <Branches ctl={ctl} draft={draft} />
        <input
          type="text"
          className="pr-title-input iss-new-title"
          id="mr-new-title"
          placeholder="Title"
          aria-label="Title"
          maxLength={256}
          value={draft.title}
          onChange={(event) => {
            draft.title = event.target.value;
            ctl.bump();
          }}
        />
        <Templates ctl={ctl} templates={templates} />
        <PrEditor
          key={draft.templateVersion}
          editorKey="new-mr"
          text={draft.description}
          placeholder="Describe the merge request"
          cancel
          buttons={[{ act: 'create', label: 'Create merge request', primary: true }]}
          preview={previewer(webOf(ctl.target))}
          onTextChange={(text) => {
            draft.description = text;
          }}
          onCancel={() => ctl.go({ kind: 'list' })}
          onAction={async (_act, text, ui) => {
            draft.description = text;
            const refused = refusal(draft);
            if (refused) {
              ui.setError(refused);
              return;
            }
            const answer = await createMr(ctl);
            if (!answer.ok) ui.setError(answer.error || 'GitLab did not create the merge request.');
          }}
        />
        <Options ctl={ctl} draft={draft} />
      </div>
      <DraftSidebar ctl={ctl} draft={draft} />
    </div>
  );
}

export function NewMr({ ctl, data }: Readonly<{ ctl: MrsController; data: MrsData }>): ReactElement {
  const { draft } = data;
  const body = draft?.templates ? <Form ctl={ctl} draft={draft} templates={draft.templates} /> : <Reading what="the templates" />;
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="mr-back" onClick={() => ctl.go({ kind: 'list' })}>
          <Icon name="back" size={12} />
          Merge requests
        </button>
        <b>New merge request</b>
      </div>
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(null)} />
      {body}
    </div>
  );
}
