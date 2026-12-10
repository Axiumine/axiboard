// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The generative UI a session put in front of the user (a show_ui call in the
// transcript), drawn in the conversation: its title, the interface, a way to
// open it in a window of its own and a way to read its source. The source is
// the call's input, so no store is needed.
import { useState } from 'react';
import type { GenUiRef } from '../../../../shared/src/chat/genui';
import { GenUiView } from '../../genui/GenUiView';
import { openGenUiDialog } from '../genui/genui-dialog';
import { sendLine } from './send-line';

export function GenUiCard({ ui, sessionId }: { ui: GenUiRef; sessionId: string | null }) {
  const [showSource, setShowSource] = useState(false);
  const failed = ui.error !== null;
  return (
    <div className={'chat-genui' + (failed ? ' chat-genui-failed' : '')} data-testid="chat-genui">
      <div className="chat-genui-head">
        <span className="chat-genui-label">Interactive UI</span>
        <span className="chat-genui-title" title={ui.title}>{ui.title}</span>
        <button
          type="button"
          className="chat-btn"
          disabled={failed || ui.running}
          onClick={() => openGenUiDialog({ id: ui.id ?? undefined, title: ui.title, source: ui.source, sessionId })}
        >
          Open in window
        </button>
        <button type="button" className="chat-btn" aria-expanded={showSource || failed} disabled={failed} onClick={() => setShowSource(!showSource)}>
          Source
        </button>
      </div>
      {failed ? <div className="chat-genui-error" role="alert">{ui.error}</div> : null}
      {ui.running ? (
        <div className="chat-genui-wait" aria-live="polite">Preparing the interface…</div>
      ) : failed ? null : (
        <div className="chat-genui-body">
          <GenUiView source={ui.source} onSend={sessionId ? (text) => { void sendLine(sessionId, text); } : undefined} />
        </div>
      )}
      {(showSource || failed) && ui.source ? <pre className="chat-genui-source">{ui.source}</pre> : null}
    </div>
  );
}
