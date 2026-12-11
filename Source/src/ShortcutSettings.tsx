import { overlayMotion } from './features/overlays/motion';
import { useEffect, useMemo, useState } from 'react';
import { Search, X, RotateCcw, Check, Keyboard } from 'lucide-react';
import { useDialogFocus } from './features/settings/useDialogFocus';
import { ShortcutSettingsHeader } from './features/settings/ShortcutSettingsHeader';
import { ShortcutKeyboard } from './features/settings/ShortcutKeyboard';
import { useHeldModifiers } from './features/settings/useHeldModifiers';
import { useShortcutRecorder } from './features/settings/useShortcutRecorder';
import { ShortcutRow } from './features/settings/ShortcutRow';
import { bindingKey, type Modifier } from './features/settings/shortcutKeyboardLayout';
import { actionIds, commands, defaultBindings, displayBinding, type Bindings } from './shortcuts';
export default function ShortcutSettings({
  bindings,
  onSave,
  onClose,
  onBack,
}: {
  bindings: Bindings;
  onSave: (b: Bindings) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const dialog = useDialogFocus();
  const draftState = useState<Bindings>(() => structuredClone(bindings));
  const [draft, setDraft] = draftState;
  const recorder = useShortcutRecorder(draftState);
  const { recording } = recorder;
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('All commands'),
    [error, setError] = useState(''),
    [confirmReset, setConfirmReset] = useState(false),
    [showKeyboard, setShowKeyboard] = useState(true),
    [toggledModifiers, setToggledModifiers] = useState<ReadonlySet<Modifier>>(new Set()),
    [selectedKey, setSelectedKey] = useState<string | null>(null);
  const heldModifiers = useHeldModifiers(showKeyboard && !recording);
  const keyboardModifiers = heldModifiers.size ? heldModifiers : toggledModifiers;
  function toggleModifier(modifier: Modifier) {
    const next = new Set(toggledModifiers);
    if (!next.delete(modifier)) next.add(modifier);
    setToggledModifiers(next);
  }
  const categories = ['All commands', ...new Set(actionIds.map((id) => commands[id].category))];
  const rows = useMemo(
    () =>
      actionIds.filter(
        (id) =>
          (category === 'All commands' || commands[id].category === category) &&
          (!selectedKey || draft[id].some((binding) => bindingKey(binding) === selectedKey)) &&
          `${commands[id].name} ${id === 'tool_razor' ? 'scissors quick split' : id === 'tool_select' ? 'cursor' : ''} ${commands[id].category} ${draft[id].map(displayBinding).join(' ')}`
            .toLowerCase()
            .replace(/[+\s]/g, '')
            .includes(query.toLowerCase().replace(/[+\s]/g, '')),
      ),
    [draft, query, category, selectedKey],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !recording) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (confirmReset) setConfirmReset(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose, recording, confirmReset]);
  return (
    <div ref={overlayMotion} className="modal-backdrop shortcut-backdrop">
      <section
        ref={dialog}
        tabIndex={-1}
        className="shortcut-settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-heading"
      >
        <ShortcutSettingsHeader onBack={onBack} onClose={onClose} />
        <div className="shortcut-filters">
          <label className="shortcut-search">
            <Search size={15} />
            <input
              aria-label="Search shortcuts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search commands or shortcuts…"
            />
          </label>
          <select
            aria-label="Shortcut category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {selectedKey && (
            <span className="shortcut-key-filter">
              Key: {displayBinding(selectedKey)}
              <button aria-label="Clear key filter" onClick={() => setSelectedKey(null)}>
                <X size={11} />
              </button>
            </span>
          )}
          <button
            className={`shortcut-keyboard-toggle ${showKeyboard ? 'active' : ''}`}
            aria-pressed={showKeyboard}
            onClick={() => setShowKeyboard(!showKeyboard)}
          >
            <Keyboard size={14} /> Keyboard
          </button>
        </div>
        {error && (
          <div className="shortcut-error" role="alert">
            {error}
          </div>
        )}
        {confirmReset && (
          <div className="shortcut-conflict">
            <RotateCcw size={18} />
            <div>
              <strong>Restore every default shortcut?</strong>
              <p>This replaces your custom assignments when you save.</p>
              <div>
                <button
                  className="primary"
                  onClick={() => {
                    setDraft(defaultBindings());
                    setConfirmReset(false);
                    recorder.cancel();
                    recorder.dismissNotice();
                  }}
                >
                  Restore defaults
                </button>
                <button className="secondary" onClick={() => setConfirmReset(false)}>
                  Keep custom shortcuts
                </button>
              </div>
            </div>
          </div>
        )}
        {showKeyboard && (
          <ShortcutKeyboard
            bindings={draft}
            modifiers={keyboardModifiers}
            selectedKey={selectedKey}
            highlighted={recording?.id ?? null}
            onToggleModifier={toggleModifier}
            onSelectKey={setSelectedKey}
          />
        )}
        <div className="shortcut-list">
          <div className="shortcut-list-heading">
            <span>Command</span>
            <span>Assigned shortcuts</span>
          </div>
          {rows.map((id) => (
            <ShortcutRow
              key={id}
              id={id}
              bindings={draft[id]}
              recorder={recorder}
              onRemove={(index) => {
                recorder.dismissNotice();
                setDraft({ ...draft, [id]: draft[id].filter((_, i) => i !== index) });
              }}
            />
          ))}
          {!rows.length && (
            <p className="no-shortcuts">
              {selectedKey
                ? `No commands use ${displayBinding(selectedKey)}.`
                : 'No matching commands.'}
            </p>
          )}
        </div>
        <footer>
          <div>
            <button
              className="text-button"
              onClick={() => {
                recorder.cancel();
                setConfirmReset(true);
              }}
            >
              <RotateCcw size={13} /> Reset all
            </button>
            <span>{actionIds.length} commands · Shortcuts apply inside Shrapwill</span>
          </div>
          <div>
            <button className="secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={!!recording || confirmReset}
              onClick={() => {
                try {
                  onSave(draft);
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              <Check size={14} /> Save shortcuts
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
