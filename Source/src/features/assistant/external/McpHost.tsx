// Runs calls from outside AI apps (Claude, Codex, Cursor...) connected through
// shrapwill-mcp.exe. Mounted at the app root so it works from the start screen too.
import { useEditor } from '../../../app/EditorContext';
import type { Editor } from '../capabilities/types';
import { ExternalApproval } from './ExternalApproval';
import { useMcpHost } from './useMcpHost';

export function McpHost() {
  const editor = useEditor() as Editor;
  const approval = useMcpHost(editor);
  return approval ? <ExternalApproval approval={approval} /> : null;
}
