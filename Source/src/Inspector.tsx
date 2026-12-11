import { hasVideoEffect } from './features/library/videoEffects';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Clip, Project, Properties, Edit } from './types';
import { useTitleForm, type TitleDraft } from './features/inspector/title/useTitleForm';
import { defaults } from './types';
import { TitlesTab, TitleVideoTab } from './features/inspector/title/TitleInspector';
import { AnimationPanel } from './features/inspector/AnimationPanel';
import { AppliedEffectInspector } from './features/inspector/AppliedEffectInspector';
import { SpeedControls } from './features/inspector/SpeedControls';
import { StillDuration } from './features/inspector/StillDuration';
import { PuppetPanel } from './features/puppet/PuppetPanel';
import { ColorGradingControls } from './features/inspector/ColorGradingControls';
import { AudioInspector } from './features/inspector/AudioInspector';
import { VideoBasic } from './features/inspector/VideoBasic';
import { keyframeCursor } from './features/inspector/keyframes';
import { inspectorTabs } from './features/inspector/clipInspectorTabs';
import { fpsOf } from './types';
import { KeyframePanel } from './features/inspector/keyframePanel/KeyframePanel';
import { useKeyframeStore } from './features/keyframes/keyframeStore';
import { TitleActionsBar } from './features/inspector/title/TitleActionsBar';
import { copyTitleLook } from './features/inspector/title/titleLook';
import { SaveTitlePreset } from './features/captions/SaveTitlePreset';
import { titlePicture } from './features/captions/titlePicture';
export default function Inspector({
  project,
  clip,
  locked,
  edit,
  onDraft,
  onTitleDraft,
  kind,
  onShowTimeline,
  onPlayTitle,
  frame,
  onSeek,
  notice,
}: {
  /** Replaces the locked-track note, such as the agent's changes while reviewing. */
  notice?: ReactNode;
  /** Playhead frame, for keyframe editing. */
  frame?: number;
  onSeek?: (frame: number) => void;
  project: Project;
  clip: Clip | null;
  locked: boolean;
  kind?: string;
  edit: (op: Edit) => Promise<unknown>;
  onDraft: (p: Properties | null) => void;
  onTitleDraft?: (draft: TitleDraft | null) => void;
  onPlayTitle?: (frame: number) => void;
  onShowTimeline?: () => void;
}) {
  const [tab, setTab] = useState('Video'),
    [props, setProps] = useState<Properties>(defaults);
  const scroller = useRef<HTMLDivElement>(null);
  const titleEditor = useTitleForm(clip, locked, edit, (draft) => {
    if (draft) onShowTimeline?.();
    onTitleDraft?.(draft);
  });
  const titleForm = titleEditor?.form;
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [tab, clip?.id]);
  useEffect(() => {
    setProps(clip?.props || defaults);
    onDraft(null);
  }, [clip?.id, clip?.props]);
  const attached = !!clip && hasVideoEffect(clip.props);
  const photo =
    kind !== 'audio' && clip?.mediaId
      ? project.assets.find((a) => a.id === clip.mediaId && a.kind === 'image')
      : undefined;
  const tabs = inspectorTabs(photo ? 'image' : kind, !!clip?.title);
  if (attached && kind !== 'audio') tabs.splice(tabs.indexOf('Video') + 1, 0, 'Effects');
  useEffect(() => {
    if (!attached && tab === 'Effects') setTab('Video');
  }, [attached, tab]);
  useEffect(() => {
    if (kind === 'audio') setTab('Audio');
    else if (clip && !clip.mediaId && !clip.title && attached) setTab('Effects');
    else if (clip?.title) setTab('Titles');
    else setTab((current) => (tabs.includes(current) ? current : 'Video'));
  }, [clip?.id, kind, photo?.id]);
  useEffect(() => {
    const open = (e: Event) => {
      if ((e as CustomEvent<string>).detail === clip?.id) setTab('Effects');
    };
    window.addEventListener('inspect-clip-effect', open);
    return () => window.removeEventListener('inspect-clip-effect', open);
  }, [clip?.id]);
  // Opening a bar on the timeline (or a curve chip) brings the Keyframes tab forward.
  // The request count is global and outlives this panel, so only a request made
  // while the panel is showing opens the tab; a remount must not replay an old one.
  const { openRequest } = useKeyframeStore();
  const handledRequest = useRef(openRequest);
  useEffect(() => {
    if (openRequest === handledRequest.current) return;
    handledRequest.current = openRequest;
    setTab('Keyframes');
  }, [openRequest]);
  const change = (next: Properties) => {
    if (locked) return;
    onShowTimeline?.();
    setProps(next);
    onDraft(next);
  };
  const commit = async (next: Properties) => {
    if (!clip || locked) return;
    if (JSON.stringify(next) === JSON.stringify(clip.props)) {
      onDraft(null);
      return;
    }
    setProps(next);
    await edit({ type: 'properties', id: clip.id, props: next });
    onDraft(null);
  };
  if (!clip) return null;
  const cursor = onSeek
    ? keyframeCursor(clip, frame ?? clip.start, fpsOf(project.fps), onSeek)
    : undefined;
  const form = {
    value: props,
    disabled: locked,
    onChange: change,
    onCommit: (next: Properties) => {
      void commit(next);
    },
  };
  return (
    <aside className="inspector panel">
      <div className="inspector-tabs">
        {tabs.map((name) => (
          <button key={name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
        {tab === 'Titles' && titleForm && !titleForm.title.template && (
          <SaveTitlePreset
            key={clip.id}
            title={titleForm.title}
            name={clip.name}
            seconds={clip.duration / fpsOf(project.fps)}
            placement={
              titleForm.title.caption && props.video?.transformEnabled === false ? defaults : props
            }
            picture={titlePicture(props, fpsOf(project.fps))}
          />
        )}
      </div>
      <div
        className={
          'inspector-scroll inspector-surface' + (tab === 'Animation' ? ' animation-layout' : '')
        }
        ref={scroller}
      >
        {notice ??
          (locked && tab !== 'Audio' && <p className="inspector-lock-note">Track locked</p>)}
        {tab === 'Titles' && titleForm && (
          <TitlesTab
            key={clip.id}
            form={titleForm}
            name={clip.name}
            clipId={clip.id}
            onSlotCommit={titleEditor.commitSlot}
          />
        )}
        {tab === 'Video' && titleForm && <TitleVideoTab picture={form} cursor={cursor} />}
        {tab === 'Video' && !titleForm && (
          <VideoBasic
            form={form}
            cursor={cursor}
            footage={project.assets.some((a) => a.id === clip.mediaId && a.kind === 'video')}
          />
        )}
        {tab === 'Effects' && attached && (
          <AppliedEffectInspector
            key={clip.id + props.originalEffect}
            clip={clip}
            form={form}
            cursor={cursor}
            edit={edit}
          />
        )}
        {tab === 'Puppet' && photo && (
          <PuppetPanel
            key={clip.id + photo.id + (photo.previewPath || photo.path)}
            asset={photo}
            clock={{
              frame: Math.max(0, Math.min(clip.duration - 1, (frame ?? clip.start) - clip.start)),
              duration: clip.duration,
              fps: fpsOf(project.fps),
              seek: (f) => onSeek?.(clip.start + f),
            }}
            form={form}
            play={() => {
              onShowTimeline?.();
              onPlayTitle?.(clip.start);
            }}
          />
        )}
        {tab === 'Speed' && (photo || kind === 'image') && (
          <StillDuration
            key={clip.id}
            clip={clip}
            fps={project.fps}
            disabled={locked}
            edit={edit}
          />
        )}
        {tab === 'Speed' && !photo && kind !== 'image' && (
          <SpeedControls
            key={clip.id}
            clip={clip}
            fps={project.fps}
            disabled={locked || !!clip.title}
          />
        )}
        {tab === 'Animation' && (
          <AnimationPanel
            key={clip.id}
            title={!!clip.title}
            duration={clip.duration}
            form={form}
            fps={project.fps}
            applyTitle={(next) => edit({ type: 'properties', id: clip.id, props: next })}
            play={(offset) => onPlayTitle?.(clip.start + offset)}
          />
        )}
        {tab === 'Color' && <ColorGradingControls {...form} />}
        {tab === 'Keyframes' && (
          <KeyframePanel clip={clip} form={form} fps={fpsOf(project.fps)} cursor={cursor} />
        )}
        {tab === 'Audio' && (
          <AudioInspector project={project} clip={clip} {...form} cursor={cursor} />
        )}
      </div>
      {tab === 'Titles' && titleForm && !titleForm.title.template && (
        <TitleActionsBar
          title={titleForm.title}
          disabled={locked}
          onUseTitle={(source) => {
            const next = copyTitleLook(titleForm.title, source);
            titleForm.onChange(next);
            titleForm.onCommit(next);
          }}
          applyToAll={(scope) => void edit({ type: 'apply_title_style', id: clip.id, scope })}
        />
      )}
    </aside>
  );
}
