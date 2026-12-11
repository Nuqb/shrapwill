// What outside AI apps (Claude, Codex, Cursor and others connected over MCP) are told about
// Shrapwill: the same tools as the built-in agent, standing instructions and the manual.
// The app writes it to a file that shrapwill-mcp.exe serves, so it always matches this build.
import type { AssistantSettings } from '../../../services/desktop/assistant';
import { availableCapabilities } from '../capabilities';
import type { Capability } from '../capabilities/types';
import { manualIndex, manualTopics } from '../manual';

export type CatalogTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
};

export type CatalogResource = {
  uri: string;
  name: string;
  title: string;
  mimeType: 'text/markdown';
  text: string;
};

export type Catalog = {
  version: number;
  instructions: string;
  tools: CatalogTool[];
  resources: CatalogResource[];
};

/** Raise when the file's shape changes; shrapwill-mcp.exe refuses versions it does not know. */
export const CATALOG_VERSION = 1;

const title = (name: string) =>
  name.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());

/** The tools outside apps may call with these settings. */
export function externalCapabilities(settings: Pick<AssistantSettings, 'allowFootage'>) {
  return availableCapabilities(settings).filter((capability) => !capability.chatOnly);
}

function catalogTool(capability: Capability): CatalogTool {
  const readOnly = capability.reads === true;
  return {
    name: capability.name,
    title: title(capability.name),
    description: capability.description,
    inputSchema: capability.schema,
    annotations: {
      title: title(capability.name),
      readOnlyHint: readOnly,
      destructiveHint: capability.risk === 'confirm',
      idempotentHint: readOnly,
      openWorldHint: false,
    },
  };
}

type Options = Pick<AssistantSettings, 'allowFootage' | 'confirmRisky'>;

/** Standing instructions for outside apps, which have their own chat with the user. */
export function externalInstructions(options: Options) {
  return `These tools control Shrapwill, a video editor on the user's Windows PC. They act on the project open in Shrapwill, and the user watches the changes happen there.

- Start with get_project_overview and use only ids the tools give you. If no project is open, use list_recent_projects and open_project, or new_project.
- Before an unfamiliar task, read the matching manual topic with read_manual (or the shrapwill://manual resources), and call describe_edit before using an edit type for the first time. The manual describes this editor exactly.
- Prefer one apply_edits call with several edits over many calls. Positions are whole frames at the project frame rate.
- If a tool reports an error, read it, fix the cause and retry with a corrected request. Do not repeat the same failing call.
- Your changes go to a draft copy of the project while the user keeps editing. The user reviews them in Shrapwill and accepts (one undo step) or discards them; where the user changed the same clip, their version wins. Never undo your own work; correct it with new edits.
- Saving, exporting and opening or starting projects wait until the user has accepted or discarded your changes; ask the user to review them when a tool says so.
- When a request is ambiguous, ask the user in this chat before acting.
${options.allowFootage ? '- view_frames and get_transcript let you see frames and read speech. Use them sparingly.' : '- You cannot see or hear the footage. If a request needs it, suggest the user turn on "See and hear footage" in Shrapwill > Settings > Henry > Permissions.'}
${options.confirmRisky ? '- Saving, exporting, opening or starting projects, saving caption files and changing settings wait for the user to approve them in Shrapwill. If they decline, do not try another way.' : '- Save, export or open projects only when the user asks.'}
- You cannot browse the user's folders, download media or enter API keys through these tools; the limits topic lists what Shrapwill cannot do.

Manual topics:
${manualIndex()}`;
}

export function buildCatalog(settings: Options): Catalog {
  return {
    version: CATALOG_VERSION,
    instructions: externalInstructions(settings),
    tools: externalCapabilities(settings).map(catalogTool),
    resources: manualTopics.map((topic) => ({
      uri: `shrapwill://manual/${topic.id}`,
      name: topic.id,
      title: topic.title,
      mimeType: 'text/markdown',
      text: topic.text,
    })),
  };
}
