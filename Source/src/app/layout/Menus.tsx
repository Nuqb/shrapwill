import { dropdownMotion } from '../../features/motion/expandCollapse';
import { durationOf } from '../../types';
import { ShortcutHint } from '../../ShortcutUI';
import { useEditor } from '../EditorContext';
import { defaultLayout } from '../config';
export function EditMenu() {
  const { snap, history, runAction, selected, p, split, remove, selectedTracks } = useEditor();
  return (
    <>
      <button disabled={!snap.canUndo} onClick={() => void history('undo')}>
        Undo <ShortcutHint action="undo" />
      </button>
      <button disabled={!snap.canRedo} onClick={() => void history('redo')}>
        Redo <ShortcutHint action="redo" />
      </button>
      <hr />
      <button onClick={() => runAction('copy')} disabled={!selected.length}>
        Copy clips <ShortcutHint action="copy" />
      </button>
      <button onClick={() => runAction('cut')} disabled={!selected.length}>
        Cut clips <ShortcutHint action="cut" />
      </button>
      <button onClick={() => runAction('paste')} disabled={!snap.canPaste}>
        Paste clips <ShortcutHint action="paste" />
      </button>
      <button onClick={() => runAction('duplicate')} disabled={!selected.length}>
        Duplicate clips <ShortcutHint action="duplicate" />
      </button>
      <button onClick={() => runAction('select_all')}>
        Select all <ShortcutHint action="select_all" />
      </button>
      <hr />
      <button disabled={!durationOf(p)} onClick={split}>
        Split clips at playhead <ShortcutHint action="split" />
      </button>
      <button disabled={!durationOf(p)} onClick={() => runAction('split_select_right')}>
        Split and select right <ShortcutHint action="split_select_right" />
      </button>
      <button disabled={!durationOf(p)} onClick={() => runAction('trim_start')}>
        Trim start to playhead <ShortcutHint action="trim_start" />
      </button>
      <button disabled={!durationOf(p)} onClick={() => runAction('trim_end')}>
        Trim end to playhead <ShortcutHint action="trim_end" />
      </button>
      <button disabled={!durationOf(p)} onClick={() => runAction('ripple_trim_start')}>
        Ripple trim start to playhead <ShortcutHint action="ripple_trim_start" />
      </button>
      <button disabled={!durationOf(p)} onClick={() => runAction('ripple_trim_end')}>
        Ripple trim end to playhead <ShortcutHint action="ripple_trim_end" />
      </button>
      <button disabled={!selected.length} onClick={() => remove(false)}>
        Delete <ShortcutHint action="delete" />
      </button>
      <button disabled={!selected.length} onClick={() => remove(true)}>
        Ripple delete <ShortcutHint action="ripple_delete" />
      </button>
      <button disabled={!selectedTracks.length} onClick={() => remove(false)}>
        Delete selected tracks <ShortcutHint action="delete" />
      </button>
    </>
  );
}
export function ViewMenu() {
  const { setLayout, setMenu, changeQuality, quality, setProjectInfoOpen } = useEditor();
  return (
    <>
      <button
        onClick={() => {
          setLayout(defaultLayout);
          setMenu('');
        }}
      >
        Reset layout
      </button>
      <button
        onClick={() => {
          setMenu('');
          void changeQuality(quality);
        }}
      >
        Rebuild preview media
      </button>
      <button
        onClick={() => {
          setMenu('');
          setProjectInfoOpen(true);
        }}
      >
        Project info…
      </button>
    </>
  );
}
export function FileMenu() {
  const { setMenu, setNewOpen, open, save, setProjectSettingsOpen, setPlaying } = useEditor();
  return (
    <>
      <button
        onClick={() => {
          setMenu('');
          setNewOpen(true);
        }}
      >
        New project <ShortcutHint action="new_project" />
      </button>
      <button
        onClick={() => {
          setMenu('');
          void open();
        }}
      >
        Open project <ShortcutHint action="open_project" />
      </button>
      <button
        onClick={() => {
          setMenu('');
          setPlaying(false);
          setProjectSettingsOpen(true);
        }}
      >
        Project Settings…
      </button>
      <hr />
      <button
        onClick={() => {
          setMenu('');
          void save();
        }}
      >
        Save <ShortcutHint action="save" />
      </button>
      <button
        onClick={() => {
          setMenu('');
          void save(true);
        }}
      >
        Save as… <ShortcutHint action="save_as" />
      </button>
    </>
  );
}
export function MenuDropdown({ item }: { item: string }) {
  return (
    <div ref={dropdownMotion} className="dropdown-menu" onPointerDown={(e) => e.stopPropagation()}>
      {item === 'File' ? <FileMenu /> : item === 'Edit' ? <EditMenu /> : <ViewMenu />}
    </div>
  );
}
