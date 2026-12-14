// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The updates part of the global Settings (behaviour.ts binds the rest): the app's version, "Check for updates" and
// what the updater says while it checks and downloads.

type UpdaterApi = {
  getAppVersion(): Promise<string>;
  onUpdaterEvent(cb: (type: string, data: { version?: string; percent?: number }) => void): (() => void) | undefined;
  updaterCheck(): void;
};
const w = (): { api: UpdaterApi } => window as unknown as { api: UpdaterApi };

/**
 * The version, the "Check for updates" button and what the updater says. Answers the function that stops listening to
 * the updater: the listener holds the form, which would stay alive, and with it every form before, if it went on.
 */
export function bindUpdates(body: HTMLElement): (() => void) | undefined {
  const checkUpdatesBtn = body.querySelector('#sv-check-updates-btn');
  if (!checkUpdatesBtn) return undefined;
  const updateStatusEl = body.querySelector('#sv-update-status');
  void w().api.getAppVersion().then(v => {
    const el = body.querySelector('#sv-current-version');
    if (el) el.textContent = `v${v}`;
  });
  checkUpdatesBtn.addEventListener('click', () => { w().api.updaterCheck(); });
  return w().api.onUpdaterEvent((type, info) => {
    if (!updateStatusEl) return;
    switch (type) {
      case 'checking': updateStatusEl.textContent = '— checking…'; break;
      case 'update-available': updateStatusEl.textContent = `— v${info.version} available`; break;
      case 'update-not-available': updateStatusEl.textContent = '— up to date'; break;
      case 'download-progress': updateStatusEl.textContent = `— downloading ${Math.round(info.percent ?? 0)}%`; break;
      case 'update-downloaded': updateStatusEl.textContent = `— v${info.version} ready, restart to update`; break;
      case 'error': updateStatusEl.textContent = '— check failed'; break;
    }
  });
}
