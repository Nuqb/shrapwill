import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { useKeyframeStore } from '../keyframes/keyframeStore';
import { useDismiss } from '../fields/useDismiss';
import { useDropdownRef } from '../motion/expandCollapse';
import { curveOf, curvePresets, sameHandles, type Curve } from '../preview/easing';
import type { PropertyForm } from './InspectorFields';
import { CurveThumb } from './keyframePanel/CurveGallery';
import './slide-preset.css';

function PresetChoices({
  curves,
  current,
  pick,
}: {
  curves: Curve[];
  current: Curve;
  pick: (curve: Curve) => void;
}) {
  return (
    <div className="slide-preset-grid">
      {curves.map((curve) => (
        <button
          type="button"
          key={curve.name}
          title={curve.name}
          aria-pressed={
            curve.id === current.id &&
            (curve.id !== 'custom' || sameHandles(curve.handles, current.handles))
          }
          onClick={() => pick(curve)}
        >
          <CurveThumb curve={curve} />
          <span>{curve.name}</span>
        </button>
      ))}
    </div>
  );
}

function usePresetPopup() {
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useDismiss(open, [trigger, panel], () => setOpen(false), false);
  useLayoutEffect(() => {
    const popup = panel.current;
    const button = trigger.current;
    const scroller = button?.closest<HTMLElement>('.inspector-scroll');
    if (!open || !popup || !button || !scroller) return;
    const fit = () => {
      const tabs = scroller.querySelector('.effect-settings-tabs');
      const reserved = (tabs?.clientHeight ?? 0) + button.offsetHeight + 16;
      const bottom = scroller.getBoundingClientRect().bottom;
      const available = bottom - popup.getBoundingClientRect().top - 2;
      // Keep the button under the pointer when space allows. At the bottom edge,
      // reveal enough of the picker for the search field and a few rows.
      const height = Math.min(300, scroller.clientHeight - reserved, Math.max(145, available));
      popup.style.maxHeight = Math.max(0, height) + 'px';
      const overflow = popup.getBoundingClientRect().bottom - bottom;
      if (overflow > 0) scroller.scrollTop += Math.ceil(overflow) + 2;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [open]);
  const panelRef = useDropdownRef(panel);
  return { panelRef, trigger, open, setOpen };
}

export function SlidePresetPicker({ form, phase }: { form: PropertyForm; phase: 'in' | 'out' }) {
  const id = useId();
  const { panelRef, trigger, open, setOpen } = usePresetPopup();
  const [query, setQuery] = useState('');
  const { savedCurves } = useKeyframeStore();
  const saved: Curve[] = savedCurves.map((handles, i) => ({
    id: 'custom',
    name: `Curve ${i + 1}`,
    handles,
  }));
  const props = form.value;
  const selected = curveOf(props.letterboxCurves?.[phase] ?? { ease: 'ease' });
  const current =
    saved.find(
      (curve) => selected.id === 'custom' && sameHandles(curve.handles, selected.handles),
    ) ?? selected;
  const matches = (curve: Curve) => curve.name.toLowerCase().includes(query.trim().toLowerCase());
  const presets = curvePresets.filter(matches);
  const myCurves = saved.filter(matches);
  const label = `Slide-${phase} preset`;
  const pick = (curve: Curve) => {
    const value =
      curve.id === 'custom' ? { ease: curve.id, curve: curve.handles } : { ease: curve.id };
    form.onCommit({ ...props, letterboxCurves: { ...props.letterboxCurves, [phase]: value } });
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div
      className="slide-preset-row"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
    >
      <span>{label}</span>
      <button
        type="button"
        className="slide-preset-trigger"
        ref={trigger}
        aria-label={label}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        onClick={() => {
          setQuery('');
          setOpen(!open);
        }}
        disabled={form.disabled}
      >
        <CurveThumb curve={current} />
        <span>{current.name}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div role="dialog" id={id} aria-label={label} className="slide-preset-popup" ref={panelRef}>
          <label className="slide-preset-search">
            <Search size={14} aria-hidden="true" />
            <input
              aria-label="Search presets"
              placeholder="Search presets"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="slide-preset-options">
            {myCurves.length > 0 && (
              <>
                <h4>My curves</h4>
                <PresetChoices curves={myCurves} current={current} pick={pick} />
              </>
            )}
            {myCurves.length > 0 && presets.length > 0 && <h4>Presets</h4>}
            <PresetChoices curves={presets} current={current} pick={pick} />
            {!myCurves.length && !presets.length && <p>No matching presets</p>}
          </div>
        </div>
      )}
    </div>
  );
}
