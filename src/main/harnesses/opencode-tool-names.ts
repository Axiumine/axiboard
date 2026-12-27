// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode's tool names and arguments, mapped onto Claude's so the viewer (and
// the phone's tool details) show them without knowing which CLI ran them.
// Sessions imported from 1.x keep their old names (bash, task, list) and
// camelCase paths, so both are accepted.
import { fieldsIn, isList, isObject, present } from '../../common/unknown-values';

type ToolInput = Record<string, unknown>;
type ToolMapper = (input: ToolInput) => [string, unknown];

/** A tool part of a message, as far as it is read here. */
interface ToolPart {
  name?: string;
  state?: { input?: unknown };
}

function pathOf(input: ToolInput): unknown {
  return input.path ?? input.filePath;
}

function defined(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

const TOOL_MAP: Record<string, ToolMapper> = {
  shell: (input) => ['Bash', input],
  bash: (input) => ['Bash', input],
  edit: (input) => [
    'Edit',
    defined({
      file_path: pathOf(input),
      old_string: input.oldString,
      new_string: input.newString,
      replace_all: input.replaceAll,
    }),
  ],
  write: (input) => ['Write', defined({ file_path: pathOf(input), content: input.content })],
  read: (input) => ['Read', defined({ file_path: pathOf(input), offset: input.offset, limit: input.limit })],
  glob: (input) => ['Glob', defined({ pattern: input.pattern, path: input.path })],
  grep: (input) => ['Grep', defined({ pattern: input.pattern, path: input.path, glob: input.include })],
  list: (input) => ['LS', defined({ path: input.path })],
  patch: (input) => ['apply_patch', input.patchText ?? ''],
  apply_patch: (input) => ['apply_patch', input.patchText ?? ''],
  webfetch: (input) => ['WebFetch', defined({ url: input.url, prompt: input.format })],
  websearch: (input) => ['WebSearch', defined({ query: input.query })],
  subagent: (input) => ['Task', defined({ subagent_type: input.agent, description: input.description, prompt: input.prompt })],
  task: (input) => ['Task', defined({ subagent_type: input.agent ?? input.subagent_type, description: input.description, prompt: input.prompt })],
  todowrite: (input) => ['TodoWrite', input],
  question: (input) => [
    'AskUserQuestion',
    {
      ...input,
      questions: isList(input.questions)
        ? input.questions.map((question) => {
            const { multiple, ...q } = fieldsIn(present(question, 'question'));
            return defined({ ...q, multiSelect: multiple });
          })
        : input.questions,
    },
  ],
  skill: (input) => ['Skill', defined({ skill: input.id ?? input.name })],
};

/** A tool part of a message, as Claude Code would name the tool and its arguments. */
export function toolCall(part: ToolPart): { name: string; input: unknown } {
  const raw = part.state?.input;
  const map: ToolMapper | undefined = part.name === undefined ? undefined : TOOL_MAP[part.name];
  if (!map || !isObject(raw)) return { name: part.name || 'tool', input: raw ?? '' };
  const [name, input] = map(raw);
  return { name, input };
}
