// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents' channels of the computer. A phone only reads the agents (the remote API): here, on the user's computer,
// they are made, changed and approved as in the window, through the same handlers (src/main/agents/*ipc*.ts).
import type { AgentAskApi, AgentKnowledgeApi, AgentStartApi, AgentsApi } from '../../../src/common/ipc/agents-api';
import type { AgentCatalogApi } from '../../../src/common/ipc/agents-catalog-api';

export interface AgentComputerMethods {
  'get-agent-profiles': AgentsApi['getAgentProfiles'];
  'get-agent-profile': AgentsApi['getAgentProfile'];
  'create-agent-profile': AgentsApi['createAgentProfile'];
  'update-agent-profile': AgentsApi['updateAgentProfile'];
  'approve-agent-profile': AgentsApi['approveAgentProfile'];
  'duplicate-agent-profile': AgentsApi['duplicateAgentProfile'];
  'set-agent-profile-status': AgentsApi['setAgentProfileStatus'];
  'move-agent-profile': AgentsApi['moveAgentProfile'];
  'reset-agent-profile': AgentsApi['resetAgentProfile'];
  'delete-agent-profile': AgentsApi['deleteAgentProfile'];
  'get-agent-revisions': AgentsApi['getAgentRevisions'];
  'restore-agent-revision': AgentsApi['restoreAgentRevision'];
  'get-agent-sessions': AgentsApi['getAgentSessions'];
  'get-agent-templates': AgentsApi['getAgentTemplates'];
  'get-agent-defaults': AgentsApi['getAgentDefaults'];
  'set-agent-default': AgentsApi['setAgentDefault'];
  'get-agent-tool-sets': AgentsApi['getAgentToolSets'];
  'get-agent-context': AgentStartApi['getAgentContext'];
  'check-agent-start': AgentStartApi['checkAgentStart'];
  'get-agent-memory': AgentKnowledgeApi['getAgentMemory'];
  'add-agent-memory': AgentKnowledgeApi['addAgentMemory'];
  'change-agent-memory': AgentKnowledgeApi['changeAgentMemory'];
  'decide-agent-memory': AgentKnowledgeApi['decideAgentMemory'];
  'remove-agent-memory': AgentKnowledgeApi['removeAgentMemory'];
  'get-agent-skills': AgentKnowledgeApi['getAgentSkills'];
  'save-agent-skill': AgentKnowledgeApi['saveAgentSkill'];
  'decide-agent-skill': AgentKnowledgeApi['decideAgentSkill'];
  'set-agent-skill-on': AgentKnowledgeApi['setAgentSkillOn'];
  'remove-agent-skill': AgentKnowledgeApi['removeAgentSkill'];
  'get-agent-skill-file': AgentCatalogApi['getAgentSkillFile'];
  'get-importable-skills': AgentKnowledgeApi['getImportableSkills'];
  'import-agent-skills': AgentKnowledgeApi['importAgentSkills'];
  'get-agent-actions': AgentKnowledgeApi['getAgentActions'];
  'save-agent-action': AgentKnowledgeApi['saveAgentAction'];
  'remove-agent-action': AgentKnowledgeApi['removeAgentAction'];
  'move-agent-action': AgentKnowledgeApi['moveAgentAction'];
  'preview-agent-ask': AgentAskApi['previewAgentAsk'];
  'prepare-agent-ask': AgentAskApi['prepareAgentAsk'];
}

/** The same names, as a list that can be asked while the program runs: the compiler keeps the two in step. */
export const AGENT_COMPUTER: Record<keyof AgentComputerMethods, true> = {
  'get-agent-profiles': true,
  'get-agent-profile': true,
  'create-agent-profile': true,
  'update-agent-profile': true,
  'approve-agent-profile': true,
  'duplicate-agent-profile': true,
  'set-agent-profile-status': true,
  'move-agent-profile': true,
  'reset-agent-profile': true,
  'delete-agent-profile': true,
  'get-agent-revisions': true,
  'restore-agent-revision': true,
  'get-agent-sessions': true,
  'get-agent-templates': true,
  'get-agent-defaults': true,
  'set-agent-default': true,
  'get-agent-tool-sets': true,
  'get-agent-context': true,
  'check-agent-start': true,
  'get-agent-memory': true,
  'add-agent-memory': true,
  'change-agent-memory': true,
  'decide-agent-memory': true,
  'remove-agent-memory': true,
  'get-agent-skills': true,
  'save-agent-skill': true,
  'decide-agent-skill': true,
  'set-agent-skill-on': true,
  'remove-agent-skill': true,
  'get-agent-skill-file': true,
  'get-importable-skills': true,
  'import-agent-skills': true,
  'get-agent-actions': true,
  'save-agent-action': true,
  'remove-agent-action': true,
  'move-agent-action': true,
  'preview-agent-ask': true,
  'prepare-agent-ask': true,
};
