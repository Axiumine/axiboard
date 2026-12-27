// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small form of the Installers tab, in place of the details: a new entry,
// or one that changes. Its three fields are the ones of default-installers.json.
import * as React from 'react';
import { MAX_CATEGORY, MAX_DESCRIPTION, MAX_URL, nameOf } from '../../../common/installers/model';
import type { InstallersController, InstallerDraft } from './installers-controller';

/** What the list of categories holds for one that is not there yet. */
const CUSTOM = '\0custom';

function CategoryField({ categories, category, onChange }: Readonly<{ categories: readonly string[]; category: string; onChange: (category: string) => void }>): React.ReactElement {
  const [isCustom, setCustom] = React.useState(false);
  const pick = (value: string): void => {
    setCustom(value === CUSTOM);
    onChange(value === CUSTOM ? '' : value);
  };
  return (
    <>
      <label className="cmdp-field">
        <span>Category</span>
        <select
          value={isCustom ? CUSTOM : category}
          onChange={(event) => {
            pick(event.target.value);
          }}
        >
          <option value="">Choose…</option>
          {categories.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
          <option value={CUSTOM}>Custom…</option>
        </select>
      </label>
      {isCustom ? (
        <label className="cmdp-field">
          <span>New category</span>
          <input
            type="text"
            autoFocus
            maxLength={MAX_CATEGORY}
            value={category}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        </label>
      ) : null}
    </>
  );
}

function LinkField({ url, onChange }: Readonly<{ url: string; onChange: (url: string) => void }>): React.ReactElement {
  return (
    <label className="cmdp-field">
      <span>Link</span>
      <input
        type="text"
        inputMode="url"
        autoFocus
        spellCheck={false}
        placeholder="https://github.com/owner/repository"
        maxLength={MAX_URL}
        value={url}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

function DescriptionField({ description, onChange }: Readonly<{ description: string; onChange: (description: string) => void }>): React.ReactElement {
  return (
    <label className="cmdp-field cmdp-field--grow">
      <span>Description</span>
      <textarea
        rows={6}
        placeholder="What it is and what it needs. The agent reads it too."
        maxLength={MAX_DESCRIPTION}
        value={description}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

function FormActions({ isNew, installers }: Readonly<{ isNew: boolean; installers: InstallersController }>): React.ReactElement {
  return (
    <div className="cmdp-actions">
      <button type="submit" className="cmdp-btn cmdp-btn--primary">
        {isNew ? 'Add' : 'Save'}
      </button>
      <button
        type="button"
        className="cmdp-btn"
        onClick={() => {
          installers.cancelDraft();
        }}
      >
        Cancel
      </button>
    </div>
  );
}

export function InstallerForm({ draft, installers }: Readonly<{ draft: InstallerDraft; installers: InstallersController }>): React.ReactElement {
  const [url, setUrl] = React.useState(draft.url);
  const [description, setDescription] = React.useState(draft.description);
  const [category, setCategory] = React.useState(draft.category);
  const submit = (event: React.SyntheticEvent): void => {
    event.preventDefault();
    void installers.save({ url, description, category });
  };
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    installers.cancelDraft();
  };
  return (
    <form className="cmdp-form" noValidate onSubmit={submit} onKeyDown={onKeyDown}>
      <div className="cmdp-title">
        <span className="cmdp-cmd">{draft.id === null ? 'Add an installer' : `Edit ${nameOf(draft.url).name}`}</span>
      </div>
      <LinkField url={url} onChange={setUrl} />
      <DescriptionField description={description} onChange={setDescription} />
      <CategoryField categories={installers.categories()} category={category} onChange={setCategory} />
      {installers.error ? (
        <div className="cmdp-notice" role="alert">
          {installers.error}
        </div>
      ) : null}
      <FormActions isNew={draft.id === null} installers={installers} />
    </form>
  );
}
