import { useContext, useState, type PointerEvent } from 'react';
import { fpsOf } from '../../types';
import { usePreview } from './context';
import { PreviewMediaContext } from './previewMediaAccess';
import { hitLayer, layerBox, selectionLayers, type SelectionLayer } from './selectionGeometry';
import { usePlayerTransform } from './usePlayerTransform';
import { useInlineTitleEdit } from '../inspector/title/QuickTitleEditor';
import type { Corner } from './playerTransformEdit';

const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];

function LayerOutline({
  layer,
  width,
  height,
  edit,
}: {
  layer: SelectionLayer;
  width: number;
  height: number;
  edit: boolean;
}) {
  const box = layerBox(layer, { width, height });
  return (
    <div
      className="player-layer-outline"
      data-clip={layer.rc.clip.id}
      data-selected="true"
      style={{
        left: `${50 + (box.x / width) * 100}%`,
        top: `${50 + (box.y / height) * 100}%`,
        width: `${(box.width / width) * 100}%`,
        height: `${(box.height / height) * 100}%`,
        transform: `translate(-50%, -50%) rotate(${box.angle}rad)`,
      }}
    >
      {edit && corners.map((corner) => <i key={corner} data-player-corner={corner} />)}
    </div>
  );
}

export function PlayerSelection() {
  const { plan, frame, fps, playing, source, selectedClipId, interaction, error } = usePreview();
  const media = useContext(PreviewMediaContext);
  const [hover, setHover] = useState<string>();
  const inlineClipId = useInlineTitleEdit()?.clipId;
  const enabled = !!(plan?.duration && interaction && !playing && !source && !error);
  const playerClipId = interaction?.playerClipId;
  const gesture = usePlayerTransform(enabled, playerClipId, frame);
  if (!enabled || !plan || !interaction) return null;

  const rate = fpsOf(fps);
  const currentLayers = () =>
    selectionLayers({ plan, frame, fps: rate, image: (id) => media?.current?.image(id) });
  const layers = currentLayers();
  const selected = layers.find(
    (layer) => layer.rc.clip.id === playerClipId && layer.rc.clip.id !== inlineClipId,
  );
  const editableClip = (layer: SelectionLayer) => {
    const track = interaction.project.tracks.find((t) => t.id === layer.rc.trackId);
    if (!track || track.locked) return;
    const clip = track.clips.find((item) => item.id === layer.rc.clip.id);
    if (clip?.props.video?.transformEnabled !== false) return clip;
  };
  const display = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = rect.width / plan.width;
    const point = {
      x: (event.clientX - rect.left - rect.width / 2) / scale,
      y: (event.clientY - rect.top - rect.height / 2) / scale,
    };
    return { scale, point };
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const { scale, point } = display(event);
    const corner = (event.target as HTMLElement).dataset.playerCorner as Corner | undefined;
    const layer = corner ? selected : hitLayer(currentLayers(), point, plan);
    if (layer?.rc.clip.id !== playerClipId || (!layer && selectedClipId)) {
      interaction.select(layer?.rc.clip.id);
      return;
    }
    const clip = layer && editableClip(layer);
    if (clip && layer)
      gesture.start({
        event,
        interaction,
        scale,
        clip,
        layer,
        frame,
        fps: rate,
        corner,
        canvas: plan,
      });
  };
  return (
    <div className="player-selection" aria-hidden="true">
      <div
        className="player-selection-frame"
        data-testid="player-selection-frame"
        data-hovered={!!hover}
        data-movable={hover === playerClipId && !!selected && !!editableClip(selected)}
        style={{
          aspectRatio: plan.width / plan.height,
          width: `min(100cqw, 100cqh * ${plan.width / plan.height})`,
        }}
        onPointerDown={pointerDown}
        onPointerMove={(event) => {
          if (!gesture.move(event))
            setHover(hitLayer(currentLayers(), display(event).point, plan)?.rc.clip.id);
        }}
        onPointerLeave={() => setHover(undefined)}
        onPointerUp={(event) => gesture.finish(event, false)}
        onPointerCancel={(event) => gesture.finish(event, true)}
        onLostPointerCapture={(event) => gesture.finish(event, true)}
      >
        {selected && (
          <LayerOutline
            layer={selected}
            width={plan.width}
            height={plan.height}
            edit={!!editableClip(selected)}
          />
        )}
        {gesture.guides.x !== undefined && (
          <i className="player-guide-x" style={{ left: `min(${gesture.guides.x}%, 100% - 2px)` }} />
        )}
        {gesture.guides.y !== undefined && (
          <i className="player-guide-y" style={{ top: `min(${gesture.guides.y}%, 100% - 2px)` }} />
        )}
      </div>
    </div>
  );
}
