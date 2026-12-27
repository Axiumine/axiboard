// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods of GitLab's views and of GitHub's issues (part of contract.ts, which has the rules).

import type {
  CiFileAnswer,
  IssueAnswer,
  IssueCandidatesAnswer,
  IssueEditAnswer,
  IssueFilter,
  IssuesAnswer,
  JobAnswer as GitlabJobAnswer,
  JobLogAnswer,
  MergeRequestAnswer,
  MergeRequestCandidatesAnswer,
  MergeRequestEditAnswer,
  MergeRequestsAnswer,
  MergeRequestTemplatesAnswer,
  PipelineAnswer,
  PipelinesAnswer,
  PipelinesEditAnswer,
  PipelinesManageAnswer,
  PipelinesSection,
  RunFormAnswer,
  StatusAnswer,
} from './dto-gitlab';
import type { GithubIssueCandidatesAnswer, GithubIssueDetailAnswer, GithubIssueEditAnswer, GithubIssuesAnswer, IssueTemplatesAnswer } from './dto-issues';
import type { Maybe } from './maybe';

type ForgeMethods = {
  // remote-gitlab.js
  'edit-gitlab-issue': { params: [p1: string, p2: string, p3: object]; result: IssueEditAnswer };
  'edit-gitlab-merge-request': { params: [p1: string, p2: string, p3: object]; result: MergeRequestEditAnswer };
  'edit-gitlab-pipelines': { params: [p1: string, p2: string, p3: object]; result: PipelinesEditAnswer };
  'get-gitlab-ci-file': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string>; ref?: Maybe<string> }>]; result: CiFileAnswer };
  'get-gitlab-issue': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; number: number; page?: Maybe<number> }]; result: IssueAnswer };
  'get-gitlab-issue-candidates': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; kind: 'labels' | 'users' | 'milestones'; query?: Maybe<string> }]; result: IssueCandidatesAnswer };
  'get-gitlab-issue-templates': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string> }>]; result: IssueTemplatesAnswer };
  'get-gitlab-issues': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string>; filter?: Maybe<IssueFilter>; page?: Maybe<number>; maxAge?: Maybe<number> }>]; result: IssuesAnswer };
  'get-gitlab-job': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; jobId: number }]; result: GitlabJobAnswer };
  'get-gitlab-job-log': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; jobId: number }]; result: JobLogAnswer };
  'get-gitlab-merge-request': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; iid?: Maybe<number>; part?: Maybe<'overview' | 'commits' | 'changes' | 'pipelines' | 'jobs'>; pipeline?: Maybe<number> }]; result: MergeRequestAnswer };
  'get-gitlab-merge-request-candidates': {
    params: [p1: string, p2: string, p3: { remote?: Maybe<string>; kind: 'labels' | 'users' | 'milestones' | 'branches' | 'templates' | 'template'; query?: Maybe<string>; path?: Maybe<string>; ref?: Maybe<string> }];
    result: MergeRequestCandidatesAnswer | MergeRequestTemplatesAnswer;
  };
  'get-gitlab-merge-requests': {
    params: [
      p1: string,
      p2: string,
      p3?: Maybe<{
        remote?: Maybe<string>;
        state?: Maybe<'opened' | 'merged' | 'closed' | 'all'>;
        page?: Maybe<number>;
        author?: Maybe<string>;
        assignee?: Maybe<string>;
        reviewer?: Maybe<string>;
        labels?: Maybe<string[]>;
        milestone?: Maybe<string>;
        draft?: Maybe<'yes' | 'no' | ''>;
        target?: Maybe<string>;
        search?: Maybe<string>;
        sort?: Maybe<'created-desc' | 'created-asc' | 'updated-desc' | 'updated-asc'>;
        maxAge?: Maybe<number>;
      }>,
    ];
    result: MergeRequestsAnswer;
  };
  'get-gitlab-pipeline': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; pipelineId: number }]; result: PipelineAnswer };
  'get-gitlab-pipelines': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string>; page?: Maybe<number>; status?: Maybe<string>; ref?: Maybe<string>; source?: Maybe<string>; username?: Maybe<string> }>]; result: PipelinesAnswer };
  'get-gitlab-pipelines-manage': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; section: PipelinesSection; page?: Maybe<number>; state?: Maybe<string>; environment?: Maybe<string> }]; result: PipelinesManageAnswer<PipelinesSection> };
  'get-gitlab-run-form': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string>; ref?: Maybe<string>; query?: Maybe<string> }>]; result: RunFormAnswer };
  'get-gitlab-status': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string> }>]; result: StatusAnswer };
  // remote-issues.js
  'edit-issue': { params: [p1: string, p2: string, p3: object]; result: GithubIssueEditAnswer };
  'get-issue': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; number: number; after?: Maybe<string> }]; result: GithubIssueDetailAnswer };
  'get-issue-candidates': { params: [p1: string, p2: string, p3: { remote?: Maybe<string>; kind: 'labels' | 'users' | 'milestones'; query?: Maybe<string> }]; result: GithubIssueCandidatesAnswer };
  'get-issue-templates': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string> }>]; result: IssueTemplatesAnswer };
  'get-issues': { params: [p1: string, p2: string, p3?: Maybe<{ remote?: Maybe<string>; query?: Maybe<string>; after?: Maybe<string>; maxAge?: Maybe<number> }>]; result: GithubIssuesAnswer };
};

export type { ForgeMethods };
