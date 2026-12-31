// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's Settings › Reset: it starts again as new, after two questions.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { goesToCatalog, RESET_WORDS } from '../../../../shared/src/agents-roster-settings';
import { resetAgent } from './agent-changes';
import type { AgentTabProps } from './agent-tabs';
import { Field, Group } from './settings-fields';
import { useOneAtATime } from './useOneAtATime';

export function ResetAgent({ profile, row }: Readonly<Pick<AgentTabProps, 'profile' | 'row'>>): ReactElement {
  const [isDone, setDone] = useState(false);
  const [isBusy, once] = useOneAtATime();
  const toCatalog = goesToCatalog(profile, row);
  const isOpen = !!row?.figures.running;
  const done = isDone ? RESET_WORDS.done : '';
  const reset = (): void => {
    setDone(false);
    void once(() => resetAgent(profile, toCatalog).then(setDone));
  };
  return (
    <Group title={RESET_WORDS.title}>
      <Field label={RESET_WORDS.label} text={toCatalog ? RESET_WORDS.catalog : RESET_WORDS.own}>
        <span className="agp-dim" role="status">
          {isOpen ? RESET_WORDS.open : done}
        </span>
        <button type="button" className="ws-btn agp-reset" disabled={isBusy || isOpen} onClick={reset}>
          {RESET_WORDS.button}
        </button>
      </Field>
    </Group>
  );
}
