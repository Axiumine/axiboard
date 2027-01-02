// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notice that Claude runs in Bypass mode, under the side bar, as the desktop pins it under the projects list: said once,
// and it stays until the user keeps the mode or changes it in the settings. The computer says who sees it
// (src/main/bypass-notice.ts), and it changes no mode by itself. Its two buttons are in the command palette too, as the box
// says: the keyboard does not reach them in the box.
import { BYPASS_NOTICE, PERMISSION_KEY } from '@axiboard/shared/permission-choice';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useCommands } from '../../ui/command-registry';
import { useLoaded, useShell } from '../../ui/hooks';
import { useTheme } from '../../ui/kit';
import { useKeysOf } from '../../ui/prefix';
import { useWaiting } from '../../ui/waiting';
import { SETTINGS_EVENTS } from './store';

interface Answers {
  readonly keep: () => void;
  readonly review: () => void;
}

function Notice({ keep, review }: Answers): ReactNode {
  const theme = useTheme();
  const palette = useKeysOf('command-palette');
  return (
    <box flexDirection="column" flexShrink={0} border={['top']} borderColor={theme.warning} paddingLeft={1}>
      <text fg={theme.warning}>
        <b>{BYPASS_NOTICE.title}</b>
      </text>
      <text fg={theme.muted}>{BYPASS_NOTICE.text}</text>
      {/* On a side bar made narrow the second goes under the first. */}
      <box flexDirection="row" flexWrap="wrap" flexShrink={0}>
        <box flexShrink={0} marginRight={2} onMouseDown={keep}>
          <text fg={theme.accent}>{`[${BYPASS_NOTICE.keep}]`}</text>
        </box>
        <box flexShrink={0} onMouseDown={review}>
          <text fg={theme.accent}>{`[${BYPASS_NOTICE.review}]`}</text>
        </box>
      </box>
      <text fg={theme.muted}>{`Keyboard: ${palette}, then type Bypass.`}</text>
    </box>
  );
}

/** Whether it is due, and what puts it away. */
function useNotice(): { isDue: boolean; keep: () => void } {
  const { link } = useShell();
  const read = useLoaded('bypass-notice', (engine) => engine.computer('get-bypass-notice'), SETTINGS_EVENTS);
  const [isKept, setKept] = useState(false);
  const keep = (): void => {
    setKept(true);
    // One that could not be noted is said again at the next start.
    link.computer('end-bypass-notice').catch(() => undefined);
  };
  return { isDue: !isKept && read.data === true, keep };
}

export function BypassNoticeFront(): null {
  const { navigation } = useShell();
  const { notice } = useWaiting();
  const { isDue, keep } = useNotice();
  const review = (): void => navigation.open('settings.settings', { focusOn: { tab: 'agents', row: PERMISSION_KEY } });
  const latest = useRef<Answers>({ keep, review });
  latest.current = { keep, review };
  useEffect(() => {
    if (!isDue) return undefined;
    notice.set(() => <Notice keep={() => latest.current.keep()} review={() => latest.current.review()} />);
    return () => notice.set(() => null);
  }, [notice, isDue]);
  const commands = [
    { id: 'keep-bypass', label: BYPASS_NOTICE.keep, group: 'Axiboard', run: keep },
    { id: 'review-bypass', label: 'Review the Bypass mode…', group: 'Axiboard', run: review },
  ];
  useCommands(isDue ? commands : []);
  return null;
}
