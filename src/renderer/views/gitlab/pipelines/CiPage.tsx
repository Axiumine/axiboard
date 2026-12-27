// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's CI configuration: the file at a branch or tag, GitLab's own check of it (what is wrong, what may be,
// which files it includes), and the merged YAML GitLab builds from it.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ErrorBlock, Loading, OpenOnGitlab, PICONS, PageHead } from './parts';
import type { PipelinesStore } from './store';
import type { CiFile, Lint } from './types';

function LintBanner({ lint, lintError }: Readonly<{ lint: Lint | null; lintError: string | null }>): ReactElement | null {
  if (!lint)
    return lintError ? (
      <div className="act-banner act-banner--quiet" data-section="lint">
        <span>GitLab could not check the file: {lintError}</span>
      </div>
    ) : null;
  return (
    <div className={`act-banner${lint.valid ? '' : ' act-banner--warn'}`} data-section="lint">
      <span>{lint.valid ? 'GitLab says this CI/CD configuration is valid.' : 'GitLab says this CI/CD configuration is not valid.'}</span>
      {lint.errors.length ? (
        <ul className="act-review-list" data-lint="errors">
          {lint.errors.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : null}
      {lint.warnings.length ? (
        <ul className="act-review-list" data-lint="warnings">
          {lint.warnings.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : null}
      {lint.includes.length ? (
        <div className="act-subtle" data-lint="includes">
          Includes: {lint.includes.map((i) => `${i.location} (${i.type})`).join(', ')}
        </div>
      ) : null}
    </div>
  );
}

function RefBox({ store, file }: Readonly<{ store: PipelinesStore; file: CiFile }>): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const open = (): void => {
    if (typed !== null && typed.trim() && typed.trim() !== file.ref) void store.loadCi(typed.trim());
  };
  return (
    <label className="pr-search act-search act-search--small">
      {PICONS.search(12)}
      <input
        type="search"
        placeholder="Branch or tag"
        aria-label="Branch or tag"
        autoComplete="off"
        spellCheck={false}
        value={typed ?? file.ref}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') open();
        }}
        onBlur={open}
      />
    </label>
  );
}

function Tabs({ view, setView }: Readonly<{ view: 'file' | 'merged'; setView: (view: 'file' | 'merged') => void }>): ReactElement {
  return (
    <div className="act-env-chips" role="group" aria-label="Which YAML">
      <button type="button" className={`act-chip${view === 'file' ? ' is-on' : ''}`} data-act="show-file" aria-pressed={view === 'file'} onClick={() => setView('file')}>
        The file
      </button>
      <button type="button" className={`act-chip${view === 'merged' ? ' is-on' : ''}`} data-act="show-merged" aria-pressed={view === 'merged'} onClick={() => setView('merged')}>
        Merged YAML
      </button>
    </div>
  );
}

function Loaded({ store, base, file }: Readonly<{ store: PipelinesStore; base: string; file: CiFile }>): ReactElement {
  const [view, setView] = useState<'file' | 'merged'>('file');
  const merged = file.lint?.mergedYaml ?? null;
  const text = view === 'merged' && merged !== null ? merged : file.text;
  return (
    <>
      <PageHead title={file.path} sub={`at ${file.ref}`} onBack={() => store.back()}>
        <RefBox key={file.ref} store={store} file={file} />
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="refresh" title="Read again" aria-label="Read again" onClick={() => void store.loadCi(file.ref)}>
          {PICONS.refresh(13)}
        </button>
        <OpenOnGitlab url={`${base}/-/blob/${encodeURIComponent(file.ref)}/${file.path}`} />
      </PageHead>
      <LintBanner lint={file.lint} lintError={file.lintError} />
      {merged === null ? null : <Tabs view={view} setView={setView} />}
      {text === null ? (
        <div className="act-empty-list" data-section="note">
          {file.note ?? 'There is no file to show.'}
        </div>
      ) : (
        <div className="act-yaml" id="gitlab-ci-yaml">
          <pre>{text}</pre>
        </div>
      )}
    </>
  );
}

export function CiPage({ store, base }: Readonly<{ store: PipelinesStore; base: string }>): ReactElement {
  const { ci } = store;
  if (ci.data) return <Loaded store={store} base={base} file={ci.data} />;
  const head = <PageHead title="CI/CD file" onBack={() => store.back()} />;
  if (ci.error)
    return (
      <>
        {head}
        <ErrorBlock error={ci.error} code={ci.code} what="The CI/CD file" onRetry={() => void store.loadCi()} />
      </>
    );
  return (
    <>
      {head}
      <Loading text="Reading the CI/CD file…" />
    </>
  );
}
