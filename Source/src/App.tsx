import { ShortcutContext } from './ShortcutUI';
import { EditorContext } from './app/EditorContext';
import { useEditorController } from './app/useEditorController';
import { EditorShell } from './app/layout/EditorShell';
import { CaptionGenerationProvider } from './features/captions/CaptionGenerationContext';
import { McpHost } from './features/assistant/external/McpHost';
export default function App() {
  const editor = useEditorController();
  return (
    <EditorContext.Provider value={editor}>
      <ShortcutContext.Provider value={editor.bindings}>
        <CaptionGenerationProvider>
          <EditorShell />
          <McpHost />
        </CaptionGenerationProvider>
      </ShortcutContext.Provider>
    </EditorContext.Provider>
  );
}
