// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import…: a file or a pasted text, then what it would bring, and only then the import of what was shown. The file says
// by itself whether it is of agents or of squads.
import * as React from 'react';
import { SQUADS_WORDS, importChanges, importItemLine, importSummary, importedAgentsText } from '../../../../shared/src/agents-squads-text';
import type { AgentsImportItem, AgentsImportPreview } from '../../../../shared/src/remote/dto-agents-squads';
import { present } from '../../../common/present';
import { textIn } from '../../../common/unknown-values';
import { FormDialog } from '../../ui/FormDialog';
import { PackageFiles, PackageLines } from '../agent-profiles/package-parts';
import { loadSquads } from '../agent-profiles/squads-store';
import { openInBody } from '../dialogs/open-in-body';

type Answer = AgentsImportPreview | { canceled: true } | { error: string };

function Sources({ onRead }: Readonly<{ onRead: (preview: AgentsImportPreview) => void }>): React.ReactElement {
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState('');
  const take = async (run: () => Promise<Answer>): Promise<void> => {
    setError('');
    try {
      const answer = await run();
      if ('error' in answer) setError(answer.error);
      else if (!('canceled' in answer)) onRead(answer);
    } catch (failed) {
      setError(textIn(failed));
    }
  };
  return (
    <>
      <div className="agp-buttons">
        <button type="button" className="ws-btn" onClick={() => void take(() => window.api.pickAgentsFile())}>
          {SQUADS_WORDS.chooseFile}
        </button>
      </div>
      <label className="gg-field">
        <span className="gg-field-label">{SQUADS_WORDS.paste}</span>
        <textarea className="gg-field-input agp-paste" spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <div className="agp-buttons">
        <button type="button" className="ws-btn" disabled={!text.trim()} onClick={() => void take(() => window.api.readAgentsFile(text))}>
          {SQUADS_WORDS.read}
        </button>
      </div>
      {error ? <div role="alert">{error}</div> : null}
    </>
  );
}

function Item({ item }: Readonly<{ item: AgentsImportItem }>): React.ReactElement {
  return (
    <li className="agp-import-item">
      <span className="ws-card-strong">{item.name}</span> <span className="agp-dim">{importItemLine(item)}</span>
      <PackageLines title="Look at" lines={item.warnings} isWarning />
      <PackageLines title="What happens" lines={item.notes} />
      <PackageFiles files={item.files} />
    </li>
  );
}

function Preview({ preview, onBack }: Readonly<{ preview: AgentsImportPreview; onBack: () => void }>): React.ReactElement {
  const changes = importChanges(preview);
  return (
    <>
      <div className="ws-card-strong" role="status">
        {importSummary(preview)}
      </div>
      <PackageLines title="Not imported" lines={preview.wrong.map(({ name, reason }) => `${name}: ${reason}`)} isWarning />
      <ul className="agp-import-items">
        {changes.map((item) => (
          <Item key={`${item.what}:${item.id}`} item={item} />
        ))}
      </ul>
      {changes.some(({ what }) => what === 'agent') ? <div className="agp-dim">{SQUADS_WORDS.arrives}</div> : null}
      <button type="button" className="ws-btn ws-btn--sm agp-package-back" onClick={onBack}>
        {SQUADS_WORDS.another}
      </button>
    </>
  );
}

function ImportDialog({ onDone, onClose }: Readonly<{ onDone: (said: string) => void; onClose: () => void }>): React.ReactElement {
  const [preview, setPreview] = React.useState<AgentsImportPreview | null>(null);
  const write = async (): Promise<void> => {
    // canSubmit: only what is shown is imported.
    const answer = await window.api.importAgentsFile(present(preview, 'preview').token);
    if ('error' in answer) throw new Error(answer.error);
    await loadSquads();
    onDone(importedAgentsText(answer));
    onClose();
  };
  return (
    <FormDialog title={SQUADS_WORDS.importTitle} primaryLabel="Import" className="agp-package agp-form" onSubmit={write} onCancel={onClose} canSubmit={() => !!preview && importChanges(preview).length > 0} modifierEnterOnly>
      {preview ? <Preview preview={preview} onBack={() => setPreview(null)} /> : <Sources onRead={setPreview} />}
    </FormDialog>
  );
}

/** `onDone` is told how many were imported, in words. */
export function openAgentsImport(onDone: (said: string) => void): void {
  openInBody((close) => <ImportDialog onDone={onDone} onClose={close} />, { holdsFocus: true });
}
