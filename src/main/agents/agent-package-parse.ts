// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's folder (agent-package-read.ts) as a plan of an import. Only the settings a package has are taken: whatever
// else agent.json says, permissions and tools too, is told and left. Pure.

import { AGENT_ACTION_PROMPT_MAX, AGENT_MEMORY_TEXT_MAX, AGENT_PROPOSALS_MAX, type AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { AGENT_CLIS } from '../../../shared/src/agent-profile';
import { isList, isRecord } from '../../../shared/src/is-record';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import { readFrontmatter } from '../claude-local-commands';
import { Refusal } from '../session-control-messages';
import { PACKAGE_FORMAT, PACKAGE_VERSION } from './agent-package';
import { cleaned, cleanedSkill, runsWith, setting, type ImportPlan, type Runners } from './agent-package-plan';
import type { PackageFolder } from './agent-package-read';
import { WHOLE_VERSION } from './agent-package-whole';
import { catalogTextsIn, parseWhole, type WholeAgent, type WholeMemory } from './agent-package-whole-parse';
import { readSkillWords, type SkillWords } from './agent-skills';
import type { AgentCatalog } from './catalog';
import { manyLines, oneLine, textOf } from './knowledge-text';

/** What a complete export has beside; what it says is checked in agent-package-whole-parse.ts. */
const TAKEN_WHOLE = ['permissions', 'toolGroups', 'callable', 'proposes', 'status', 'approved', 'catalogId', 'firstUsedAt', 'createdAt', 'revision', 'skills'];
const TAKEN = new Set(['format', 'version', 'name', 'role', 'cli', 'model', 'effort', 'icon', 'color', 'actions', 'textsFrom']);
const KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];
const ACTION_NAME_MAX = 60;
const MOST_ACTIONS = 50;
const CATALOG_ID_MAX = 100;

export function manifestOf(text: string): Record<string, unknown> {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    throw new Refusal('agent.json is not valid JSON.');
  }
  if (!isRecord(read) || isList(read) || read.format !== PACKAGE_FORMAT) throw new Refusal('This is not the format of an Axiboard agent.');
  const { version } = read;
  if (typeof version === 'number' && version > WHOLE_VERSION) throw new Refusal('This agent was exported by a newer Axiboard. Update Axiboard to import it.');
  if (version !== PACKAGE_VERSION && version !== WHOLE_VERSION) throw new Refusal('This version of the format is not known.');
  return read;
}

function actionOf(value: unknown, notes: string[]): ImportPlan['actions'][number] {
  const { name, prompt, opens } = fieldsOf(value);
  const read = textOf(name, 'name of an action', { max: ACTION_NAME_MAX, clean: (text) => cleaned('the name of an action', oneLine(text), notes) });
  // Masked before it is measured: a mask can be longer than what it hides, and the store would refuse it halfway.
  const clean = (text: string): string => cleaned(`the action "${read}"`, manyLines(text), notes);
  return {
    name: read,
    prompt: textOf(prompt, 'prompt of an action', { max: AGENT_ACTION_PROMPT_MAX, clean }),
    opens: opens === 'session' ? 'session' : 'ask',
  };
}

function actionsOf(value: unknown, notes: string[]): ImportPlan['actions'] {
  if (value === undefined) return [];
  if (!isList(value) || value.length > MOST_ACTIONS) throw new Refusal(`The actions of agent.json are not a list of ${MOST_ACTIONS} at most.`);
  return value.map((action: unknown) => actionOf(action, notes));
}

export function skillOf({ name, text, files }: PackageFolder['skills'][number], notes: string[]): SkillWords {
  const { data, body } = readFrontmatter(text, { lenient: true });
  const file = `skills/${name}/SKILL.md`;
  if (typeof data.name === 'string' && data.name !== name) notes.push(`${file} names itself differently: the name of its folder is used.`);
  const description = typeof data.description === 'string' ? cleanedSkill(file, data.description, notes) : '';
  try {
    const own = files.map((one) => ({ path: one.path, text: cleanedSkill(`skills/${name}/${one.path}`, one.text, notes) }));
    return readSkillWords({ name, description, body: cleanedSkill(file, body.trim(), notes), ...(own.length > 0 && { files: own }) });
  } catch (err) {
    throw new Refusal(`${file}: ${messageOf(err)}`);
  }
}

