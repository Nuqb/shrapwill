import { CursorMenu, TextMenu } from './ToolMenus';
import { ConnectedClipsIcon, ModeIcon } from './ModeIcon';
import { CropTool } from './CropTool';
import { dropdownMotion } from '../motion/expandCollapse';
import {
  Scissors,
  Trash2,
  Link2,
  Plus,
  ZoomIn,
  ZoomOut,
  Maximize,
  ChevronDown,
  SquareSplitHorizontal,
} from 'lucide-react';
import { useRef } from 'react';
import { ToolButton } from '../../ShortcutUI';
import { useDismiss } from '../fields/useDismiss';
import { useTimeline } from './context';
import { KeyframeViewMenu } from './keyframeLanes/KeyframeViewMenu';

export function AddTrackMenu() {
  const { setTrackMenu, trackMenu, edit } = useTimeline();
  // The toggle button sits inside this wrapper, so pressing it still toggles normally.
  const wrapper = useRef<HTMLDivElement>(null);
  useDismiss(trackMenu, [wrapper], () => setTrackMenu(false));

  return (
    <div className="track-add" ref={wrapper}>
      <ToolButton action="track_menu" onClick={() => setTrackMenu(!trackMenu)}>
        <Plus size={16} />
        <ChevronDown size={11} />
      </ToolButton>
      {trackMenu && (
        <div ref={dropdownMotion} className="small-menu">
          {(['video', 'audio', 'text'] as const).map((kind) => (
            <button
              key={kind}
              onClick={() => {
                void edit({ type: 'add_track', kind });
                setTrackMenu(false);
              }}
            >
              Add {kind} track
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TimelineZoom() {
  const { changeZoom, zoom, fitZoom, minZoom, maxZoom } = useTimeline();

  return (
    <div className="zoom-controls">
      <ToolButton action="zoom_out" onClick={() => changeZoom(zoom / 1.3)}>
        <ZoomOut size={16} />
      </ToolButton>
      <input
        aria-label="Timeline zoom"
        type="range"
        min={minZoom}
        max={maxZoom}
        step="any"
        value={zoom}
        onChange={(e) => changeZoom(+e.target.value)}
      />
      <ToolButton action="zoom_in" onClick={() => changeZoom(zoom * 1.3)}>
        <ZoomIn size={16} />
      </ToolButton>
      <ToolButton action="zoom_fit" onClick={() => changeZoom(fitZoom)}>
        <Maximize size={15} />
      </ToolButton>
    </div>
  );
}

export function EditTools() {
  const { tool, onToolChange, split, total, remove, selected, selectedTracks, detach } =
    useTimeline();

  return (
    <div className="tool-group">
      <CursorMenu />
      <ToolButton
        action="tool_razor"
        className={tool === 'razor' ? 'active-tool' : ''}
        aria-pressed={tool === 'razor'}
        onClick={() => onToolChange('razor')}
        description="Click a clip to cut it. Shift+click cuts all unlocked tracks."
      >
        <Scissors size={17} />
      </ToolButton>
      <TextMenu />
      <ToolButton action="split" onClick={split} disabled={!total}>
        <SquareSplitHorizontal size={17} />
      </ToolButton>
      <ToolButton
        action="delete"
        onClick={() => remove(false)}
        disabled={!selected.length && !selectedTracks.length}
      >
        <Trash2 size={17} />
      </ToolButton>
      <ToolButton action="detach_audio" onClick={detach} disabled={selected.length !== 1}>
        <Link2 size={17} />
      </ToolButton>
      <CropTool />
    </div>
  );
}

export function TimelineModes() {
  const { snap, onSnapChange, project, onMagneticChange, mainTrack, edit } = useTimeline();

  return (
    <div className="tool-group">
      <ToolButton
        action="snapping"
        className={snap ? 'toggled' : ''}
        aria-pressed={snap}
        onClick={() => onSnapChange(!snap)}
      >
        <ModeIcon mode="snap" enabled={snap} />
      </ToolButton>
      <ToolButton
        action="magnetic_timeline"
        className={project.magneticTimeline ? 'toggled magnetic-toggle' : 'magnetic-toggle'}
        aria-pressed={project.magneticTimeline}
        onClick={onMagneticChange}
        description={`${project.magneticTimeline ? 'On' : 'Off'} · Close gaps on ${mainTrack?.name || 'the main video track'}. Linked audio follows. Other tracks stay in place unless Connected clips is on.`}
      >
        <ModeIcon mode="magnetic" enabled={project.magneticTimeline} />
      </ToolButton>
      <ToolButton
        action="auto_ripple"
        className={project.autoRipple ? 'toggled' : ''}
        aria-pressed={!!project.autoRipple}
        onClick={() => void edit({ type: 'set_auto_ripple', enabled: !project.autoRipple })}
        description="Shift following clips when inserting, trimming or deleting. Locked tracks stay in place."
      >
        <ModeIcon mode="ripple" enabled={!!project.autoRipple} />
      </ToolButton>
      <ToolButton
        action="connected_clips"
        className={project.connectedClips ? 'toggled' : ''}
        aria-pressed={!!project.connectedClips}
        onClick={() => void edit({ type: 'set_connected_clips', enabled: !project.connectedClips })}
        description={`${project.connectedClips ? 'On' : 'Off'} · Clips on other tracks stay attached to the ${mainTrack?.name || 'main video track'} clip they sit over and move with it.`}
      >
        <ConnectedClipsIcon />
      </ToolButton>
    </div>
  );
}

export function TimelineToolbar() {
  return (
    <div className="timeline-tools">
      <EditTools />
      <div className="divider-v" />
      <AddTrackMenu />
      <div className="timeline-tools-spacer" />
      <TimelineModes />
      <KeyframeViewMenu />
      <TimelineZoom />
    </div>
  );
}
