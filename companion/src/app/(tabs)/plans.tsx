// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { FilesPage } from '@/components/files/FilesPage';
import { PlansList } from '@/components/plans/PlansList';
import { ON_COMPUTER } from '@/shell/words';

/** On a phone, Files on its plans; on a computer the list of the sidebar. */
export default function PlansScreen() {
  return ON_COMPUTER ? <PlansList /> : <FilesPage view="plans" />;
}
