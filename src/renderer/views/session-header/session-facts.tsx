// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session's header says after the title: its CLI, and how much context it has used; of a CLI the user added,
// that Axiboard only starts it.
import { contextLevel, contextShare, contextText, contextTokens } from '../../../../shared/src/context-usage-text';
import { isShell } from '../../../../shared/src/other-cli';
import { START_ONLY, START_ONLY_MEANS } from '../../../common/other-clis';
import { mountIsland, unmountIsland } from '../../app/mount';
import { useSessionContext } from '../../state/session-context';
import { cliLabel } from '../chat/session-source';

const HOST = 'session-facts';

export function ContextFact({ sessionId }: Readonly<{ sessionId: () => string }>) {
  const usage = useSessionContext(sessionId);
  if (!usage) return null;
  const share = contextShare(usage);
  const level = share === null ? '' : ` is-${contextLevel(share)}`;
  return (
    <span className={`session-facts-context${level}`} title={contextText(usage)}>
      {' · '}
      {share === null ? contextTokens(usage.tokens) : `${share}%`}
      <span className="session-facts-word"> context</span>
    </span>
  );
}

type FactsSession = Parameters<typeof cliLabel>[0];

/** Takes them out of `parent`. */
export function clearSessionFacts(parent: Element): void {
  const host = parent.querySelector(`:scope > .${HOST}`);
  if (!host) return;
  unmountIsland(host, { sync: true });
  host.remove();
}

/** Draws them in `parent`, before `before`; a shell, and null, have none. */
export function paintSessionFacts(parent: Element, before: Element | null, session: FactsSession, sessionId: () => string): void {
  if (!session || isShell(session)) {
    clearSessionFacts(parent);
    return;
  }
  let host = parent.querySelector(`:scope > .${HOST}`);
  if (!host) {
    host = parent.ownerDocument.createElement('span');
    host.className = HOST;
    parent.insertBefore(host, before);
  }
  mountIsland(
    host,
    session.otherCli ? (
      <span title={START_ONLY_MEANS}>{START_ONLY}</span>
    ) : (
      <>
        {cliLabel(session)}
        <ContextFact sessionId={sessionId} />
      </>
    ),
    { sync: true },
  );
}
