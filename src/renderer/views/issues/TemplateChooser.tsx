// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first step of a new issue, the same on GitHub and on GitLab: the repository's templates to start from,
// or a blank issue.
import type { ReactElement } from 'react';

/** What the step reads and fills of the issue being written. */
interface TemplateDraft {
  templatesError: string | null;
  started: boolean;
  title: string;
  body: string;
}

/** The templates, "Open a blank issue" and Cancel; picking one fills the draft, marks it started and tells the page to draw it. */
export function TemplateChooser({
  draft,
  templates,
  onChange,
  onCancel,
}: Readonly<{
  draft: TemplateDraft;
  templates: readonly { name: string; title: string; about: string; body: string }[];
  onChange: () => void;
  onCancel: () => void;
}>): ReactElement {
  const start = (title: string, body: string): void => {
    Object.assign(draft, { title, body, started: true });
    onChange();
  };
  return (
    <div className="iss-templates">
      <h3>Choose a template</h3>
      {draft.templatesError ? <div className="pr-muted is-error">{draft.templatesError}</div> : null}
      {templates.map((template) => (
        <div key={template.name} className="iss-template">
          <div>
            <b>{template.name}</b>
            <div className="pr-muted">{template.about}</div>
          </div>
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => start(template.title, template.body)}>
            Get started
          </button>
        </div>
      ))}
      <div className="iss-template">
        <div>
          <b>Open a blank issue</b>
          <div className="pr-muted">Create an issue that is not from a template.</div>
        </div>
        <button type="button" className="ws-btn ws-btn--sm" id="iss-blank" onClick={() => start('', '')}>
          Open
        </button>
      </div>
      <div>
        <button type="button" className="ws-btn ws-btn--sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
