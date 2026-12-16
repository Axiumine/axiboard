// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center over the main window: from the bell in the sidebar's
// strip, until its X, Escape, a click beside it or a session opened from it.
// Its button opens it in a window of its own instead, which stays.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { OverlayPortal } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/page-lookups';
import { NotificationCenter } from './NotificationCenter';
import { NotificationsStore } from './store';

function Popup({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  const [store] = useState(() => new NotificationsStore());
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  useEffect(() => listenOnBothWindows('document', 'keydown', (event) => {
    // While it asks before deleting, Escape answers that.
    if ((event as KeyboardEvent).key !== 'Escape' || store.state.get().question) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }, { capture: true }), [store, onClose]);
  const popOut = (): void => {
    void window.api.openToolWindow('notifications');
    onClose();
  };
  return (
    <OverlayPortal kind="dialog">
      <div className="new-session-overlay" data-react-owned="" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <div className="notif-popup" role="dialog" aria-modal="true" aria-label="Notifications">
          <div className="notif-head">
            <h3 className="notif-heading">Notifications</h3>
            <button type="button" className="tool-window-btn" title="Open in a window of its own" aria-label="Open Notifications in a window of its own" onClick={popOut}><Icon svg={ICONS.popOut(14)} /></button>
            <button type="button" className="tool-window-btn" title="Close" aria-label="Close" ref={close} onClick={onClose}><Icon svg={PICONS.x(14)} /></button>
          </div>
          <NotificationCenter store={store} onOpened={onClose} />
        </div>
      </div>
    </OverlayPortal>
  );
}

/** The popup while `shown` says so. */
export function NotificationsPopup({ shown }: Readonly<{ shown: ObservableValue<boolean> }>): ReactElement | null {
  const open = useValue(shown);
  const [close] = useState(() => () => { shown.set(false); });
  return open ? <Popup onClose={close} /> : null;
}
