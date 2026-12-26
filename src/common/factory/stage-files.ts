// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Markdown file each stage leaves in the job's folder, written from the
// structured answer of the stage. The first line is the verdict, for a program
// to read; then the other header lines, a blank line, "## Summary" and the sections.
// What the agents wrote goes in as it is: it is Markdown to show, never run.
import type {
  AcceptanceCriterion,
  ApproveOutput,
  BuildOutput,
  GateReport,
  IntakeOutput,
  ReviewOutput,
  SpecOutput,
} from './outputs';
import type { WorkItem } from './types';

const NONE = 'None.';

/** A header line value is one line. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function bullets(items: readonly string[]): string {
  return items.length === 0 ? NONE : items.map((item) => `- ${item}`).join('\n');
}

/** An item without the list number it was written with ("1. Add a button"): the list gives it its own. */
function unnumbered(item: string): string {
  return item.replace(/^\s*\d{1,2}[.)]\s+/, '');
}

function numbered(items: readonly string[]): string {
  return items.length === 0 ? NONE : items.map((item, index) => `${index + 1}. ${unnumbered(item)}`).join('\n');
}

function section(title: string, body: string): string {
  return `## ${title}\n\n${body.trim() === '' ? NONE : body}`;
}

function itemLines(item: WorkItem): string[] {
  const lines = [`ITEM: ${oneLine(item.title)}`];
  if (item.url !== undefined) lines.push(`URL: ${oneLine(item.url)}`);
  return lines;
}

/** The file: header lines, a blank line, then the sections, each after a blank line. */
function document(
  header: readonly string[],
  summary: readonly string[],
  sections: readonly string[],
): string {
  return `${header.join('\n')}\n\n${[section('Summary', bullets(summary)), ...sections].join('\n\n')}\n`;
}

function checklist(items: readonly { criterion: string; met: boolean; detail: string }[]): string {
  return items.length === 0
    ? NONE
    : items.map((item) => `- [${item.met ? 'x' : ' '}] ${item.criterion}\n  ${item.detail}`).join('\n');
}

function criteria(items: readonly AcceptanceCriterion[]): string {
  return items.length === 0
    ? NONE
    : items
        .map((item, index) => `${index + 1}. ${unnumbered(item.criterion)}\n   How to check: ${item.verify}`)
        .join('\n');
}

/** intake.md: whether to build, how risky it is and what is in scope. */
function intakeFile(out: IntakeOutput, item: WorkItem): string {
  const header = [
    `DECISION: ${out.decision}`,
    `RISK: ${out.risk}`,
    `SURFACES: ${out.surfaces.length === 0 ? 'none' : out.surfaces.join(', ')}`,
    `RESCOPED: ${out.rescoped ? 'yes' : 'no'}`,
    ...itemLines(item),
  ];
  return document(header, out.summary, [
    section('Scope', out.scope),
    section('Why', out.why),
    section('Questions', numbered(out.questions)),
  ]);
}

/** spec.md: what to build and how to check it. */
function specFile(out: SpecOutput, item: WorkItem): string {
  const header = ['STATUS: READY', `TITLE: ${oneLine(out.title)}`, ...itemLines(item)];
  return document(header, out.summary, [
    section('Context', out.context),
    section('Requirements', numbered(out.requirements)),
    section('Acceptance criteria', criteria(out.acceptance)),
    section('Out of scope', bullets(out.outOfScope)),
    section('Assumptions', bullets(out.assumptions)),
  ]);
}

/** The build of one round: what changed, what was met, what was run. */
function buildFile(out: BuildOutput, round: number): string {
  const acceptance = out.acceptance.map((a) => ({ ...a, detail: `Evidence: ${a.evidence}` }));
  const sections = [
    section('Changes', bullets(out.changes)),
    section('Acceptance criteria', checklist(acceptance)),
    section('Validation', bullets(out.validation)),
  ];
  if (out.status === 'BLOCKED') sections.push(section('Blocked', out.blocked));
  sections.push(`## Log\n\n### Round ${round}\n\n${out.log}`);
  return document([`STATUS: ${out.status}`], out.summary, sections);
}

/** One reviewer's verdict and findings; `role` is a reviewer, or the engine's own name for what it asks the builder to put right. */
function reviewFile(role: string, out: ReviewOutput): string {
  const findings = out.findings.map(
    (finding) => `${finding.where}: ${finding.problem}\n   Fix: ${finding.fix}`,
  );
  return document([`VERDICT: ${out.verdict}`, `ROLE: ${role}`], out.summary, [
    section('Findings', numbered(findings)),
    section('Notes', bullets(out.notes)),
  ]);
}

/** decision.md: the approver's answer, APPROVE or ESCALATE. */
function decisionFile(out: ApproveOutput): string {
  const header = out.kind === 'none' ? [out.decision] : [out.decision, `KIND: ${out.kind}`];
  const acceptance = out.acceptance.map((a) => ({ ...a, detail: `How: ${a.how}` }));
  return document(header, out.summary, [
    section('Why', out.why),
    section('Acceptance criteria', checklist(acceptance)),
    section('For the person', out.forHuman),
  ]);
}

/** The shortest run of backticks that cannot end a code block holding `text`. */
function fenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  return '`'.repeat(Math.max(3, longest + 1));
}

/** What the rules, not the check command, held against a branch whose checks passed. */
function ruleBreaks(report: GateReport): string[] {
  return [
    ...(report.protected.length > 0 ? [`the branch changed protected paths: ${report.protected.join(', ')}`] : []),
    ...(report.scriptsChanged ? ['the branch changed the scripts of package.json'] : []),
  ];
}

/** The summary of checks.md: a failing command, or checks that passed on a branch the rules turned down. */
function checksSummary(report: GateReport): string[] {
  const ran = `in ${report.seconds} seconds`;
  if (report.pass) return [`The checks passed (exit code ${report.exitCode}) ${ran}.`];
  const breaks = ruleBreaks(report);
  if (report.exitCode === 0 && breaks.length > 0) return [`The checks passed, but ${breaks.join(', and ')}.`, `The checks ran ${ran} (exit code 0).`];
  const summary = [`The checks failed (exit code ${report.exitCode}) ${ran}.`];
  if (report.protected.length > 0) summary.push('The branch changed protected paths.');
  if (report.scriptsChanged) summary.push('The branch changed the scripts of package.json.');
  return summary;
}

/** checks.md: the engine's own report of the check command on a commit. */
function checksFile(report: GateReport, round: number): string {
  const header = [
    `GATE: ${report.pass ? 'PASS' : 'FAIL'}`,
    `ROUND: ${round}`,
    `COMMIT: ${report.commit}`,
    `EXIT: ${report.exitCode}`,
    `SECONDS: ${report.seconds}`,
  ];
  const summary = checksSummary(report);
  const fence = fenceFor(report.logTail);
  return document(header, summary, [
    section('Protected paths', bullets(report.protected)),
    section('Output', `${fence}\n${report.logTail}\n${fence}`),
  ]);
}

export { intakeFile, specFile, buildFile, reviewFile, decisionFile, checksFile };
