// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Stats view reads from window.api (refresh-stats, get-usage, get-codex-usage).

export type DailyActivity =
  | { date: string; messageCount?: number; toolCallCount?: number }[]
  | Record<string, number | { messageCount?: number; messages?: number; count?: number } | null>;

export type Stats = {
  lastComputedDate?: string;
  totalSessions?: number;
  totalMessages?: number;
  dailyActivity?: DailyActivity;
  dailyModelTokens?: { date: string; tokensByModel?: Record<string, number> }[];
  modelUsage?: Record<string, { inputTokens?: number; outputTokens?: number } | null>;
};

export type UsageLimit = { label?: string; percent: number | null | undefined; reset?: string };

export type Usage = {
  limits?: UsageLimit[];
  _rateLimited?: boolean;
  _error?: boolean;
  retryAfterSeconds?: number;
  message?: string;
  planType?: string;
  credits?: { unlimited?: boolean; balance?: string | null };
  resetCredits?: number;
  session?: number | null;
  sessionReset?: string;
  weekAll?: number | null;
  weekAllReset?: string;
  weekSonnet?: number | null;
  weekSonnetReset?: string;
  weekOpus?: number | null;
  weekOpusReset?: string;
};
