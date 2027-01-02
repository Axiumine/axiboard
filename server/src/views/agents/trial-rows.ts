// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the trials of an agent read: its cases, what the last run found case by case, and each answer of the last
// calibration.
import { calibrationScore, passedOf, TRIAL_CASES_MAX, trialScore, type CalibrationRow, type CalibrationRun, type TrialCase, type TrialExpectation, type TrialOverview, type TrialResult, type TrialRun } from '@axiboard/shared/agent-trials';
import { calibrationOutcome, caseSummary, CHECK_KINDS, RUN_STATES, TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { plainText, type ListRow } from '../../ui/kit';
import { outputText } from '../../ui/plain-text';
import { asWritten } from './skills-model';

export type TrialItem = { readonly id: string; readonly heading: string } | { readonly id: string; readonly one: TrialCase } | { readonly id: string; readonly results: readonly TrialResult[] } | { readonly id: string; readonly answer: CalibrationRow };

function resultItems(run: TrialRun | null): TrialItem[] {
  if (!run?.results.length) return [];
  const cases = [...new Set(run.results.map((result) => result.caseId))];
  const rows = cases.map((id) => ({ id: `result:${id}`, results: run.results.filter((result) => result.caseId === id) }));
  return [{ id: 'results', heading: 'The last run, case by case' }, ...rows];
}

function answerItems(calibration: CalibrationRun | null): TrialItem[] {
  if (!calibration?.rows.length) return [];
  const rows = calibration.rows.map((answer, at) => ({ id: `answer:${at}`, answer }));
  return [{ id: 'answers', heading: 'The answers of the last calibration' }, ...rows];
}

export function trialItems({ cases, run, calibration }: TrialOverview): TrialItem[] {
  const heading = { id: 'cases', heading: `${TRIAL_WORDS.cases} · ${cases.length} of ${TRIAL_CASES_MAX}` };
  return [heading, ...cases.map((one) => ({ id: `case:${one.id}`, one })), ...resultItems(run), ...answerItems(calibration)];
}

const passed = (pass: boolean): string => (pass ? 'passed' : 'failed');

function resultRow(results: readonly TrialResult[]): ListRow {
  const all = results.every((result) => result.pass);
  const detail = results.map((result) => `${result.version}: ${passed(result.pass)}`).join(' · ');
  return {
    title: plainText(
      results
        .map((result) => result.caseName)
        .slice(0, 1)
        .join(''),
    ),
    detail,
    mark: all ? '✓' : '✗',
    tone: all ? 'ok' : 'warning',
  };
}

export function trialRow(item: TrialItem): ListRow {
  if ('heading' in item) return { title: item.heading, tone: 'accent' };
  if ('one' in item) return { title: plainText(item.one.name), detail: caseSummary(item.one), mark: '◇', tone: 'accent' };
  if ('results' in item) return resultRow(item.results);
  return { title: plainText(`${item.answer.subject} · ${calibrationOutcome(item.answer)}`), mark: '·', tone: 'muted' };
}

/** How far the last run is, or what it found. */
export function runWords({ state, done, total, results, cases, labels, error, decided }: TrialRun): string {
  const running = state === 'running' ? `${done} of ${total} sessions` : '';
  const score = state === 'done' ? `${trialScore({ results, cases })} (${labels[0]} passed ${passedOf(results, 'before')}, ${labels[1]} passed ${passedOf(results, 'after')})` : '';
  const said = decided === 'adopted' ? 'Adopted.' : '';
  return plainText([RUN_STATES[state], running, score, error, decided === 'discarded' ? 'Discarded.' : said].filter(Boolean).join(' · '));
}

export function calibrationWords({ state, done, total, rows, error }: CalibrationRun): string {
  if (state === 'running') return `Running · ${done} of ${total} questions`;
  const { found, planted, alarms, clean, unread } = calibrationScore(rows);
  const words = [`Found ${found} of ${planted} planted errors, ${alarms} false alarms on ${clean} clean diffs.`, unread ? `${unread} answers could not be read.` : '', state === 'done' ? '' : 'The calibration did not finish.', error];
  return plainText(words.filter(Boolean).join(' '));
}

/** A line of what must be true, in words; `judge` names the agent that judges. */
function checkWords(expected: TrialExpectation, judge: (reviewerId: string) => string): string {
  const label = CHECK_KINDS.filter((kind) => kind.value === expected.kind)
    .map((kind) => kind.label)
    .join('');
  if (expected.kind === 'command') return `${label}, in at most ${expected.minutes} ${TRIAL_WORDS.minutes}:\n${asWritten(expected.command)}`;
  if (expected.kind === 'review') return `${label}: ${expected.criteria}\n${TRIAL_WORDS.judgedBy}: ${judge(expected.reviewerId)}`;
  const where = expected.file ? ['in', expected.file].join(' ') : 'in the changes and the answer';
  return `${label}: “${expected.text}”, ${where}`;
}

function caseDetail(one: TrialCase, judge: (reviewerId: string) => string): string {
  const checks = one.expectations.map((expected) => checkWords(expected, judge)).join('\n\n');
  return `${TRIAL_WORDS.request}:\n\n${one.request}\n\n${TRIAL_WORDS.commit} ${one.commit}, in ${one.folder}\n\n${TRIAL_WORDS.atTheEnd}:\n\n${checks}`;
}

function resultDetail(results: readonly TrialResult[]): string {
  return results.flatMap((result) => result.checks.map((check) => `**${result.version} · ${passed(check.pass)} · ${check.text}**\n${asWritten(outputText(check.detail))}`)).join('\n\n');
}

function answerDetail({ planted, note }: CalibrationRow): string {
  const where = planted ? `Planted in ${planted.file}:${planted.line}\n\n` : '';
  return `${where}${asWritten(plainText(note || TRIAL_WORDS.noFinding))}`;
}

/** What is read of a row, with its title; null for a heading. */
export function trialDetail(item: TrialItem, judge: (reviewerId: string) => string): { title: string; text: string } | null {
  if ('heading' in item) return null;
  const title = trialRow(item).title;
  if ('one' in item) return { title, text: caseDetail(item.one, judge) };
  return { title, text: 'results' in item ? resultDetail(item.results) : answerDetail(item.answer) };
}
