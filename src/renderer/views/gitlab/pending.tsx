// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view of the GitLab tab that is not there yet.
import type { ComponentType, ReactElement } from 'react';
import { GITLAB_LABELS } from './model';
import type { GitlabView } from './model';
import { Empty } from './parts';
import type { SubviewProps } from './subview-props';

export function pending(view: GitlabView): ComponentType<SubviewProps> {
  return function Pending({ target }: Readonly<SubviewProps>): ReactElement {
    return <Empty title={GITLAB_LABELS[view]}>{`This view of ${target.host}/${target.path} is not available yet.`}</Empty>;
  };
}
