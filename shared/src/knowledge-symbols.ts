// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The symbols of codebase-memory-mcp's answers: its tables as rows of objects,
// each symbol with its short name, its lines and its risk (part of
// knowledge-model.ts). No DOM, no Node.
import type { Ambiguity, KnowledgeSymbol, Risk } from './knowledge-types';

// CBM answers are untyped JSON: a non-object has no fields, a non-list no items, and a text field is read as String() gives it.
type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null;
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const asRecord = (value: unknown): Raw => (isRecord(value) ? value : {});
const asList = (value: unknown): unknown[] => (isList(value) ? value : []);
const asText = (value: unknown): string => String(value);
const textOrNull = (value: unknown): string | null => (value ? asText(value) : null);

const RISKS: readonly Risk[] = Object.freeze(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
// On the app's dark surfaces; the text beside each mark says the level too.
const RISK_COLORS: Readonly<Record<Risk | 'NONE', string>> = Object.freeze({ CRITICAL: '#e05070', HIGH: '#f0a050', MEDIUM: '#c9b458', LOW: '#6f9bd1', NONE: '#8a8aa0' });

// --- Tables and symbols ---

/** The last part of a qualified name, without the quotes CBM puts around names with dots or dashes. */
function shortName(qn: unknown): string {
  const text = asText(qn == null ? '' : qn);
  if (text.endsWith("'")) {
    const open = text.lastIndexOf("'", text.length - 2);
    if (open >= 0) return text.slice(open + 1, -1);
  }
  const dot = text.lastIndexOf('.');
  return dot >= 0 ? text.slice(dot + 1) : text;
}

/** "12-40" → { start: 12, end: 40 }. */
function parseLines(value: unknown): { start: number; end: number } | null {
  if (typeof value === 'number') return { start: value, end: value };
  const parts = asText(value == null ? '' : value)
    .trim()
    .split('-')
    .map((part) => part.trim());
  if (parts.length > 2 || !parts.every((part) => /^\d+$/.test(part))) return null;
  return { start: Number(parts[0]), end: Number(parts.at(-1)) };
}

function rowObject(cols: string[], row: unknown): Raw {
  const out: Raw = {};
  if (isList(row))
    cols.forEach((col, i) => {
      out[col] = row[i];
    });
  else if (isRecord(row)) Object.assign(out, row);
  return out;
}

/** A row of a grouped table: qn and file come from its group. */
function groupedRow(cols: string[], row: unknown, group: Raw): Raw {
  const prefix = typeof group.qn_prefix === 'string' ? group.qn_prefix : '';
  const obj = rowObject(cols, row);
  if (obj.qn == null && obj.name != null) obj.qn = prefix ? `${prefix}.${asText(obj.name)}` : asText(obj.name);
  if (obj.file == null && group.file != null) obj.file = group.file;
  return obj;
}

/** A CBM table as rows of objects; grouped tables get qn and file from their group. */
function tableRows(table: unknown): Raw[] {
  if (!isRecord(table)) return [];
  const cols = (isList(table.cols) ? table.cols : asList(table.columns)).map(String);
  if (isList(table.groups)) return table.groups.map(asRecord).flatMap((group) => asList(group.rows).map((row) => groupedRow(cols, row, group)));
  return asList(table.rows).map((row) => rowObject(cols, row));
}

const SYMBOL_EXTRAS = ['rank', 'in', 'out', 'fan_in', 'hop', 'risk', 'strategy', 'confidence', 'matches', 'matches_omitted'];

/** The first of the two that is there, as text; null when neither is. */
function presentText(first: unknown, second?: unknown): string | null {
  const value = first ?? second;
  return value == null ? null : asText(value);
}

/** The lines of a symbol: its `lines`, else its start and end. */
function symbolLines(o: Raw): { start: number; end: number } | null {
  return parseLines(o.lines) || (o.start_line != null ? { start: Number(o.start_line), end: Number(o.end_line || o.start_line) } : null);
}

/** One symbol of any table: { qn, name, label, file, start, end, … }. */
function symbol(obj: unknown): KnowledgeSymbol {
  const o = asRecord(obj);
  const qn = presentText(o.qn, o.qualified_name) ?? '';
  const lines = symbolLines(o);
  const out: KnowledgeSymbol = {
    qn,
    name: shortName(o.name ?? qn),
    label: presentText(o.label),
    file: presentText(o.file, o.file_path),
    start: lines ? lines.start : null,
    end: lines ? lines.end : null,
  };
  for (const key of SYMBOL_EXTRAS) if (o[key] !== undefined) Object.assign(out, { [key]: o[key] });
  if (out.risk != null) out.risk = riskOf(out.risk);
  return out;
}

/** CBM could not tell which symbol was meant: { message, suggestions } or null. */
function ambiguity(result: unknown): Ambiguity | null {
  const r = asRecord(result);
  if (r.status !== 'ambiguous') return null;
  return {
    message: asText(r.message || 'More than one symbol has this name.'),
    suggestions: asList(r.suggestions).map(symbol),
  };
}

// --- Risk ---

function riskOf(value: unknown): Risk | null {
  const v = asText(value == null ? '' : value).toUpperCase();
  return RISKS.find((risk) => risk === v) || null;
}

function riskColor(value: unknown): string {
  return RISK_COLORS[riskOf(value) || 'NONE'];
}

export { isRecord, isList, asRecord, asList, asText, textOrNull, RISKS, RISK_COLORS, shortName, parseLines, tableRows, symbol, ambiguity, riskOf, riskColor };
export type { Raw };
