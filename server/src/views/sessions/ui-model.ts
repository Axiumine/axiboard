// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A shown interface from its source to the lines of the terminal, and what an act on it sends. The source is OpenUI Lang,
// read by the same parser and evaluator the desktop draws it with, and a press does what OpenUI's does there.
import { actionToMessage, actionUrl } from '@axiboard/shared/genui-actions';
import { isList } from '@axiboard/shared/is-record';
import { builtInValidators, createLibrary, createParser, evaluate, evaluateRoot, isElementNode, parseStructuredRules, validate, type ActionPlan, type ActionStep, type ElementNode, type ParseResult } from '@openuidev/lang-core';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { genUiSchema } from '../../link/genui-schema';
import { container, TELLING_DRAWERS } from './ui-draw';
import { FORM_DRAWERS } from './ui-forms';
import { add, deeper, list, nodes, str, valueOf, type Button, type Drawer, type Drawing, type Field, type UiLine, type UiState } from './ui-types';

const parser = createParser(genUiSchema);
const LIBRARY = createLibrary({ components: [] });

const tabs: Drawer = (node, draw) => {
  const items = nodes(node.props['items']);
  const group = str(node.componentId) || str(draw.lines.length);
  const first = items
    .slice(0, 1)
    .map((item) => str(item.props['value']))
    .join('');
  const chosen = draw.state.picked[group] ?? first;
  for (const item of items) {
    const value = str(item.props['value']);
    add(draw, `${value === chosen ? '●' : '○'} ${str(item.props['trigger'])}`, { tone: 'accent', control: { kind: 'pick', group, value } });
  }
  for (const item of items) if (str(item.props['value']) === chosen) draw.walk(item.props['content'], deeper(draw));
};

const accordion: Drawer = (node, draw) => {
  for (const item of nodes(node.props['items'])) {
    const group = `${str(node.componentId)}:${str(item.props['value'])}`;
    const open = draw.state.picked[group] === 'open';
    add(draw, `${open ? '▾' : '▸'} ${str(item.props['trigger'])}`, { tone: 'accent', control: { kind: 'pick', group, value: open ? '' : 'open' } });
    if (open) draw.walk(item.props['content'], deeper(draw));
  }
};

/** Close sets the $variable that opens it; one that no variable holds is shut as a section is. */
const modal: Drawer = ({ props, componentId }, draw) => {
  const group = `${str(componentId)}:shut`;
  if (!props['open'] || draw.state.picked[group] === 'shut') return;
  add(draw, str(props['title']), { tone: 'accent' });
  draw.walk(props['children'], deeper(draw));
  const variable = str(props['binding']);
  add(deeper(draw), '[ Close ]', { tone: 'accent', control: variable ? { kind: 'close', variable } : { kind: 'pick', group, value: 'shut' } });
};

const DRAWERS: ReadonlyMap<string, Drawer> = new Map<string, Drawer>([...TELLING_DRAWERS, ...FORM_DRAWERS, ['Tabs', tabs], ['Accordion', accordion], ['Modal', modal]]);

function walk(value: unknown, draw: Drawing): void {
  if (isList(value)) {
    for (const one of value) walk(one, draw);
  } else if (isElementNode(value)) (DRAWERS.get(value.typeName) ?? container)(value, draw);
  else if (str(value)) add(draw, str(value));
}

export interface Parsed {
  /** Null when there is nothing that can be shown. */
  readonly result: ParseResult | null;
  readonly problems: readonly string[];
}

export function parseUi(source: string): Parsed {
  const result = parser.parse(source);
  const problems = result.meta.errors.map(({ message }) => message);
  if (result.root || result.rootExpression) return { result, problems };
  return { result: null, problems: problems.length ? problems : ['There is nothing to show in it.'] };
}

const contextOf = (vars: Readonly<Record<string, unknown>>) => ({ getState: (name: string): unknown => vars[name], resolveRef: (): unknown => null });

function bound(value: unknown): unknown {
  if (isList(value)) return value.map(bound);
  return isElementNode(value) ? boundNode(value) : value;
}

