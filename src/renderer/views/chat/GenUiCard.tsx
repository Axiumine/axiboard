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
import { sendChecked } from './prompt-waiting';

/** The first argument of a header component of the library, as the source writes it. */
const HEADER_TITLE = /\b(?:CardHeader|InlineHeader)\(\s*("(?:[^"\\\n]|\\.)*")/g;

/** Whether the interface heads itself with `title`. A string that cannot be read is another title. */
function headsItself(source: string, title: string): boolean {
  return [...source.matchAll(HEADER_TITLE)].some(([, written = '']) => {
    try {
      return (JSON.parse(written) as string).trim().toLowerCase() === title.toLowerCase();
    } catch {
      return false;
    }
  });
}

/** The title and the buttons over the interface. */
function cardHead({ ui, sessionId, titled, showSource, onSource }: { ui: GenUiRef; sessionId: string | null; titled: boolean; showSource: boolean; onSource: () => void }) {
  const failed = ui.error !== null;
  return (
    <div className="chat-genui-head">
      <span className="chat-genui-label">Interactive UI</span>
      {/* Empty, it still keeps the buttons at the right. */}
      <span className="chat-genui-title" title={titled ? undefined : ui.title}>
        {titled ? '' : ui.title}
      </span>
      <button type="button" className="chat-btn" disabled={failed || ui.running} onClick={() => openGenUiDialog({ id: ui.id ?? undefined, title: ui.title, source: ui.source, sessionId })}>
        Open in window
      </button>
      <button type="button" className="chat-btn" aria-expanded={showSource || failed} disabled={failed} onClick={onSource}>
        Source
      </button>
    </div>
  );
}

/** Under the head: a note while the interface is prepared, then the interface; nothing once it has failed. */
function cardBody(ui: GenUiRef, sessionId: string | null) {
  if (ui.running) {
    return (
      <div className="chat-genui-wait" aria-live="polite">
        Preparing the interface…
      </div>
    );
  }
  if (ui.error !== null) return null;
  return (
    <div className="chat-genui-body">
      <GenUiView
        source={ui.source}
        onSend={
          sessionId
            ? (text) => {
                void sendChecked(sessionId, text);
              }
            : undefined
        }
      />
    </div>
  );
}

export function GenUiCard({ ui, sessionId }: Readonly<{ ui: GenUiRef; sessionId: string | null }>) {
  const [showSource, setShowSource] = useState(false);
  const failed = ui.error !== null;
  // Drawn under this head, such an interface would say its title twice.
  const titled = !failed && !ui.running && headsItself(ui.source, ui.title);
  return (
    <div className={'chat-genui' + (failed ? ' chat-genui-failed' : '')} data-testid="chat-genui">
      {cardHead({ ui, sessionId, titled, showSource, onSource: () => setShowSource(!showSource) })}
      {failed ? (
        <div className="chat-genui-error" role="alert">
          {ui.error}
        </div>
      ) : null}
      {cardBody(ui, sessionId)}
      {(showSource || failed) && ui.source ? <pre className="chat-genui-source">{ui.source}</pre> : null}
    </div>
  );
}
