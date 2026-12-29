// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view on the phone: its rules are @axiboard/shared/actions-model and actions-screen-model, shared with the
// desktop and the terminal interface. Here are the phone's icons and colours.

import type Ionicons from '@expo/vector-icons/Ionicons';

import { colors } from '@/theme';
import type { StateBucket } from '@axiboard/shared/actions-model';
import type { DispatchField as AnswerDispatchField, YamlJob as AnswerYamlJob } from '@axiboard/shared/remote/dto-actions';

export * from '@axiboard/shared/actions-model';
export * from '@axiboard/shared/actions-screen-model';

export type {
  ErrorCode,
  Rate,
  ActionsRepo,
  Workflow,
  WorkflowsAnswer,
  Run,
  RunsAnswer,
  Step,
  Job,
  Artifact,
  PendingDeployment,
  Approval,
  Annotation,
  RunAnswer,
  JobAnswer,
  LogAnswer,
  FileAnswer,
  DispatchAnswer,
  RefsAnswer,
  Cache,
  CachesAnswer,
  Runner,
  RunnersAnswer,
  Deployment,
  DeploymentsAnswer,
  PendingJob,
  PendingJobsAnswer,
  EditParams,
  EditAnswer,
} from '@axiboard/shared/remote/dto-actions';

// The answer's shapes: they stand before the shared model's looser ones of the same name (the export * above).
export type DispatchField = AnswerDispatchField;
export type YamlJob = AnswerYamlJob;

/** A state's icon and colour on the phone, as the desktop draws them. */
type IconName = keyof typeof Ionicons.glyphMap;

/** A state's icon and colour on the phone, as the desktop draws them. */
export const STATE_ICONS: Record<StateBucket, { name: IconName; color: string }> = {
  success: { name: 'checkmark-circle-outline', color: colors.running },
  failure: { name: 'close-circle-outline', color: colors.danger },
  cancelled: { name: 'ban-outline', color: colors.textFaint },
  skipped: { name: 'ban-outline', color: colors.textFaint },
  neutral: { name: 'remove-circle-outline', color: colors.textFaint },
  action: { name: 'warning-outline', color: colors.attention },
  running: { name: 'sync-outline', color: '#d9b45c' },
  queued: { name: 'ellipse-outline', color: colors.textDim },
  waiting: { name: 'time-outline', color: '#d9b45c' },
};
