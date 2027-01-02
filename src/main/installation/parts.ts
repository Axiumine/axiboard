// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the check of the installation looks at, in the order it is shown. This is the one place that lists it: a new part is
// a PartCheck here (an id, a label and a check that answers with an InstallationFinding), and both apps show it as it comes.
import { agentParts, type AgentDeps } from './agents';
import { hostingParts, type HostingDeps } from './hosting';
import { placeParts, type PlaceDeps } from './places';
import { programParts, type ProgramDeps } from './programs';
import { screenParts, type ScreenDeps } from './screen';
import type { PartCheck } from './service';
import { voiceParts, type VoiceDeps } from './voice';

/** Which of the two apps asks. */
interface AppDeps {
  /** Axiboard Server: it opens no microphone and has no screen, so neither is listed. */
  isServer?: boolean;
}

export type PartsDeps = AgentDeps & HostingDeps & ProgramDeps & VoiceDeps & ScreenDeps & PlaceDeps & AppDeps;

/** The voice and the screen. A server has of them the engine that writes what a paired phone dictates, and Ollama. */
const voiceAndScreenParts = (deps: PartsDeps): PartCheck[] => (deps.isServer ? voiceParts(deps).filter(({ id }) => id !== 'microphone') : [...voiceParts(deps), ...screenParts(deps)]);

export const installationParts = (deps: PartsDeps): PartCheck[] => [...agentParts(deps), ...hostingParts(deps), ...programParts(deps), ...voiceAndScreenParts(deps), ...placeParts(deps)];
