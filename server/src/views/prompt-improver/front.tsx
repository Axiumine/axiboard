// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Improve prompt" of the session in front, whatever view shows it, as the desktop's button and keys: the prompt is read
// from its terminal, when that is on screen, and the window opens over the page.
import { canImprove } from '@axiboard/shared/prompt-improver-button';
import { engineFor, type PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import { sessionTitle, shortProjectPath, type Session } from '@axiboard/shared/session-rows';
import { useRenderer } from '@opentui/react';
import { useState } from 'react';
import { useCommands } from '../../ui/command-registry';
import { titleOf } from '../../ui/commands';
import type { FrontProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { readPrompt } from '../../ui/prompt-box';
import { sessionsOf } from '../../ui/sidebar-model';
import { createStore } from '../../ui/store';
import { sessionOf } from '../../ui/target';
import { useTheme } from '../../ui/theme';
import { useWaiting } from '../../ui/waiting';
import { readImprover } from './data';
import { ImproveBox } from './improve-box';
import { discard, openedPanel, type Panel, type PanelDeps } from './panel';

/** Opens the window on a session, with what its CLI's box holds now. */
function useOpenImprover(): (session: Session, settings: PromptImproverSettings) => void {
  const { link, dialogs, navigation } = useShell();
  const renderer = useRenderer();
  const colors = useTheme().terminal;
  const { box } = useWaiting();
  const [store] = useState(() => createStore<Panel | null>(null));
  const deps: PanelDeps = {
    link,
    dialogs,
    store,
    now: (sessionId, cli) => readPrompt(link, { sessionId, cli }, { renderer, colors }),
    show: (sessionId) => navigation.open('terminal.live', { sessionId }),
  };
  return (session, settings) => {
    const { sessionId, runtime, projectPath } = session;
    const cli = engineFor(null, runtime ?? '');
    // One left running, as behind another box, is of no use any more.
    discard(deps);
    const read = deps.now(sessionId, cli);
    store.set(() => openedPanel({ sessionId, cli, title: plainText(sessionTitle(session)), folder: plainText(shortProjectPath(projectPath)), settings, read }));
    box.set(() => (close) => <ImproveBox deps={deps} close={close} />);
  };
}

export function ImproverFront({ target, data }: FrontProps): null {
  const sessionId = sessionOf(target);
  const session = sessionsOf(data).find((one) => one.sessionId === sessionId);
  const info = useLoaded('prompt-improver-front', (link) => (link.has('improve-prompt') ? readImprover(link) : Promise.resolve(null)), ['prompt-improver-settings-changed']);
  const open = useOpenImprover();
  const settings = info.data?.settings;
  const offered = session && settings && canImprove(session, settings) ? [{ id: 'improve-prompt', label: titleOf('improve-prompt'), group: `Session · ${sessionTitle(session)}`, run: () => open(session, settings) }] : [];
  useCommands(offered);
  return null;
}
