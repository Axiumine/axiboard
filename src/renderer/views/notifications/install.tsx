// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center in the pages: the bell in the sidebar's strip of
// index.html, with the number of the unread ones in it and the bubble it opens,
// and the window of its own (notifications.html).
import { countsFor, unreadText } from '../../../../shared/src/notifications-model';
import { DESKTOP } from '../../../../shared/src/send-model';
import { mountIsland } from '../../app/mount';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { ObservableValue } from '../../state/observable';
import { Icon } from '../../ui/Icon';
import { WindowPin } from '../../ui/WindowPin';
import { appendToPageBody } from '../../ui/overlay-target';
import { byIdInPage } from '../sidebar/page-lookups';
import { setTabFigure } from '../sidebar/tab-figures';
import { NotificationCenter } from './NotificationCenter';
import { NotificationDialogs, SendButton } from './NotificationDialogs';
import { NotificationsBubble } from './NotificationsBubble';
import { bellIcon } from './icons';
import { NotificationsStore, notificationsApi } from './store';
import { fieldOf, fieldsIn } from '../../../common/unknown-values';

/** Keeps the number in the bell: the unread ones, unless Settings hides it. */
async function followUnread(): Promise<void> {
  let unread = 0;
  let wanted = true;
  const draw = (): void => {
    setTabFigure('notifications', wanted ? unreadText(unread) : '');
  };
  const follow = (settings: unknown): void => {
    wanted = fieldsIn(settings).notificationsNumber !== false;
    draw();
  };
  notificationsApi().onNotificationsChanged((counts, own) => {
    unread = countsFor(counts, own, DESKTOP).unread;
    draw();
  });
  window.api.onGlobalSettingsChanged((change) => {
    follow(fieldOf(change, 'settings'));
  });
  follow(await window.api.getSetting('global'));
  unread = (await notificationsApi().getNotifications('unread')).counts.unread;
  draw();
}

/** The bell and its bubble, as the page is parsed (islands/index.tsx). A project's or a session's window has no sidebar. */
export function startNotifications(): void {
  const bell = byIdInPage('notifications-btn');
  if (!bell || projectWindow() || sessionWindow()) return;
  const shown = new ObservableValue(false);
  mountIsland(bell, <Icon svg={bellIcon(15)} />, { sync: true });
  bell.setAttribute('aria-expanded', 'false');
  bell.addEventListener('click', () => {
    shown.set(!shown.get());
  });
  const host = document.createElement('div');
  host.hidden = true;
  appendToPageBody(host);
  mountIsland(
    host,
    <>
      <NotificationsBubble bell={bell} shown={shown} />
      <NotificationDialogs />
    </>,
    { sync: true },
  );
  void followUnread();
}

/** Called by islands/index.tsx: the strip is there once the page is parsed. */
export function installNotifications(): void {
  window.addEventListener('DOMContentLoaded', startNotifications, { capture: true, once: true });
}

/** notifications.html: the center, with the pin that keeps its window above the others. */
export function installNotificationsWindow(): void {
  const root = document.getElementById('notifications-window');
  if (!root) return;
  mountIsland(
    root,
    <>
      <div className="notif-head">
        <h3 className="notif-heading">Notifications</h3>
        <SendButton />
        <WindowPin />
      </div>
      <NotificationCenter store={new NotificationsStore()} onOpened={() => undefined} />
      <NotificationDialogs />
    </>,
  );
}
