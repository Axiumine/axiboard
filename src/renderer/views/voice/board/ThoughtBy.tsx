// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who wrote the plan, with which model, and what left the computer for it; and
// who else could write it.
import type { ReactElement } from 'react';
import type { VoiceBoard, VoiceThinker } from '../../../../common/ipc/voice-plan-api';
import type { Doing } from './useBoard';

const isLocal = ({ provider }: VoiceThinker): boolean => provider === 'local';
const withModel = ({ model, effort }: VoiceThinker): string => {
  const how = [model, effort].filter(Boolean).join(', ');
  return how && ` (${how})`;
};

function whoWrote(by: VoiceThinker | null): string {
  if (!by) return 'Made while you talked, by the local model. Good for simple tasks: read each step.';
  return isLocal(by) ? 'Thought through by the local model. Good for simple tasks: read each step.' : `Thought through by ${by.label}${withModel(by)}.`;
}

/** Each text that left, to the letter. */
function Sent({ sent }: Readonly<{ sent: readonly string[] }>): ReactElement {
  if (!sent.length) return <p>Nothing left this computer.</p>;
  return (
    <details className="voice-sent">
      <summary>{sent.length === 1 ? 'One text left this computer: read it' : `${sent.length} texts left this computer: read them`}</summary>
      {sent.map((text, index) => (
        <pre key={index}>{text}</pre>
      ))}
    </details>
  );
}

export function ThoughtBy({ board, act }: Readonly<{ board: VoiceBoard; act: Doing['act'] }>): ReactElement {
  const { by, sent, others, isInOtherLanguage, thinking, plan } = board;
  const canRedo = others.length > 0 && !thinking && plan?.state === 'proposed';
  return (
    <div className="voice-thought">
      <p>
        {whoWrote(by)}
        {by && isLocal(by) && by.model ? <span className="voice-line-detail">{` ${by.model}`}</span> : null}
      </p>
      <Sent sent={sent} />
      {isInOtherLanguage ? <p>It came in another language than yours, twice.</p> : null}
      {canRedo ? (
        <div className="voice-buttons">
          <span>Think again with</span>
          {others.map(({ provider, label }) => (
            <button
              key={provider}
              type="button"
              className="ws-btn ws-btn--sm"
              onClick={() => {
                act({ act: 'think-with', provider });
              }}
            >
              {label}
            </button>
          ))}
          <span className="voice-line-detail">(it leaves this computer)</span>
        </div>
      ) : null}
    </div>
  );
}