/** The evaluator gives a field its value, not the $variable it came from: the name is kept beside it. */
function boundNode(node: ElementNode): ElementNode {
  const props: Record<string, unknown> = Object.fromEntries(Object.entries(node.props).map(([name, value]) => [name, bound(value)]));
  for (const name of ['value', 'open']) {
    const { k, n } = fieldsOf(node.props[name]);
    if (k === 'StateRef') props['binding'] = n;
  }
  return { ...node, props };
}

export interface Drawn {
  readonly lines: readonly UiLine[];
  readonly fields: readonly Field[];
}

export function drawUi(result: ParseResult, state: UiState): Drawn {
  const root = result.root && boundNode(result.root);
  const tree = evaluateRoot({ ...result, root }, { ctx: contextOf(state.vars), library: LIBRARY, store: null });
  const draw: Drawing = { state, lines: [], fields: [], walk, form: '', indent: 0 };
  walk(tree, draw);
  return draw;
}

export interface Pressed {
  /** The message for the session. */
  readonly send: string | null;
  /** The address to open. */
  readonly open: string | null;
  readonly vars: Readonly<Record<string, unknown>>;
  /** Why the form is not sent. */
  readonly refused: string | null;
}

interface Acting {
  send: string | null;
  open: string | null;
  readonly vars: Record<string, unknown>;
}

export interface Shown extends Drawn {
  readonly state: UiState;
  /** The $variables as the source declares them. */
  readonly declarations: Readonly<Record<string, unknown>>;
}

/** The form's values as OpenUI hands them to an action: of its form, or, outside one, all it holds. */
function payload({ fields, state }: Shown, vars: Readonly<Record<string, unknown>>, form: string): Record<string, unknown> {
  const forms = new Map<string, Record<string, unknown>>(form ? [[form, {}]] : []);
  const loose: Record<string, unknown> = {};
  for (const field of fields) {
    const value = valueOf(state, field);
    if (value === undefined) continue;
    const entry = { value, componentType: field.component };
    if (field.form) forms.set(field.form, { ...forms.get(field.form), [field.name]: entry });
    else loose[field.name] = entry;
  }
  if (form) return Object.fromEntries([...forms].filter(([name]) => name === form));
  return { ...vars, ...Object.fromEntries(forms), ...loose };
}

/** The first rule of the form that a value breaks. A pattern of the agent's is not run: it could take for ever. */
function refusalOf({ fields, state }: Shown, form: string): string | null {
  for (const field of fields.filter((one) => one.form === form)) {
    const value = valueOf(state, field);
    const rules = parseStructuredRules(field.rules).filter((rule) => rule.type !== 'pattern' && Object.hasOwn(builtInValidators, rule.type));
    const error = validate(field.kind === 'slider' ? list(value)[0] : value, rules);
    if (error) return `${field.label}: ${error}`;
  }
  return null;
}

function runStep(step: ActionStep, acting: Acting, { shown, form }: { shown: Shown; form: string }): void {
  if (step.type === 'continue_conversation') {
    const params = step.context === undefined ? {} : { context: step.context };
    acting.send = actionToMessage({ type: step.type, humanFriendlyMessage: step.message, params, formState: payload(shown, acting.vars, form) });
  } else if (step.type === 'open_url') acting.open = actionUrl({ type: step.type, params: { url: step.url } }, (text) => new URL(text));
  else if (step.type === 'set') acting.vars[step.target] = evaluate(step.valueAST, contextOf(acting.vars));
  else if (step.type === 'reset') for (const target of step.targets) acting.vars[target] = shown.declarations[target];
}

const isPlan = (action: unknown): action is ActionPlan => Array.isArray(fieldsOf(action)['steps']);

/** What a press does: a button with no action sends its label. */
export function press({ action, form, primary, label }: Button, shown: Shown): Pressed {
  const plan = isPlan(action) ? action : null;
  const speaks = !plan || plan.steps.some((step) => step.type === 'continue_conversation');
  const refused = form && primary && speaks ? refusalOf(shown, form) : null;
  const acting: Acting = { send: null, open: null, vars: { ...shown.state.vars } };
  if (refused !== null) return { ...acting, refused };
  if (plan) for (const step of plan.steps) runStep(step, acting, { shown, form });
  else acting.send = actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: label, formState: payload(shown, acting.vars, form) });
  return { ...acting, refused };
}
