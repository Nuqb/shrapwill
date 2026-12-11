import { useId, useRef } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Diamond,
  Eye,
  Gauge,
  Spline,
} from 'lucide-react';
import type { KeyframeView } from '../../../services/keyframePreferences';
import { keyframeStore, useKeyframeStore } from '../../keyframes/keyframeStore';
import { useDropdownRef } from '../../motion/expandCollapse';

const views: [KeyframeView, string, typeof Diamond][] = [
  ['diamonds', 'Diamonds', Diamond],
  ['bars', 'Bars', BarChart3],
  ['value', 'Value graph', Spline],
  ['speed', 'Speed graph', Gauge],
];

/** Place the native popover from its actual button and measured size in viewport pixels. */
function toggleMenu(
  event: React.MouseEvent<HTMLButtonElement>,
  panel: HTMLElement | null,
  side = false,
) {
  if (!panel) return;
  event.preventDefault();
  panel.togglePopover();
  if (!panel.matches(':popover-open')) return;
  const button = event.currentTarget.getBoundingClientRect();
  const margin = 8;
  const gap = 3;
  const { offsetWidth: width, offsetHeight: height } = panel;
  const parent = side
    ? event.currentTarget.closest(':popover-open')?.getBoundingClientRect()
    : null;
  // In the right half of the toolbar, align the trailing edges to leave room for the flyout.
  let left = button.left > innerWidth / 2 ? button.right - width : button.left;
  let top = button.bottom + gap;
  if (parent) {
    left =
      parent.right + gap + width <= innerWidth - margin
        ? parent.right + gap
        : parent.left - gap - width;
    top = button.top;
  } else if (top + height > innerHeight - margin && button.top > innerHeight - button.bottom) {
    top = button.top - gap - height;
  }
  panel.style.left = Math.max(margin, Math.min(left, innerWidth - width - margin)) + 'px';
  panel.style.top = Math.max(margin, Math.min(top, innerHeight - height - margin)) + 'px';
}

function MarkerVisibilityMenu({ close }: { close: () => void }) {
  const { visibility } = useKeyframeStore();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const ref = useDropdownRef(panel);
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        onClick={(event) => toggleMenu(event, panel.current, true)}
      >
        <Eye size={14} aria-hidden="true" /> Keyframe visibility
        <ChevronRight size={12} className="keyframe-submenu-arrow" aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={ref}
        popover="auto"
        className="timeline-tool-menu keyframe-visibility-menu"
        role="group"
        aria-label="Keyframe visibility"
      >
        {(['always', 'selected'] as const).map((option) => (
          <button
            key={option}
            aria-pressed={visibility === option}
            onClick={() => {
              keyframeStore.setVisibility(option);
              close();
            }}
          >
            <span>{visibility === option && <Check size={12} />}</span>
            {option === 'always' ? 'Always' : 'Only when selected'}
          </button>
        ))}
      </div>
    </>
  );
}

/**
 * How keyframes show on the timeline. Diamonds sit on the clips; the other views add
 * one row per animated property below the selected clip.
 */
export function KeyframeViewMenu() {
  const { view, autoStart, rowsAlways } = useKeyframeStore();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const panelRef = useDropdownRef(panel);
  const Icon = views.find(([name]) => name === view)![2];
  return (
    <div className="tool-group keyframe-view-menu">
      <div className="track-add">
        <button
          type="button"
          className={view === 'diamonds' ? '' : 'toggled'}
          aria-label="Keyframe view"
          title="Keyframe view"
          popoverTarget={id}
          onClick={(event) => toggleMenu(event, panel.current)}
        >
          <Icon size={15} />
          <ChevronDown size={9} />
        </button>
        <div id={id} ref={panelRef} popover="auto" className="timeline-tool-menu">
          {views.map(([name, label, Glyph]) => (
            <button
              key={name}
              aria-pressed={view === name}
              onClick={() => {
                keyframeStore.setView(name);
                panel.current?.hidePopover();
              }}
            >
              <span>{view === name && <Check size={12} />}</span>
              <Glyph size={14} />
              {label}
            </button>
          ))}
          <hr />
          <button
            aria-pressed={autoStart}
            title="Changing a property after the clip start animates it from its starting value"
            onClick={() => keyframeStore.setAutoStart(!autoStart)}
          >
            <span>{autoStart && <Check size={12} />}</span>
            Auto start keyframes
          </button>
          <hr />
          <MarkerVisibilityMenu close={() => panel.current?.hidePopover()} />
          {view !== 'diamonds' && (
            <button
              aria-pressed={rowsAlways}
              onClick={() => keyframeStore.setRowsAlways(!rowsAlways)}
            >
              <span>{rowsAlways && <Check size={12} />}</span>
              Rows for all clips
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
