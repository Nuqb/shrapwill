import { ChevronUp, Type } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Title } from '../../../types';
import type { Preset } from '../../../services/desktop/captions';
import { compareNames } from '../../../displayOrder';
import { TitlePickerDialog } from '../../captions/TrackTitlePicker';
import { useTitleLibrary } from '../../captions/useTitleLibrary';
import { useDismiss } from '../../fields/useDismiss';
import { dropdownMotion } from '../../motion/expandCollapse';

export type ApplyScope = 'track' | 'project';

/**
 * Bar pinned under the Titles tab: copy a saved custom title's look onto this
 * text, or apply this text's look to the other titles of its kind.
 */
export function TitleActionsBar({
  title,
  disabled,
  onUseTitle,
  applyToAll,
}: {
  title: Title;
  disabled: boolean;
  /** Gives this title the look of the picked custom title. */
  onUseTitle: (source: Title) => void;
  applyToAll: (scope: ApplyScope) => void;
}) {
  const { library } = useTitleLibrary();
  const [picking, setPicking] = useState(false);
  const titles = useMemo(
    () =>
      (library?.presets ?? [])
        .filter((p) => (p.kind === 'title' || p.kind === 'caption') && !p.value.title.template)
        .sort(compareNames),
    [library],
  );
  return (
    <footer className="inspector-footer title-actions-bar">
      <button type="button" disabled={disabled} onClick={() => setPicking(true)}>
        <Type size={13} aria-hidden="true" />
        Use Custom Title
      </button>
      <ApplyToAll
        kind={title.caption ? 'captions' : 'titles'}
        disabled={disabled}
        apply={applyToAll}
      />
      {picking && !disabled && (
        <TitlePickerDialog
          titles={titles}
          apply={(preset: Preset) => onUseTitle(preset.value.title)}
          close={() => setPicking(false)}
        />
      )}
    </footer>
  );
}

/** "Apply to all" with a small menu above it choosing this track or the whole project. */
function ApplyToAll({
  kind,
  disabled,
  apply,
}: {
  kind: 'captions' | 'titles';
  disabled: boolean;
  apply: (scope: ApplyScope) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  useDismiss(open, [anchor], () => setOpen(false));
  const choose = (scope: ApplyScope) => {
    setOpen(false);
    apply(scope);
  };
  return (
    <div className="apply-to-all" ref={anchor}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        Apply to all
        <ChevronUp size={12} aria-hidden="true" className="apply-to-all-chevron" />
      </button>
      {open && !disabled && (
        <div
          className="apply-to-all-menu"
          role="menu"
          ref={dropdownMotion}
          data-expand="up"
          onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
        >
          <button type="button" role="menuitem" autoFocus onClick={() => choose('track')}>
            All {kind} on this track
          </button>
          <button type="button" role="menuitem" onClick={() => choose('project')}>
            All {kind} in project
          </button>
        </div>
      )}
    </div>
  );
}
