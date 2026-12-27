#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Write src/main/genui-guide.generated.json: what the `ui_reference` and `show_ui` tools
// of the axiboard MCP server need from OpenUI's standard library, made once here so
// the main process never loads the React library:
//
//   guide   the OpenUI Lang guide a coding agent reads (syntax, the components' signatures,
//           the actions, examples), from `openuiLibrary.prompt(...)` with a preamble and
//           rules written for a session inside Axiboard
//   schema  the library's JSON Schema, which `createParser` of @openuidev/lang-core checks
//           a `show_ui` source against
//
//   node scripts/build-genui-guide.mjs          write the file (npm run build-genui-guide)
//   node scripts/build-genui-guide.mjs --check  exit 1 when the file is not what the installed
//                                               packages make (test/genui-guide.test.js runs it)
//
// The file is committed. Regenerate it after a change of @openuidev/react-ui, react-lang or
// lang-core in package.json, or of the text below. The library's own examples and rules that
// need a tool provider (Query, Mutation, @Run) or that Axiboard cannot honour are left out, and
// every example here is parsed against the schema before the file is written.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'src', 'main', 'genui-guide.generated.json');

const { openuiLibrary, openuiPromptOptions } = await import('@openuidev/react-ui/genui-lib');
const { createParser } = await import('@openuidev/lang-core');

const versionOf = (/** @type {string} */ name) => {
  /** @type {{ version: string }} */
  const manifest = JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8'));
  return manifest.version;
};

const PREAMBLE = `# Showing a user interface in Axiboard

You are a coding agent running inside Axiboard, a desktop app. Use the \`show_ui\` tool when a table, a chart, a form or a set of choices tells or asks the user something better than text does. Its \`ui\` argument is OpenUI Lang, a declarative UI language, and nothing else: no markdown fences, no prose around it. \`title\` is a short name for the window.

## How Axiboard shows it

- The interface opens for the user in Axiboard, in the chat and in a window. \`show_ui\` returns at once: you do not wait for the user.
- What must reach you uses @ToAssistant("message") on a Button. The message arrives in your session as a new user message. Write it so you can act on it without the interface in front of you: @ToAssistant("Use the step-by-step migration"), not @ToAssistant("B"). The values of a Form are added to the message of its submit button. A Button without an action sends its label.
- Use @OpenUrl only for http or https addresses.
- There is no data source: no Query(), no Mutation(), no @Run, no tools. Put the data in the source. To change what the user sees after they act, call show_ui again.
- Use only the components below, with positional arguments. If \`show_ui\` answers with errors, fix them and call it again.
- A name may be used before its definition. Write \`root = Stack(...)\` first. Every name except root must be reachable from root: the others are dropped, and show_ui reports them.
- Keep it compact: one screen, few components, a decision or a result and not a report. Do not repeat in text what the interface shows.`;

const OWN_EXAMPLES = [
  `Example — Choices that come back to you:

root = Stack([title, note, choices])
title = TextContent("Which migration strategy?", "large-heavy")
note = TextContent("Both keep the existing API. Pick one and I will start.")
choices = Buttons([Button("Big bang", @ToAssistant("Use the big-bang migration"), "primary"), Button("Step by step", @ToAssistant("Use the step-by-step migration"), "secondary")])`,
  `Example — A form whose values come back to you:

root = Stack([title, form])
title = TextContent("Release settings", "large-heavy")
form = Form("release", btns, [versionField, channelField])
versionField = FormControl("Version", Input("version", "1.4.0", "text", { required: true }))
channelField = FormControl("Channel", Select("channel", channelOptions, "Select...", { required: true }))
channelOptions = [SelectItem("stable", "Stable"), SelectItem("beta", "Beta")]
btns = Buttons([Button("Release", @ToAssistant("Release with these settings"), "primary"), Button("Cancel", @ToAssistant("Cancel the release"), "secondary")])`,
];

// A library example is kept when it shows plain layout (a table, a chart); the others use cards the
// agent does not need to see, or an editable table whose edits Axiboard does not keep.
const KEPT_LIBRARY_EXAMPLES = [/^Example 1 /, /^Example 2 /];
const ownerless = /Query|Mutation|@Run|@Reset|\$variables|EditableTable/;

assert(openuiPromptOptions.examples && openuiPromptOptions.additionalRules);
const examples = [...openuiPromptOptions.examples.filter((text) => KEPT_LIBRARY_EXAMPLES.some((re) => re.test(text.trim()))), ...OWN_EXAMPLES];
const additionalRules = [...openuiPromptOptions.additionalRules.filter((rule) => !ownerless.test(rule)), 'Do not use EditableTable: Axiboard keeps no edits. Use Table, or a Form.'];

const schema = openuiLibrary.toJSONSchema();
const parser = createParser(schema);
for (const example of examples) {
  const source = example
    .split('\n')
    .filter((line) => /^[A-Za-z_$][\w$]* = /.test(line))
    .join('\n');
  const { root: node, meta } = parser.parse(source);
  const problems = [...meta.errors.map((e) => e.message), ...meta.unresolved.map((n) => `unresolved ${n}`), ...meta.orphaned.map((n) => `orphaned ${n}`)];
  if (!node || problems.length) {
    console.error(`An example of the guide does not parse:\n${example}\n${problems.join('\n')}`);
    process.exit(1);
  }
}

let guide = openuiLibrary.prompt({ preamble: PREAMBLE, examples, additionalRules });
// The streaming advice is for a model that is read while it writes; the preamble says what matters.
guide = guide.replace(/\n## Hoisting & Streaming \(CRITICAL\)[\s\S]*?(?=\n## )/, '');
// A line of a component's description that is about tools (a Tabs note on Query arguments).
guide = guide
  .split('\n')
  .filter((line) => !/Query|Mutation|@Run/.test(line) || /^- no Query|^- There is no data source/.test(line))
  .join('\n');
guide = guide.replace(/\n{3,}/g, '\n\n').trim() + '\n';

const sources = {
  '@openuidev/react-ui': versionOf('@openuidev/react-ui'),
  '@openuidev/react-lang': versionOf('@openuidev/react-lang'),
  '@openuidev/lang-core': versionOf('@openuidev/lang-core'),
};
// One top-level key to a line, so a change of the guide reads as one line of a diff.
const text = `{\n"sources": ${JSON.stringify(sources)},\n"guide": ${JSON.stringify(guide)},\n"schema": ${JSON.stringify(schema)}\n}\n`;

if (process.argv.includes('--check')) {
  const current = existsSync(output) ? readFileSync(output, 'utf8') : '';
  if (current !== text) {
    console.error(`${output} is not what the installed @openuidev packages make: run npm run build-genui-guide`);
    process.exit(1);
  }
  console.log(`genui guide is current: ${guide.length} characters`);
} else {
  if (!existsSync(output) || readFileSync(output, 'utf8') !== text) writeFileSync(output, text);
  console.log(`Wrote ${output}: guide of ${guide.length} characters`);
}
