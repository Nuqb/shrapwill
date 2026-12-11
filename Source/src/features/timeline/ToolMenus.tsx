import { useId, useRef, type ReactNode } from 'react';
import {
  ArrowLeftFromLine,
  ArrowRightFromLine,
  Box,
  Captions,
  Check,
  ChevronDown,
  MousePointer2,
  Scissors,
  Type,
  ZoomIn,
} from 'lucide-react';
import { ShortcutHint, ToolButton } from '../../ShortcutUI';
import { useTimeline } from './context';
import type { ActionId } from '../../shortcuts';
import { useDropdownRef } from '../motion/expandCollapse';

const modes = [
  ['select', 'Select', 'tool_select', MousePointer2],
  ['razor', 'Quick Split Mode', 'tool_razor', Scissors],
  ['forward', 'Select All Forward', 'tool_forward', ArrowRightFromLine],
  ['backward', 'Select All Backward', 'tool_backward', ArrowLeftFromLine],
  ['zoom', 'Zoom Tool', 'tool_zoom', ZoomIn],
] as const;

function ToolbarMenu({
  action,
  label,
  icon,
  children,
  active,
}: {
  action: ActionId;
  label: string;
  icon: ReactNode;
  children: ReactNode;
  active?: boolean;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const panelRef = useDropdownRef(panel);
  return (
    <div className="track-add">
      <ToolButton
        action={action}
        aria-label={label}
        aria-pressed={active}
        popoverTarget={id}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (panel.current) {
            panel.current.style.left = bounds.left + 'px';
            panel.current.style.top =
              Math.min(bounds.bottom + 3, innerHeight - panel.current.scrollHeight - 8) + 'px';
          }
        }}
      >
        {icon}
        <ChevronDown size={9} />
      </ToolButton>
      <div
        id={id}
        ref={panelRef}
        popover="auto"
        className="timeline-tool-menu"
        onClick={() => panel.current?.hidePopover()}
      >
        {children}
      </div>
    </div>
  );
}

export function CursorMenu() {
  const { tool, onToolChange } = useTimeline();
  const current = modes.find(([id]) => id === tool)!;
  const Icon = current[3];
  return (
    <ToolbarMenu
      action="tool_select"
      active={tool === 'select'}
      label={'Cursor tools (' + current[1] + ')'}
      icon={<Icon size={16} />}
    >
      {modes.map(([id, label, action, Glyph]) => (
        <button key={id} aria-pressed={id === tool} onClick={() => onToolChange(id)}>
          <span>{id === tool && <Check size={12} />}</span>
          <Glyph size={14} />
          {label}
          <ShortcutHint action={action} />
        </button>
      ))}
    </ToolbarMenu>
  );
}

export function TextMenu() {
  const { addTitle, frame, onAutoCaptions } = useTimeline();
  return (
    <ToolbarMenu action="quick_text" label="Quick text options" icon={<Type size={17} />}>
      <button onClick={() => addTitle('quick-text', frame, '')}>
        <Type size={15} />
        Quick Text
        <ShortcutHint action="quick_text" />
      </button>
      <button onClick={() => addTitle('quick-3d', frame, '')}>
        <Box size={15} />
        Quick 3D Text
      </button>
      {onAutoCaptions && (
        <button onClick={onAutoCaptions}>
          <Captions size={15} />
          Auto Captions
        </button>
      )}
    </ToolbarMenu>
  );
}
