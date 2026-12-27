// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Run and Run in background of the Installers tab ask before they start:
// what is about to happen, and what to expect of it (installers-controller.ts
// writes both). Enter answers with the button that has the focus.
import * as React from 'react';
import { FormDialog } from '../../ui/FormDialog';
import type { Confirm } from './controller';

export function InstallDialog({ name, confirm, act }: Readonly<{ name: string; confirm: Confirm; act: (action: string) => void }>): React.ReactElement {
  const inBackground = confirm.action === 'background';
  return (
    <FormDialog
      title={inBackground ? `Install ${name} in the background?` : `Install ${name} in this session?`}
      primaryLabel={inBackground ? 'Run in background' : 'Run'}
      className="cmdp-ask"
      focusSelector=".gg-dialog-primary"
      modifierEnterOnly
      onSubmit={() => {
        act('confirm');
      }}
      onCancel={() => {
        act('cancel');
      }}
    >
      <div>
        <strong>What happens</strong>
        <p>{confirm.question}</p>
      </div>
      <div>
        <strong>What to expect</strong>
        <p>{confirm.expect}</p>
      </div>
    </FormDialog>
  );
}
