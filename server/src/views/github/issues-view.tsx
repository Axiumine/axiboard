// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { IssuesView } from '../forges/issues';
import { githubIssues } from './issue-service';

export function GithubIssuesView({ target, focused }: ViewProps): ReactNode {
  return <IssuesView service={githubIssues} target={target} focused={focused} />;
}
