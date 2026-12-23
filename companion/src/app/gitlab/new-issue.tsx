// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { NewIssueForm } from '@/components/forges/NewIssueForm';
import { refFrom } from '@/components/gitlab/parts';

/** New issue on GitLab. */
export default function NewGitlabIssueScreen() {
  const repo = refFrom(useLocalSearchParams<{ projectId: string; folder: string; remote?: string }>());
  return repo ? <NewIssueForm service="GitLab" repo={repo} /> : null;
}
