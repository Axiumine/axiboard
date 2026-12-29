// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab view of the Git tab: its rules are @axiboard/shared/gitlab-model and gitlab-ci-model, shared with the
// terminal interface.
export * from '@axiboard/shared/gitlab-ci-model';
export * from '@axiboard/shared/gitlab-model';
export type { RepoRef as GitlabRef } from '@axiboard/shared/issues-model';

export type {
  GitlabFailure,
  IssueAnswer,
  IssueEditAnswer,
  IssueEvent,
  IssueHead,
  IssueMessage,
  IssueRow,
  IssuesAnswer,
  JobAnswer,
  JobLogAnswer,
  JobRow,
  MergeRequestAnswer,
  MergeRequestEditAnswer,
  MergeRequestHead,
  MergeRequestRow,
  MergeRequestsAnswer,
  MrApprovals,
  MrCommit,
  MrFile,
  MrLabel,
  MrNote,
  MrPerson,
  MrPipeline,
  MrTimelineItem,
  PipelineAnswer,
  PipelineRow,
  PipelineStage,
  PipelinesAnswer,
  PipelinesEditAnswer,
  CiFileAnswer,
  PipelineSchedule,
  PipelinesManageAnswer,
  PipelinesSection,
  ProjectDeployment,
  ProjectEnvironment,
  ProjectRunner,
  RunFormAnswer,
  RunVariable,
  StatusAnswer,
} from '@axiboard/shared/remote/dto-gitlab';
