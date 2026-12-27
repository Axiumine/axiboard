// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and sizes of the Node Knowledge tab: a project's ADR (its headings and size), an index job and
// how long ago something happened (part of knowledge-model.ts). No DOM, no Node.
import { asRecord, asList, asText } from './knowledge-symbols';
import type { AdrOutline, IndexJob } from './knowledge-types';

// --- ADR ---

/** manage_adr outline: the headings. */
function adrOutline(result: unknown): AdrOutline {
  const r = asRecord(result);
  return {
    headings: asList(r.headings)
      .map(asRecord)
      .map((h) => ({
        level: Number(h.level) || 1,
        title: asText(h.heading || '').replace(/^#+\s*/, ''),
        start: Number(h.start_line) || null,
        end: Number(h.end_line) || null,
      })),
    lines: Number(r.total_lines) || 0,
    hasMore: !!r.sections_has_more,
    empty: !r.full_content_available && !asList(r.headings).length,
  };
}

/** The UTF-8 size of a text, against the ADR limit (8000 bytes). */
function utf8Bytes(text: string | null | undefined): number {
  let bytes = 0;
  const s = asText(text == null ? '' : text);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

// --- Jobs and names ---

const JOB_TEXT: Record<string, string> = { queued: 'Waiting to index', running: 'Indexing…', cancelling: 'Stopping…', succeeded: 'Indexed', failed: 'Indexing failed', cancelled: 'Indexing stopped' };

function jobText(job: Pick<IndexJob, 'state' | 'kind' | 'error'> | null | undefined): string {
  if (!job) return '';
  const base = JOB_TEXT[job.state] || asText(job.state || '');
  if (job.kind === 'refresh' && job.state === 'running') return 'Refreshing…';
  return job.state === 'failed' && job.error ? `${base}: ${job.error}` : base;
}

function jobActive(job: Pick<IndexJob, 'state'> | null | undefined): boolean {
  return !!job && (job.state === 'queued' || job.state === 'running' || job.state === 'cancelling');
}

/** "2026-11-23T11:25:16Z" → a short relative time ("5 min ago"), for status lines. */
function ago(iso: string | null | undefined, now?: number): string {
  const t = Date.parse(String(iso));
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round(((now == null ? Date.now() : now) - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export { adrOutline, utf8Bytes, jobText, jobActive, ago };
