import { Crop, X } from 'lucide-react';
import { useCallback, useContext, useEffect, useRef, useState, type PointerEvent } from 'react';
import { fpsOf, type Clip, type MediaAsset, type Project, type Properties } from '../../types';
import { propertiesAt } from '../preview/keyframes';
import { useTimeline } from './context';
import { CropMedia, freezeCropFrame } from './CropMedia';
import { PreviewMediaContext } from '../preview/previewMediaAccess';
import {
  croppedProperties,
  cropRatios,
  initialCropPreset,
  type CropBox as Box,
} from './cropSettings';

const corners = ['nw', 'ne', 'sw', 'se'] as const;
type Corner = (typeof corners)[number];
type Drag = { box: Box; x: number; y: number; corner?: Corner };
const full = { x: 0, y: 0, w: 1, h: 1 };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function centered(ratio: number, fraction = 1): Box {
  const w = Math.min(1, ratio) * fraction;
  const h = Math.min(1, 1 / ratio) * fraction;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

function dragBox(
  drag: Drag,
  delta: { x: number; y: number },
  ratio: number,
  minWidth: number,
): Box {
  const { box, corner } = drag;
  if (!corner) {
    return {
      ...box,
      x: clamp(box.x + delta.x, 0, 1 - box.w),
      y: clamp(box.y + delta.y, 0, 1 - box.h),
    };
  }
  const left = corner.endsWith('w');
  const top = corner.startsWith('n');
  const anchorX = left ? box.x + box.w : box.x;
  const anchorY = top ? box.y + box.h : box.y;
  const maxWidth = left ? anchorX : 1 - anchorX;
  const maxHeight = top ? anchorY : 1 - anchorY;
  const widthLimit = ratio ? Math.min(maxWidth, maxHeight * ratio) : maxWidth;
  const dx = left ? -delta.x : delta.x;
  const dy = top ? -delta.y : delta.y;
  const widthChange = Math.abs(dx) >= Math.abs(dy * ratio) ? dx : dy * ratio;
  const w = clamp(box.w + widthChange, Math.min(minWidth, widthLimit), widthLimit);
  const h = ratio ? w / ratio : clamp(box.h + dy, 0.02, maxHeight);
  return { x: left ? anchorX - w : anchorX, y: top ? anchorY - h : anchorY, w, h };
}

export function CropTool() {
  const { project, selected, edit, frame } = useTimeline();
  const media = useContext(PreviewMediaContext);
  const [open, setOpen] = useState<{ clipId: string; time: number; frozen?: HTMLCanvasElement }>();
  const track = project.tracks.find(
    (t) => t.kind === 'video' && t.clips.some((c) => selected.includes(c.id)),
  );
  const clip = track?.clips.find((c) => selected.includes(c.id));
  const asset = project.assets.find((a) => a.id === clip?.mediaId);
  const enabled = !!(
    clip &&
    asset &&
    asset.kind !== 'audio' &&
    asset.width &&
    asset.height &&
    !track?.locked &&
    selected.filter((id) => id !== clip.link).length === 1
  );
  useEffect(() => {
    if (open && (!enabled || open.clipId !== clip?.id)) setOpen(undefined);
  }, [open, enabled, clip?.id]);
  return (
    <>
      <button
        aria-label="Crop and Zoom"
        title="Crop and Zoom"
        disabled={!enabled}
        onClick={() => {
          if (!clip || !asset) return;
          if (open?.clipId === clip.id) {
            setOpen(undefined);
            return;
          }
          const offset = clamp(frame - clip.start, 0, clip.duration - 1);
          const time = clip.sourceIn + offset / fpsOf(project.fps);
          const path = asset.previewPath || asset.path;
          const frozen = freezeCropFrame(media?.current?.frame(clip.id, path, time));
          setOpen({ clipId: clip.id, time, frozen });
        }}
      >
        <Crop size={17} />
      </button>
      {enabled && clip && asset && open?.clipId === clip.id && (
        <CropDialog
          clip={clip}
          asset={asset}
          project={project}
          previewTime={open.time}
          frozen={open.frozen}
          close={() => setOpen(undefined)}
          apply={(props) => edit({ type: 'properties', id: clip.id, props })}
        />
      )}
    </>
  );
}

function CropDialog({
  clip,
  asset,
  project,
  previewTime,
  frozen,
  close,
  apply,
}: {
  clip: Clip;
  asset: MediaAsset;
  project: Project;
  previewTime: number;
  frozen?: HTMLCanvasElement;
  close: () => void;
  apply: (props: Properties) => Promise<unknown>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const show = useCallback(() => {
    const host = dialog.current;
    if (host?.isConnected && !host.open) host.showModal();
  }, []);
  const aspect = asset.width / asset.height;
  const projectRatio = project.width / project.height / aspect;
  const fit = Math.min(project.width / asset.width, project.height / asset.height);
  const endTime = (clip.duration - 1) / fpsOf(project.fps);
  const props = clip.props;
  const [crop, setCrop] = useState<Box>({
    x: props.cropLeft,
    y: props.cropTop,
    w: 1 - props.cropLeft - props.cropRight,
    h: 1 - props.cropTop - props.cropBottom,
  });
  const keyed = !!(
    props.keyframes?.scale?.length &&
    props.keyframes.x?.length &&
    props.keyframes.y?.length
  );
  function boxAt(seconds: number) {
    const p = propertiesAt(props, seconds);
    const width = asset.width * fit * p.scale,
      height = asset.height * fit * p.scale;
    const w = Math.min(1, project.width / width),
      h = Math.min(1, project.height / height);
    return {
      w,
      h,
      x: clamp(0.5 - p.x / width - w / 2, 0, 1 - w),
      y: clamp(0.5 - p.y / height - h / 2, 0, 1 - h),
    };
  }
  const [start, setStart] = useState(() => (keyed ? boxAt(0) : centered(projectRatio)));
  const [end, setEnd] = useState(() => (keyed ? boxAt(endTime) : centered(projectRatio, 0.7)));
  const [pan, setPan] = useState(keyed && !props.cropPreset && endTime > 0);
  const [editingEnd, setEditingEnd] = useState(false);
  const [preset, setPreset] = useState(() => initialCropPreset(props, crop, aspect));
  const ratio = preset === 'Original' ? 1 : (cropRatios[preset] ?? 0) / aspect;
  const box = pan ? (editingEnd ? end : start) : crop;
  const update = pan ? (editingEnd ? setEnd : setStart) : setCrop;
  const drag = useRef<(Drag & { pointerId: number; width: number; height: number }) | null>(null);
  const scene = useRef<HTMLDivElement>(null);
  function startDrag(e: PointerEvent<HTMLDivElement>, currentBox: Box) {
    const host = scene.current;
    if (!host || e.button !== 0 || drag.current) return;
    e.preventDefault();
    const bounds = host.getBoundingClientRect();
    host.setPointerCapture(e.pointerId);
    drag.current = {
      pointerId: e.pointerId,
      box: currentBox,
      x: e.clientX,
      y: e.clientY,
      width: bounds.width,
      height: bounds.height,
      corner: (e.target as HTMLElement).dataset.corner as Corner | undefined,
    };
  }

  function moveDrag(e: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || e.pointerId !== active.pointerId) return;
    const delta = {
      x: (e.clientX - active.x) / active.width,
      y: (e.clientY - active.y) / active.height,
    };
    const minWidth = pan ? project.width / (asset.width * fit * 10) : 0.02;
    update(dragBox(active, delta, pan ? projectRatio : ratio, minWidth));
  }
  function transform(b: Box) {
    const scale = project.width / (asset.width * fit * b.w);
    return {
      scale,
      x: (0.5 - b.x - b.w / 2) * asset.width * fit * scale,
      y: (0.5 - b.y - b.h / 2) * asset.height * fit * scale,
    };
  }
  async function save() {
    if (!pan) {
      await apply(
        croppedProperties({
          props,
          crop,
          preset,
          frameRatio: projectRatio,
          cursor: { at: previewTime - clip.sourceIn, tolerance: 0.5 / fpsOf(project.fps) },
        }),
      );
    } else {
      const first = transform(start),
        last = transform(end);
      const keyframes = { ...props.keyframes };
      delete keyframes.scaleY;
      for (const k of ['x', 'y', 'scale'] as const)
        keyframes[k] = [
          { at: 0, value: first[k] },
          { at: endTime, value: last[k] },
        ];
      await apply({
        ...props,
        ...first,
        scaleY: undefined,
        ...(props.video && { video: { ...props.video, heightScale: 1 } }),
        cropLeft: 0,
        cropPreset: undefined,
        cropRight: 0,
        cropTop: 0,
        cropBottom: 0,
        keyframes,
      });
    }
    close();
  }
  return (
    <dialog
      ref={dialog}
      className="crop-dialog"
      aria-label="Crop and Zoom"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="crop-heading">
        <h2>Crop and Zoom</h2>
        <button aria-label="Close Crop and Zoom" title="Close" onClick={close}>
          <X size={17} />
        </button>
      </header>
      <div className="crop-modes" role="group" aria-label="Framing mode">
        <button aria-pressed={!pan} onClick={() => setPan(false)}>
          Crop
        </button>
        <button
          disabled={endTime <= 0 || transform(centered(projectRatio)).scale > 10}
          aria-pressed={pan}
          onClick={() => setPan(true)}
        >
          Pan &amp; Zoom
        </button>
      </div>
      <div className="crop-preview">
        <div
          className="crop-stage"
          ref={scene}
          onDragStart={(e) => e.preventDefault()}
          onPointerMove={moveDrag}
          onLostPointerCapture={(e) => {
            if (drag.current?.pointerId === e.pointerId) drag.current = null;
          }}
          style={{
            aspectRatio: aspect,
            width: `min(100%, max(80px, (100dvh - 224px) * ${aspect}))`,
          }}
        >
          <CropMedia asset={asset} time={previewTime} frozen={frozen} onPrepared={show} />
          {(pan ? [start, end] : [crop]).map((b, i) => (
            <div
              key={i}
              className="crop-box"
              data-frame={pan ? (i ? 'end' : 'start') : 'crop'}
              data-active={b === box}
              style={{
                left: b.x * 100 + '%',
                top: b.y * 100 + '%',
                width: b.w * 100 + '%',
                height: b.h * 100 + '%',
              }}
              onPointerDown={(e) => startDrag(e, b)}
            >
              {pan && <span>{i ? 'End' : 'Start'}</span>}
              {b === box &&
                corners.map((corner) => (
                  <i key={corner} data-corner={corner} title="Drag to resize" />
                ))}
            </div>
          ))}
        </div>
      </div>
      <footer className="crop-footer">
        <div className="crop-settings">
          {pan ? (
            <>
              <button aria-pressed={!editingEnd} onClick={() => setEditingEnd(false)}>
                Start
              </button>
              <button aria-pressed={editingEnd} onClick={() => setEditingEnd(true)}>
                End
              </button>
              <button
                onClick={() => {
                  setStart(end);
                  setEnd(start);
                }}
              >
                Swap
              </button>
            </>
          ) : (
            <label>
              Aspect ratio{' '}
              <select
                value={preset}
                onChange={(e) => {
                  const value = e.target.value;
                  setPreset(value);
                  if (value === 'Original') setCrop(full);
                  else if (value !== 'Free') setCrop(centered(cropRatios[value] / aspect));
                }}
              >
                <option>Free</option>
                <option>Original</option>
                {Object.keys(cropRatios).map((label) => (
                  <option key={label}>{label}</option>
                ))}
              </select>
            </label>
          )}
          <span className="crop-dimensions" aria-label="Frame dimensions">
            {Math.round(box.w * asset.width)} × {Math.round(box.h * asset.height)} px
          </span>
        </div>
        <div className="crop-actions">
          <button
            onClick={() =>
              pan ? update(centered(projectRatio)) : setCrop(ratio ? centered(ratio) : full)
            }
          >
            Reset
          </button>
          <button onClick={close}>Cancel</button>
          <button className="crop-apply" onClick={() => void save()}>
            Apply
          </button>
        </div>
      </footer>
    </dialog>
  );
}
