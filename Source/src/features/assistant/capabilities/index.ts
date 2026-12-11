// The agent's tools. Each domain module lists its capabilities; coverage.ts maps every
// user-facing feature to one of them (see docs/assistant.md).
import type { AssistantSettings, ToolSpec } from '../../../services/desktop/assistant';
import { audioCapabilities } from './audio';
import { captionCapabilities } from './captions';
import { conversationCapabilities } from './conversation';
import { editingCapabilities } from './editing';
import { fileCapabilities } from './files';
import { footageCapabilities } from './footage';
import { libraryCapabilities } from './library';
import { mediaCapabilities } from './media';
import { projectCapabilities } from './project';
import { settingsCapabilities } from './settings';
import type { Capability } from './types';

export const capabilities: Capability[] = [
  ...projectCapabilities,
  ...editingCapabilities,
  ...libraryCapabilities,
  ...mediaCapabilities,
  ...audioCapabilities,
  ...captionCapabilities,
  ...fileCapabilities,
  ...settingsCapabilities,
  ...footageCapabilities,
  ...conversationCapabilities,
];

/** The capabilities this user's settings allow. */
export function availableCapabilities(settings: Pick<AssistantSettings, 'allowFootage'>) {
  return capabilities.filter((capability) => !capability.footage || settings.allowFootage);
}

export function findCapability(name: string) {
  return capabilities.find((capability) => capability.name === name);
}

/** Tool definitions sent to the provider, in a stable order so prompts cache well. */
export function toolSpecs(settings: Pick<AssistantSettings, 'allowFootage'>): ToolSpec[] {
  return availableCapabilities(settings).map(({ name, description, schema }) => ({
    name,
    description,
    schema,
  }));
}

export type { AgentContext, Capability, ToolOutput } from './types';
export { ToolError } from './types';
