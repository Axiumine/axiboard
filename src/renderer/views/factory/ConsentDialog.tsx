// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user agrees to before the factory runs, goes on alone or merges: a dialog that lists it, and for the
// two that weaken a safeguard asks for the project's name. Its answer is the engine's consent op.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { DialogActions, DialogFrame, ErrorLine, openDialog } from './dialog';
import { factoryApi } from './api';
import { AGREE_LABEL, CONSENT_TEXT, TYPED_LABEL } from '../../../../shared/src/factory-consent-text';
import type { ConsentWhat } from '../../../../shared/src/factory-consent-text';
import { Points, TextBlocks } from './TextBlocks';
import { useFactoryRequest } from './use-request';

interface ConsentOptions {
  projectId: string;
  projectName: string;
  what: ConsentWhat;
}

function Typed({ projectName, value, onChange }: Readonly<{ projectName: string; value: string; onChange: (text: string) => void }>): ReactElement {
  return (
    <label className="fx-typed">
      <span>
        {TYPED_LABEL}: <strong>{projectName}</strong>
      </span>
      <input className="settings-input" type="text" aria-label="Project name" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function ConsentDialog({ projectId, projectName, what, onClose }: ConsentOptions & { onClose: () => void }): ReactElement {
  const text = CONSENT_TEXT[what];
  const [typed, setTyped] = useState('');
  const { error, busy, run } = useFactoryRequest();
  const ready = !busy && (!text.typed || typed === projectName);

  const agree = async (): Promise<void> => {
    if (!ready) return;
    const action = text.typed ? ({ op: 'consent', what, typed } as const) : ({ op: 'consent', what } as const);
    if (await run(() => factoryApi().factoryAction(projectId, action))) onClose();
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
        <Points points={text.points} />
        <TextBlocks blocks={text.extras ?? []} />
        {text.typed ? <Typed projectName={projectName} value={typed} onChange={setTyped} /> : null}
      </div>
      <ErrorLine error={error} />
      <DialogActions
        label={AGREE_LABEL}
        disabled={!ready}
        onCancel={onClose}
        onSubmit={() => {
          void agree();
        }}
      />
    </DialogFrame>
  );
}

/** Open the consent dialog of `what`; it closes itself when the engine took the consent. */
export function showConsentDialog(options: ConsentOptions): void {
  openDialog((close) => <ConsentDialog {...options} onClose={close} />);
}
