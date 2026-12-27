// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the notification center, once in each page that has it, and
// the button that opens Send.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { SendDialog } from './SendDialog';
import { SentDialog } from './SentDialog';
import { centerDialog, openSend } from './dialogs';
import { kindIcon } from './icons';

export function NotificationDialogs(): ReactElement | null {
  const dialog = useValue(centerDialog);
  const [close] = useState(() => () => {
    centerDialog.set(null);
  });
  if (!dialog) return null;
  return dialog.kind === 'send' ? <SendDialog onClose={close} /> : <SentDialog item={dialog.item} onClose={close} />;
}

/** `onOpened` runs as the dialog opens. */
export function SendButton({ onOpened }: Readonly<{ onOpened?: () => void }>): ReactElement {
  const open = (): void => {
    openSend();
    onOpened?.();
  };
  return (
    <button type="button" className="notif-send" title="Send a text or files to your devices" onClick={open}>
      <Icon svg={kindIcon('sent', 13)} />
      Send
    </button>
  );
}
