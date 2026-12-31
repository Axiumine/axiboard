// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import an agent or a subagent…: choose it, read what will be made, then make it. It waits for the user's approval.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentImportPreview } from '../../../common/ipc/agents-package-api';
import { present } from '../../../common/present';
import { FormDialog } from '../../ui/FormDialog';
import { openInBody } from '../dialogs/open-in-body';
import { CLI_NAMES } from './agent-look';
import { loadAgents } from './agents-store';
import { openAgentPage } from './agents-page';
import { ImportSources } from './ImportDialog-sources';
import { PackageFiles, PackageLines } from './package-parts';

function Preview({ preview, onBack }: Readonly<{ preview: AgentImportPreview; onBack: () => void }>): ReactElement {
  const runsWith = [CLI_NAMES[preview.cli], preview.model || 'default model', preview.effort].filter(Boolean).join(' · ');
  return (
    <>
      <div className="agp-package-lines">
        <span className="ws-card-strong">{preview.name}</span>
        <span>{preview.role}</span>
        <span className="agp-dim">{runsWith}</span>
      </div>
      <PackageLines title="Look at this before approving" lines={preview.warnings} isWarning />
      <PackageLines title="Notes" lines={preview.notes} />
      <PackageFiles files={preview.files} />
      <div className="agp-dim">It comes not approved and with no permissions of its own. Its skills are off and its memories wait for your yes.</div>
      <button type="button" className="ws-btn ws-btn--sm agp-package-back" onClick={onBack}>
        Choose another
      </button>
    </>
  );
}

function ImportDialog({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  const [preview, setPreview] = useState<AgentImportPreview | null>(null);
  const make = async (): Promise<void> => {
    // canSubmit: only what is shown is imported.
    const answer = await window.api.importAgent(present(preview, 'preview').token);
    if ('error' in answer) throw new Error(answer.error);
    await loadAgents();
    onClose();
    openAgentPage(answer.id, 'overview');
  };
  return (
    <FormDialog title="Import an agent or a subagent" primaryLabel="Import" className="agp-package" onSubmit={make} onCancel={onClose} canSubmit={() => !!preview}>
      {preview ? <Preview preview={preview} onBack={() => setPreview(null)} /> : <ImportSources onRead={setPreview} />}
    </FormDialog>
  );
}

export function openImportDialog(): void {
  openInBody((close) => <ImportDialog onClose={close} />, { holdsFocus: true });
}