/** The entries of memory.md, one a line that starts with a dash; what cannot be one is told. */
function memoryOf(text: string | null, notes: string[]): ImportPlan['memory'] {
  const lines = (text ?? '').split('\n').filter((line) => line.startsWith('- '));
  const entries = lines.flatMap((line) => {
    const rest = line.slice(2);
    const kind = KINDS.find((one) => rest.startsWith(`[${one}] `));
    const words = oneLine(cleaned('memory.md', kind ? rest.slice(kind.length + 3) : rest, notes));
    return words && words.length <= AGENT_MEMORY_TEXT_MAX ? [{ text: words, kind: kind ?? 'fact' }] : [];
  });
  if (entries.length < lines.length) notes.push(`Memories that are empty or longer than ${AGENT_MEMORY_TEXT_MAX} characters are left out: ${lines.length - entries.length}.`);
  if (entries.length > AGENT_PROPOSALS_MAX) notes.push(`An agent can have ${AGENT_PROPOSALS_MAX} proposals waiting: memories left out: ${entries.length - AGENT_PROPOSALS_MAX}.`);
  return entries.slice(0, AGENT_PROPOSALS_MAX);
}

/** A setting of agent.json that is not a text is left as it is, for its check to refuse. */
const cleanedText = (value: unknown, notes: string[]): unknown => (typeof value === 'string' ? cleaned('agent.json', value, notes) : value);

function draftOf(manifest: Record<string, unknown>, instructions: string, runners: Runners, notes: string[]): ImportPlan['draft'] {
  const cli = AGENT_CLIS.find((one) => one === manifest.cli) ?? null;
  const runs = runsWith({ cli, model: setting('model', manifest.model ?? ''), effort: setting('effort', manifest.effort ?? '') }, runners);
  notes.push(...runs.notes);
  return {
    name: setting('name', cleanedText(manifest.name, notes)),
    role: setting('role', cleanedText(manifest.role ?? '', notes)),
    instructions: setting('instructions', instructions),
    ...{ cli: runs.cli, model: runs.model, effort: runs.effort },
    ...(manifest.icon !== undefined && { icon: setting('icon', manifest.icon) }),
    ...(manifest.color !== undefined && { color: setting('color', manifest.color) }),
  };
}

/** What waits for a yes when the agent does not come back as it was: what it had in use, and what was new and waited. */
const isWorthAsking = ({ stale, replaces }: WholeMemory): boolean => !stale && replaces === null;

/** The rest, which only an agent that comes back as it was takes: said, as the files that are shown have it. */
function onlyAsItWas({ memory, skills }: WholeAgent): string[] {
  const memories = memory.filter((entry) => !isWorthAsking(entry)).length;
  const changes = skills.filter(({ words, waiting }) => words && waiting).length;
  const left = [...(memories ? [`memories out of date, or that wait to change another: ${memories}`] : []), ...(changes ? [`changes of skills that wait: ${changes}`] : [])];
  return left.length ? [`Only an agent brought back as it was takes these: ${left.join('; ')}.`] : [];
}

/** `shippedOf`: the texts of an agent and of skills of the catalog, as this app has them (catalog.ts). */
export function parsePackage(folder: PackageFolder, runners: Runners, shippedOf: AgentCatalog['texts']): ImportPlan {
  const manifest = manifestOf(folder.manifest);
  const notes: string[] = [];
  const isWhole = manifest.version === WHOLE_VERSION;
  const extra = Object.keys(manifest).filter((key) => !TAKEN.has(key) && !(isWhole && TAKEN_WHOLE.includes(key)));
  if (extra.length) notes.push(`Not imported from agent.json: ${extra.map((key) => oneLine(key)).join(', ')}.`);
  if (folder.ignored.length) notes.push(`Files that are not read: ${folder.ignored.join(', ')}.`);
  const textsFrom = typeof manifest.textsFrom === 'string' ? oneLine(manifest.textsFrom).slice(0, CATALOG_ID_MAX) || null : null;
  const shipped = new Set([...shippedOf(textsFrom, []), ...catalogTextsIn(folder.history)]);
  const draft = draftOf(manifest, cleaned('INSTRUCTIONS.md', folder.instructions.trimEnd(), notes, shipped), runners, notes);
  const actions = actionsOf(manifest.actions, notes);
  const skills = folder.skills.map((skill) => skillOf(skill, notes));
  if (!isWhole) return { draft, actions, skills, memory: memoryOf(folder.memory, notes), whole: null, textsFrom, notes };
  const whole = parseWhole(manifest, folder, { skills, notes, shipped });
  notes.push(...onlyAsItWas(whole));
  // What it had in use, else what waited.
  const asked = whole.skills.flatMap(({ words, waiting }) => [words, waiting].filter((one) => one !== null).slice(0, 1));
  return { draft, actions, skills: asked, memory: whole.memory.filter(isWorthAsking), whole, textsFrom, notes };
}
