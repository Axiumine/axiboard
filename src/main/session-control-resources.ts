// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents a session may call, as MCP resources: Claude Code lists a server's resources when the user types `@`, and
// puts the text of the one that is picked beside the message. Codex and OpenCode have no list for them.

import type { MentionAgent } from '../../shared/src/agent-mentions';
import { fieldsOf } from '../common/unknown-values';
import type { Asker } from './merge-queue/session-bridge';
import type { RpcControl, RpcError } from './session-control-mcp-types';

const URI = 'agent://';
const MIME_TYPE = 'text/plain';
/** MCP's own code for a resource that is not there. */
const NOT_FOUND: RpcError = { code: -32002, message: 'Resource not found' };
const METHOD_NOT_FOUND: RpcError = { code: -32601, message: 'Method not found' };

const resourceOf = ({ slug, name, role }: MentionAgent) => ({ uri: `${URI}${slug}`, name, description: role, mimeType: MIME_TYPE });

/** What the session reads of an agent or a squad the user picked: who it is, and how to have it work. Never its instructions, which are for its own sessions. */
const textOf = (picked: MentionAgent): string => (picked.isSquad ? squadText(picked) : agentText(picked));

const squadText = ({ slug, name, role }: MentionAgent): string => [`"${name}" is a squad of agents of the user in Axiboard, and the user names it here. What it is for: ${role}`, `You lead it: call list_agents of the axiboard server with "squad": "${slug}" to get its members and how they work.`].join('\n');

const agentText = ({ slug, name, role }: MentionAgent): string =>
  [`"${name}" is an agent of the user in Axiboard, and the user names it here. What it is for: ${role}`, `Have it work with the tools of the axiboard server: start_session with "agent": "${slug}" for work on files, agent_brief for short work of a subagent of yours, ask_agent for a question.`].join('\n');

/** Whether this server has resources to speak of: the sessions' one does, never that of the apps outside Axiboard. */
export const resourceCapability = (control: RpcControl): { resources?: Record<string, never> } => (control.mentionsFor ? { resources: {} } : {});

/** The answer to a `resources/...` request. */
export async function answerResources(control: RpcControl, { method, params }: { method: unknown; params: unknown }, asker: () => Promise<Asker>): Promise<{ result?: unknown; error?: RpcError }> {
  if (!control.mentionsFor) return { error: METHOD_NOT_FOUND };
  if (method === 'resources/templates/list') return { result: { resourceTemplates: [] } };
  const agents = await control.mentionsFor(await asker());
  if (method === 'resources/list') return { result: { resources: agents.map(resourceOf) } };
  const { uri } = fieldsOf(params);
  const named = agents.find(({ slug }) => `${URI}${slug}` === uri);
  return named ? { result: { contents: [{ uri, mimeType: MIME_TYPE, text: textOf(named) }] } } : { error: NOT_FOUND };
}
