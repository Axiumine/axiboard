// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import an agent or a subagent…: choose it, read what will be made, then make it. It waits for the user's approval.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { PACKAGE_WORDS, importedRunsWith } from '../../../../shared/src/agents-learn-package';
import type { AgentImportPreview } from '../../../common/ipc/agents-package-api';
import { present } from '../../../common/present';
import { FormDialog } from '../../ui/FormDialog';
import { openInBody } from '../dialogs/open-in-body';
import { CLI_NAMES } from './agent-look';
import { loadAgents } from './agents-store';
import { openAgentPage } from './agents-page';
import { ImportSources } from './ImportDialog-sources';
import { PackageFiles, PackageLines } from './package-parts';

interface PreviewProps {
  preview: AgentImportPreview;
  asItWas: boolean;
  onAsItWas: (asItWas: boolean) => void;
  onBack: () => void;
}

/** Only a complete export can come back as it was; ticking it is the yes to all that is shown. */
function AsItWas({ asItWas, onAsItWas }: Readonly<Pick<PreviewProps, 'asItWas' | 'onAsItWas'>>): ReactElement {
  return (
    <label className="agp-package-check">
      <input type="checkbox" checked={asItWas} onChange={(event) => onAsItWas(event.target.checked)} />
      <span>
        {PACKAGE_WORDS.asItWas}
        <br />
        <span className="agp-dim">{PACKAGE_WORDS.asItWasNote}</span>
      </span>
    </label>
  );
}

function Preview({ preview, asItWas, onAsItWas, onBack }: Readonly<PreviewProps>): ReactElement {
  const runsWith = importedRunsWith(CLI_NAMES[preview.cli], preview);
  return (
    <>
      <div className="agp-package-lines">
        <span className="ws-card-strong">{preview.name}</span>
        <span>{preview.role}</span>
        <span className="agp-dim">{runsWith}</span>
      </div>
      <PackageLines title={PACKAGE_WORDS.warnings} lines={preview.warnings} isWarning />
      <PackageLines title={PACKAGE_WORDS.notes} lines={preview.notes} />
      <PackageFiles files={preview.files} />
      {preview.isWhole ? <AsItWas asItWas={asItWas} onAsItWas={onAsItWas} /> : null}
      {asItWas ? null : <div className="agp-dim">{PACKAGE_WORDS.arrives}</div>}
      <button type="button" className="ws-btn ws-btn--sm agp-package-back" onClick={onBack}>
        {PACKAGE_WORDS.another}
      </button>
    </>
  );
}

function ImportDialog({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  const [preview, setPreview] = useState<AgentImportPreview | null>(null);
  const [asItWas, setAsItWas] = useState(false);
  const back = (): void => {
    setPreview(null);
    setAsItWas(false);
  };
  const make = async (): Promise<void> => {
    // canSubmit: only what is shown is imported.
    const answer = await window.api.importAgent(present(preview, 'preview').token, asItWas);
    if ('error' in answer) throw new Error(answer.error);
    await loadAgents();
    onClose();
    openAgentPage(answer.id, 'overview');
  };
  return (
    <FormDialog title={PACKAGE_WORDS.importTitle} primaryLabel={PACKAGE_WORDS.importButton} className="agp-package" onSubmit={make} onCancel={onClose} canSubmit={() => !!preview}>
      {preview ? <Preview preview={preview} asItWas={asItWas} onAsItWas={setAsItWas} onBack={back} /> : <ImportSources onRead={setPreview} />}
    </FormDialog>
  );
}

export function openImportDialog(): void {
  openInBody((close) => <ImportDialog onClose={close} />, { holdsFocus: true });
}
