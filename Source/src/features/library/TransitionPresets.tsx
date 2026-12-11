import { memo, useState } from 'react';
import { TransitionArt } from './TransitionArt';
import { useLibraryActions } from './LibraryActionsContext';
import { PresetCollection } from './PresetCollection';
import { unavailableOriginal, originalPortNotice } from '../preview/ported/availability';
import { PackCoverArt } from './art/PackCoverArt';
import { useTransitionPresets, type PackCover } from './packPresets';

export const TransitionPresetCard = memo(function TransitionPresetCard({
  t,
}: {
  t: {
    kind: string;
    name: string;
    cover?: PackCover;
  };
}) {
  const { applyTransition, previewTransition, presetTuning } = useLibraryActions();
  const [active, setActive] = useState(false);
  const unavailable = unavailableOriginal(t.kind);
  const art = t.cover ? (
    <PackCoverArt cover={t.cover} name={t.name} />
  ) : (
    <TransitionArt kind={t.kind} active={active} duration={presetTuning.transitionSeconds} />
  );
  return (
    <button
      className={`preset-card transition-preset ${t.kind}`}
      key={t.kind}
      disabled={unavailable}
      title={unavailable ? originalPortNotice(t.kind) : undefined}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
      onClick={() => void previewTransition(t.kind)}
      onDoubleClick={() => applyTransition(t.kind)}
    >
      <div className="preset-art">
        {unavailable ? <span className="transition-port-pending">Port not finished</span> : art}
      </div>
      <strong>{t.name}</strong>
    </button>
  );
});
const transitionId = (t: { kind: string }) => t.kind;
const renderTransition = (t: { kind: string; name: string; cover?: PackCover }) => (
  <TransitionPresetCard key={t.kind} t={t} />
);
export function TransitionPresets() {
  const items = useTransitionPresets();
  return (
    <div className="transition-browser">
      <PresetCollection items={items} itemId={transitionId} renderItem={renderTransition} />
    </div>
  );
}
