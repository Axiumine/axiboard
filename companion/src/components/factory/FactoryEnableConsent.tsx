// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { useFactoryRequest } from '@/factory/queries';
import { consentAction, consentReady } from '@/factory/settings-consent-model';
import type { Project } from '@/projects/model';
import { AGREE_LABEL, CONSENT_TEXT, type ConsentWhat } from '@axiboard/shared/factory-consent-text';
import { FactoryEnableSheet } from './FactoryEnableSheet';

/**
 * What the user agrees to before the factory runs, goes on alone or merges, as the desktop's consent dialog lists it. It closes itself
 * when the engine took the consent; its refusal (a name that does not match, a base branch that is not protected) stays under the text.
 */
export function FactoryEnableConsent({ project, what, onClose }: { project: Project; what: ConsentWhat; onClose: () => void }) {
  const text = CONSENT_TEXT[what];
  const [typed, setTyped] = useState('');
  const { busy, error, run } = useFactoryRequest(project.id);
  const ready = consentReady(what, typed, project.name, busy);
  const agree = async () => {
    if (ready && (await run(consentAction(what, typed)))) onClose();
  };
  return (
    <FactoryEnableSheet
      title={`${text.title} — ${project.name}`}
      intro={text.intro}
      points={text.points}
      extras={text.extras}
      typed={text.typed ? { name: project.name, value: typed, onChange: setTyped } : undefined}
      error={error}
      actions={[
        {
          label: AGREE_LABEL,
          disabled: !ready,
          busy,
          onPress: () => {
            void agree();
          },
        },
      ]}
      onClose={onClose}
    />
  );
}
