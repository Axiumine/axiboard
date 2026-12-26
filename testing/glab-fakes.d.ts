// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake glabs of the GitLab tests (testing/gitlab-*.js): declarations only.
import type { GlabResult } from '../src/main/gitlab/glab';

export type { GlabResult };

/** The headers of a faked answer. */
export type AnswerHeaders = Record<string, string | number>;

/** A call of testing/gitlab-mr-rig.js: the body as parsed JSON. */
export interface MrCall {
  method: string;
  endpoint: string;
  input: unknown;
  args: string[];
}

export type MrRoute = [RegExp, GlabResult | ((call: { method: string; endpoint: string; input: unknown }) => GlabResult | Promise<GlabResult>)];

/** A call of testing/gitlab-issues-fake.js. */
export interface IssueCall {
  method: string;
  endpoint: string;
  body: unknown;
  args: string[];
}

export type IssueRoute = [string, GlabResult | ((call: IssueCall) => GlabResult | Promise<GlabResult>)];

/** A call of testing/gitlab-fake.js. */
export interface PipelineCall {
  args: string[];
  input: string | null;
  binary: boolean;
  timeoutMs: number | undefined;
  env: Record<string, string>;
}

/** What a test's fake answers: nothing is a 404. */
export type PipelineAnswer = (endpoint: string, method: string, body: unknown, call: PipelineCall) => GlabResult | null | undefined | Promise<GlabResult | null | undefined>;

export interface Remote {
  name: string;
  url: string;
}
