import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Link2,
  Repeat2,
  Save,
  Trash2,
  Unlink2,
} from 'lucide-react';

/** Property name with a way back to the overview and to the neighbouring changes. */
export function SegmentHead({
  label,
  index,
  count,
  onGo,
  onBack,
  linked,
  reach,
  onLinked,
}: {
  label: string;
  index: number;
  count: number;
  onGo: (index: number) => void;
  onBack: () => void;
  linked: boolean;
  /** Properties an edit reaches (this one plus linked changes over the same span). */
  reach: number;
  onLinked: (on: boolean) => void;
}) {
  return (
    <header className="keyframe-panel-head">
      <button
        type="button"
        className="keyframe-back"
        aria-label="All keyframes"
        title="All keyframes"
        onClick={onBack}
      >
        <ChevronLeft size={13} />
      </button>
      <i />
      <strong>{label}</strong>
      <button
        type="button"
        className={`keyframe-link ${linked ? 'on' : ''}`}
        aria-pressed={linked}
        title={
          linked
            ? 'Edits also change properties that move over the same time. Click to edit only this one.'
            : 'Edits change only this property. Click to include properties that move over the same time.'
        }
        onClick={() => onLinked(!linked)}
      >
        {linked ? <Link2 size={11} /> : <Unlink2 size={11} />}
        {linked && reach > 1 ? `${reach} linked` : 'Only this'}
      </button>
      <span className="keyframe-nav">
        <button
          type="button"
          aria-label="Previous change"
          disabled={index === 0}
          onClick={() => onGo(index - 1)}
        >
          <ChevronLeft size={12} />
        </button>
        {index + 1} / {count}
        <button
          type="button"
          aria-label="Next change"
          disabled={index >= count - 1}
          onClick={() => onGo(index + 1)}
        >
          <ChevronRight size={12} />
        </button>
      </span>
    </header>
  );
}

export function SegmentActions(props: {
  label: string;
  disabled: boolean;
  canSave: boolean;
  /** The property has only this change. */
  single: boolean;
  onSave: () => void;
  onApplyToAll: () => void;
  onReverse: () => void;
  onAddReverse: () => void;
  onDelete: () => void;
}) {
  const { label, disabled, single } = props;
  return (
    <div className="keyframe-actions">
      <button
        type="button"
        disabled={!props.canSave}
        title="Keep this curve in My curves"
        onClick={props.onSave}
      >
        <Save size={12} /> Save curve
      </button>
      <button
        type="button"
        disabled={disabled || single}
        title={`Use this curve for every ${label} change`}
        onClick={props.onApplyToAll}
      >
        <Copy size={12} /> Use on all
      </button>
      <button
        type="button"
        disabled={disabled}
        title="Play this change backwards: swap its start and end values"
        onClick={props.onReverse}
      >
        <ArrowLeftRight size={12} /> Flip
      </button>
      <button
        type="button"
        disabled={disabled}
        title="Add the opposite motion, then click the timeline where it should start (Esc cancels)"
        onClick={props.onAddReverse}
      >
        <Repeat2 size={12} /> Add reverse
      </button>
      <button
        type="button"
        className="danger"
        disabled={disabled}
        title={single ? `Remove the ${label} animation` : 'Remove this change'}
        onClick={props.onDelete}
      >
        <Trash2 size={12} /> Delete
      </button>
    </div>
  );
}
