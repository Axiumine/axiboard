// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user agrees to before a project's code goes to Codex or through OpenCode: where it goes, and what it costs.
import type { ReactElement } from 'react';
import { factoryApi } from './api';
import { DialogActions, DialogFrame, ErrorLine, openDialog } from './dialog';
import { PROVIDER_CONSENT } from '../../../../shared/src/factory-provider-text';
import { AGREE_LABEL } from '../../../../shared/src/factory-consent-text';
import type { ConsentProvider } from '../../../../shared/src/factory-provider-text';
import { useFactoryRequest } from './use-request';

interface ConsentOptions {
  projectId: string;
  projectName: string;
  provider: ConsentProvider;
}

function ProviderConsentDialog({ projectId, projectName, provider, onClose }: ConsentOptions & { onClose: () => void }): ReactElement {
  const text = PROVIDER_CONSENT[provider];
  const { error, busy, run } = useFactoryRequest();
  const agree = async (): Promise<void> => {
    if (busy) return;
    if (await run(() => factoryApi().factoryAction(projectId, { op: 'provider-consent', provider, on: true }))) onClose();
  };
  return (
    <DialogFrame
      title={`${text.title} — ${projectName}`}
      onClose={onClose}
      onSubmit={() => {
        void agree();
      }}
    >
      <div className="fx-consent">
        <p className="fx-consent-intro">{text.intro}</p>
        <ul className="fx-points">
          {text.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </div>
      <ErrorLine error={error} />
      <DialogActions
        label={AGREE_LABEL}
        disabled={busy}
        onCancel={onClose}
        onSubmit={() => {
          void agree();
        }}
      />
    </DialogFrame>
  );
}

/** Open the consent dialog of a provider; it closes itself when the engine took the consent. */
export function showProviderConsentDialog(options: ConsentOptions): void {
  openDialog((close) => <ProviderConsentDialog {...options} onClose={close} />);
}
