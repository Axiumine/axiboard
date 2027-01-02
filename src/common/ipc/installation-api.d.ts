// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { InstallationPart, InstallationRow } from '../../../shared/src/installation';
import type { BypassNoticeApi } from './bypass-notice-api';
import type { OnboardingApi } from './onboarding-api';

/** What the settings ask about the installation (src/main/installation/ipc.ts). */
export interface InstallationApi extends OnboardingApi, BypassNoticeApi {
  /** What can be checked, in the order to show it; nothing is checked yet. */
  getInstallationParts(): Promise<InstallationPart[] | { error: string }>;
  /** Checks one part now: it answers within half a minute, however the part does. */
  checkInstallationPart(id: string): Promise<InstallationRow | { error: string }>;
  /** Shows Axiboard's log in the system's file manager. */
  showLog(): Promise<{ error: string } | undefined>;
}
