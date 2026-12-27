// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Create status badge": a workflow's badge as Markdown, for a branch and an event.
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { FormDialog } from '../../../ui/FormDialog';
import { optionalApi } from '../../../state/optional-api';
import type { ActionsTabController } from './controller';
import type { Workflow } from './types';

interface BadgeBase {
  name: string;
  host: string;
  owner: string;
  repo: string;
  file: string;
}

function copyBadge(controller: ActionsTabController, markdown: string): void {
  void optionalApi()?.writeClipboard?.(markdown);
  controller.closeDialog();
  controller.state.dialogOpen = false;
  controller.setNotice({ kind: 'ok', text: "The status badge's Markdown is copied." });
}

/** "Create status badge": the Markdown follows the branch and event fields. */
function BadgeDialog({ controller, base, events }: Readonly<{ controller: ActionsTabController; base: BadgeBase; events: string[] }>): React.ReactElement {
  const state = controller.state;
  const branch = React.useRef<HTMLInputElement>(null);
  const event = React.useRef<HTMLSelectElement>(null);
  const markdownField = React.useRef<HTMLTextAreaElement>(null);
  const markdown = (b: string, e: string) => AM.badgeMarkdown({ ...base, branch: b, event: e });
  // The Markdown box is read-only text the fields rewrite: its value is set, not re-rendered (its first text stays what was drawn).
  const update = () => {
    if (markdownField.current && branch.current && event.current) markdownField.current.value = markdown(branch.current.value.trim(), event.current.value);
  };
  return (
    <FormDialog
      title="Create status badge"
      primaryLabel="Copy status badge Markdown"
      focusSelector="#act-badge-branch"
      className="pr-dialog act-dialog"
      onCancel={() => {
        state.dialogOpen = false;
        controller.closeDialog();
      }}
      onSubmit={() => copyBadge(controller, markdownField.current?.value ?? '')}
    >
      <div className="act-form">
        <label className="act-field">
          <span>Branch</span>
          <input type="text" id="act-badge-branch" placeholder="Default branch" defaultValue="" spellCheck={false} ref={branch} onInput={update} />
        </label>
        <label className="act-field">
          <span>Event</span>
          <select id="act-badge-event" ref={event} onChange={update}>
            <option value="">Default</option>
            {events.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label className="act-field">
          <span>Markdown</span>
          <textarea id="act-badge-md" rows={3} readOnly spellCheck={false} defaultValue={markdown('', '')} ref={markdownField} />
        </label>
      </div>
    </FormDialog>
  );
}

export function actBadgeDialog(controller: ActionsTabController, workflow: Workflow): void {
  const current = controller.current();
  const repo = current?.data.repo;
  if (!current || !repo) return;
  const { data } = current;
  const form = data.dispatch.get(`${workflow.id}@`)?.data;
  const events = form?.events?.length ? form.events : ['push', 'pull_request', 'schedule', 'workflow_dispatch'];
  const base = { name: workflow.name, host: repo.host, owner: repo.owner, repo: repo.repo, file: workflow.file };
  controller.state.dialogOpen = true;
  controller.showDialog(<BadgeDialog controller={controller} base={base} events={events} />);
}
