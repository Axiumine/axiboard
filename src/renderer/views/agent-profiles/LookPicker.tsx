// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The icons and colors an agent can have, to pick from.
import type { ReactElement } from 'react';
import { AGENT_COLORS, AGENT_ICONS, type AgentDraft } from '../../../../shared/src/agent-profile';
import { Icon } from '../../ui/Icon';
import { agentColor, agentIcon } from './agent-look';

export function LookPicker({ icon, color, onPick }: Readonly<{ icon: string; color: string; onPick: (change: AgentDraft) => void }>): ReactElement {
  return (
    <div className="agp-look">
      <div className="agp-look-row" role="group" aria-label="Icon">
        {AGENT_ICONS.map((name) => (
          <button key={name} type="button" className="agp-look-icon" title={name} aria-label={name} aria-pressed={name === icon} onClick={() => onPick({ icon: name })}>
            <Icon svg={agentIcon(name, 15)} />
          </button>
        ))}
      </div>
      <div className="agp-look-row" role="group" aria-label="Color">
        {AGENT_COLORS.map((name) => (
          <button key={name} type="button" className="agp-swatch" style={{ background: agentColor(name) }} title={name} aria-label={name} aria-pressed={name === color} onClick={() => onPick({ color: name })} />
        ))}
      </div>
    </div>
  );
}
