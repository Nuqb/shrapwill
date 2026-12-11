import { type CSSProperties } from 'react';
import { commands, displayBinding, type ActionId, type Bindings } from '../../shortcuts';
import {
  bindingFor,
  canBind,
  commandForBinding,
  keyboardKeys,
  keyboardRows,
  keyboardWidth,
  modifierOrder,
  type KeyboardKey,
  type Modifier,
  type ModifierSet,
} from './shortcutKeyboardLayout';

const categories = [...new Set(Object.values(commands).map((c) => c.category))];

/** Stable CSS slug for a command category, used for key colouring. */
export function categorySlug(category: string) {
  return category.toLowerCase().replace(/[^a-z]+/g, '-');
}

type Props = {
  bindings: Bindings;
  modifiers: ModifierSet;
  selectedKey: string | null;
  highlighted: ActionId | null;
  onToggleModifier: (modifier: Modifier) => void;
  onSelectKey: (token: string | null) => void;
};

/**
 * A visual keyboard showing which command each key runs under the active
 * modifiers. Clicking a key filters the shortcut list to that key.
 */
export function ShortcutKeyboard(props: Props) {
  const { modifiers, onToggleModifier } = props;
  const prefix = modifierOrder.filter((m) => modifiers.has(m)).join('+');
  return (
    <div className="shortcut-keyboard-panel">
      <div className="shortcut-keyboard-toolbar">
        <div className="shortcut-modifier-toggles" role="group" aria-label="Keyboard modifiers">
          {modifierOrder.map((m) => (
            <button
              key={m}
              aria-pressed={modifiers.has(m)}
              className={modifiers.has(m) ? 'active' : ''}
              onClick={() => onToggleModifier(m)}
            >
              {m}
            </button>
          ))}
          <span>{prefix ? `Showing ${prefix} + key` : 'Showing keys without modifiers'}</span>
        </div>
        <div className="shortcut-keyboard-legend" aria-hidden="true">
          {categories.map((c) => (
            <span key={c} data-category={categorySlug(c)}>
              {c}
            </span>
          ))}
        </div>
      </div>
      <div
        className="shortcut-keyboard"
        style={{ '--kb-cols': keyboardWidth * 4, '--kb-rows': keyboardRows } as CSSProperties}
      >
        {keyboardKeys.map((k) => (
          <KeyCap key={k.id} keyCap={k} {...props} />
        ))}
      </div>
    </div>
  );
}

type KeyCapProps = Props & { keyCap: KeyboardKey };

function keyStyle(keyCap: KeyboardKey): CSSProperties {
  return {
    gridColumn: `${keyCap.x * 4 + 1} / span ${keyCap.w * 4}`,
    gridRow: `${keyCap.y + 1} / span ${keyCap.h}`,
  };
}

function KeyCap(props: KeyCapProps) {
  const { keyCap, modifiers } = props;
  if (keyCap.modifier) return <ModifierKeyCap {...props} modifier={keyCap.modifier} />;
  if (!keyCap.token || !canBind(modifiers, keyCap.token))
    return (
      <div style={keyStyle(keyCap)} className="key inert" aria-hidden="true">
        <span className="key-cap">{keyCap.label}</span>
      </div>
    );
  return <CommandKeyCap {...props} token={keyCap.token} />;
}

function ModifierKeyCap({
  keyCap,
  modifiers,
  modifier,
  onToggleModifier,
}: KeyCapProps & { modifier: Modifier }) {
  const active = modifiers.has(modifier);
  return (
    <button
      style={keyStyle(keyCap)}
      className={`key modifier ${active ? 'active' : ''}`}
      aria-pressed={active}
      aria-label={`${modifier} modifier`}
      onClick={() => onToggleModifier(modifier)}
    >
      <span className="key-cap">{keyCap.label}</span>
    </button>
  );
}

function CommandKeyCap({
  keyCap,
  token,
  bindings,
  modifiers,
  selectedKey,
  highlighted,
  onSelectKey,
}: KeyCapProps & { token: string }) {
  const binding = bindingFor(modifiers, token);
  const id = commandForBinding(bindings, binding);
  const command = id ? commands[id] : null;
  const selected = selectedKey === token;
  const description = `${displayBinding(binding)}: ${command ? command.name : 'Unassigned'}`;
  const classes = [
    'key',
    command && 'assigned',
    selected && 'selected',
    id && id === highlighted && 'highlighted',
  ];
  return (
    <button
      style={keyStyle(keyCap)}
      className={classes.filter(Boolean).join(' ')}
      data-category={command ? categorySlug(command.category) : undefined}
      aria-pressed={selected}
      aria-label={description}
      title={description}
      onClick={() => onSelectKey(selected ? null : token)}
    >
      <span className="key-cap">{keyCap.label}</span>
      {command && <span className="key-command">{command.name}</span>}
    </button>
  );
}
