import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp, Lock, Pencil } from 'lucide-react';
import { useEditor } from '../../app/EditorContext';
import { useDismiss } from '../fields/useDismiss';
import { useDropdownRef } from '../motion/expandCollapse';
import type { VoiceProfile } from '../../services/desktop/captions';
import { fpsOf } from '../../types';
import {
  allSpeakers,
  cueAt,
  everyTrack,
  isUnsure,
  timecode,
  type CaptionSpeaker,
  type CaptionTrack,
  type Cue,
} from './transcript';
import { UnsureSpeakers } from './UnsureSpeakers';
import { useAudition } from './useAudition';
import { useTranscriptEdits } from './useTranscriptEdits';

/**
 * The captions of one caption track, or of all of them together, as a transcript. The
 * timeline stays the source:
 * every change here is an undoable edit of its caption clips.
 */
type Props = {
  tracks: CaptionTrack[];
  /** Saved voices, offered as names when a speaker is renamed. */
  profiles: VoiceProfile[];
};

export function CaptionTranscript({ tracks, profiles }: Props) {
  const { p, frame, playing, selected, selectClips, seekTimeline } = useEditor();
  const [chosen, choose] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const [reviewing, setReviewing] = useState(false);
  const play = useAudition();
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const selectedId = selected.length === 1 ? selected[0] : undefined;
  // With a track for each speaker, the conversation reads in order across all of them.
  const together = useMemo(() => allSpeakers(tracks), [tracks]);
  const lockedCues = useMemo(() => {
    const locked = tracks.filter((item) => item.track.locked);
    return new Set(locked.flatMap((item) => item.cues.map((cue) => cue.clip.id)));
  }, [tracks]);
  const entry = tracks.find((item) => item.track.id === chosen) ?? together ?? tracks[0];
  const edits = useTranscriptEdits(entry, profiles);
  const pick = useCallback(
    (cue: Cue) => {
      selectClips([cue.clip.id]);
      seekTimeline(cue.start);
      setFocus(cue.clip.id);
    },
    [selectClips, seekTimeline],
  );
  // Focus moves to a caption once, when it is picked, not again after each save.
  const focused = useCallback(() => setFocus(undefined), []);
  // Typing into a caption also selects it and moves the playhead there.
  const editing = useCallback(
    (cue: Cue) => {
      selectClips([cue.clip.id]);
      seekTimeline(cue.start);
    },
    [selectClips, seekTimeline],
  );
  const current = entry ? cueAt(entry.cues, frame) : undefined;
  const active = current && frame < current.end ? current.clip.id : undefined;
  useEffect(() => {
    const id = playing ? active : selectedId;
    if (!id) return;
    list.current
      ?.querySelector(`[data-cue="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active, playing, selectedId]);
  // A caption can be given to anyone in the transcript, or to any saved voice.
  const choices = useMemo(() => speakerChoices(entry?.speakers ?? [], profiles), [entry, profiles]);
  useReleaseFocus(panel);
  if (!entry) return null;
  const fps = fpsOf(p.fps);
  const locked = entry.track.locked;
  const colors = new Map(entry.speakers.map((speaker, index) => [speaker.id, index % 6]));
  const unsure = entry.cues.filter((cue) => isUnsure(cue.speaker)).length;
  return (
    <section className="caption-transcript" aria-label="Transcript" ref={panel}>
      <div className="caption-inline">
        <h3>Transcript</h3>
        {tracks.length > 1 && (
          <select
            aria-label="Caption track"
            value={entry.track.id}
            onChange={(event) => choose(event.target.value)}
          >
            <option value={everyTrack}>All speakers</option>
            {tracks.map((item) => (
              <option key={item.track.id} value={item.track.id}>
                {item.track.name}
              </option>
            ))}
          </select>
        )}
        {locked && (
          <span className="caption-hint">
            <Lock size={12} /> Track locked
          </span>
        )}
        {unsure > 0 && !locked && (
          <button
            className="caption-unsure"
            title="Listen to each caption whose speaker is unknown and say who it was"
            onClick={() => setReviewing(true)}
          >
            <CircleHelp size={13} /> {unsure} unsure
          </button>
        )}
      </div>
      <SpeakerNames
        speakers={entry.speakers}
        colors={colors}
        locked={locked}
        everywhere={entry.track.id === everyTrack}
        names={profiles.map((profile) => profile.name)}
        rename={edits.rename}
      />
      <div className="caption-cues" ref={list} role="list">
        {entry.cues.map((cue) => (
          <CueRow
            key={cue.clip.id}
            cue={cue}
            fps={fps}
            color={colors.get(cue.speaker.id) ?? 0}
            active={cue.clip.id === active}
            selected={cue.clip.id === selectedId}
            editable={!lockedCues.has(cue.clip.id)}
            focus={focus === cue.clip.id}
            speakers={choices}
            edits={edits}
            pick={pick}
            focused={focused}
            editing={editing}
          />
        ))}
      </div>
      {reviewing && (
        <UnsureSpeakers
          entry={entry}
          fps={fps}
          play={play}
          assign={edits.assign}
          close={() => setReviewing(false)}
        />
      )}
    </section>
  );
}

/**
 * Gives up the keyboard when the user clicks outside the transcript. The timeline and the
 * preview keep their clicks from moving focus, so a caption field would otherwise keep
 * taking Space and Enter instead of letting them play the timeline.
 */
function useReleaseFocus(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const release = (event: PointerEvent) => {
      const focused = document.activeElement;
      const inside = (node: unknown) => node instanceof Node && panel.current?.contains(node);
      if (focused instanceof HTMLElement && inside(focused) && !inside(event.target)) {
        focused.blur();
      }
    };
    document.addEventListener('pointerdown', release, true);
    return () => document.removeEventListener('pointerdown', release, true);
  }, [panel]);
}

/** The speakers already in the transcript, then the saved voices not among them. */
function speakerChoices(speakers: CaptionSpeaker[], profiles: VoiceProfile[]): CaptionSpeaker[] {
  const saved = profiles.map((profile) => ({ id: `voice:${profile.id}`, name: profile.name }));
  const known = new Set(speakers.map((speaker) => speaker.id));
  return [...speakers, ...saved.filter((voice) => !known.has(voice.id))];
}

function SpeakerNames({
  speakers,
  colors,
  locked,
  everywhere,
  names,
  rename,
}: {
  speakers: CaptionSpeaker[];
  colors: Map<string, number>;
  locked: boolean;
  /** Whether a rename applies to every caption track. */
  everywhere: boolean;
  /** Saved voice names to offer. */
  names: string[];
  rename: (speaker: CaptionSpeaker, name: string) => void;
}) {
  const [editing, setEditing] = useState<{
    speaker: CaptionSpeaker;
    anchor: HTMLButtonElement;
  } | null>(null);
  const where = everywhere ? 'every track' : 'this track';
  return (
    <div className="caption-speaker-names" aria-label="Speakers">
      {speakers.map((speaker) => {
        const active = editing?.speaker.id === speaker.id;
        return (
          <button
            key={speaker.id}
            type="button"
            className={`caption-speaker speaker-${colors.get(speaker.id) ?? 0}${active ? ' is-editing' : ''}`}
            disabled={locked}
            aria-expanded={active}
            title={`Say who ${speaker.name} is on every caption of ${where}`}
            onClick={(event) =>
              setEditing(active ? null : { speaker, anchor: event.currentTarget })
            }
          >
            {speaker.name} <Pencil size={11} />
          </button>
        );
      })}
      {editing && (
        <SpeakerEditor
          speaker={editing.speaker}
          anchor={editing.anchor}
          where={where}
          names={names}
          name={(value) => {
            rename(editing.speaker, value);
            setEditing(null);
          }}
          close={() => setEditing(null)}
        />
      )}
    </div>
  );
}

type SpeakerEditorProps = {
  speaker: CaptionSpeaker;
  anchor: HTMLButtonElement;
  where: string;
  /** Saved voice names to pick from. */
  names: string[];
  name: (value: string) => void;
  close: () => void;
};

function placeSpeakerPopover(anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const width = 256;
  const margin = 8;
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
  const below = window.innerHeight - rect.bottom - margin;
  const above = rect.top - margin;
  return below >= 180 || below >= above
    ? { left, top: rect.bottom + 6, width }
    : { left, bottom: window.innerHeight - rect.top + 6, width };
}

/**
 * Floating popover for naming a speaker: a new name, saved as a voice profile from their
 * captions, or one of the voices already saved.
 */
function SpeakerEditor({ speaker, anchor, where, names, name, close }: SpeakerEditorProps) {
  const [typed, setTyped] = useState('');
  const popover = useRef<HTMLFormElement>(null);
  const popoverRef = useDropdownRef(popover);
  const anchorRef = useRef<HTMLButtonElement | null>(anchor);
  anchorRef.current = anchor;
  useDismiss(true, [popover, anchorRef], close);
  const style = placeSpeakerPopover(anchor);
  return createPortal(
    <form
      ref={popoverRef}
      className="caption-speaker-popover"
      style={style}
      data-expand={'bottom' in style ? 'up' : 'down'}
      role="dialog"
      aria-label={`Rename ${speaker.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (typed.trim()) name(typed);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <div className="caption-speaker-popover-head">
        <strong>{speaker.name}</strong>
        <span>Updates every caption on {where}</span>
      </div>
      <input
        autoFocus
        aria-label={`New voice name for ${speaker.name}`}
        placeholder="New voice name"
        maxLength={80}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {names.length > 0 && (
        <div
          className="caption-speaker-saved"
          role="group"
          aria-label={`Saved voice for ${speaker.name}`}
        >
          <span className="caption-speaker-saved-label">Or pick a saved voice</span>
          <div className="caption-speaker-saved-list">
            {names.map((saved) => (
              <button
                key={saved}
                type="button"
                className="caption-speaker-saved-item"
                onClick={() => name(saved)}
              >
                {saved}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="caption-speaker-popover-actions">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={!typed.trim()}>
          Save voice
        </button>
      </div>
    </form>,
    document.body,
  );
}

type RowProps = {
  cue: Cue;
  fps: number;
  color: number;
  active: boolean;
  selected: boolean;
  editable: boolean;
  focus: boolean;
  speakers: CaptionSpeaker[];
  edits: ReturnType<typeof useTranscriptEdits>;
  pick: (cue: Cue) => void;
  focused: () => void;
  editing: (cue: Cue) => void;
};

const CueRow = memo(function CueRow({ cue, fps, color, ...row }: RowProps) {
  const className = ['caption-cue', row.active && 'active', row.selected && 'selected']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={className} data-cue={cue.clip.id} role="listitem">
      <button className="caption-cue-time" onClick={() => row.pick(cue)} title="Go to this caption">
        {timecode(cue.start, fps)}
      </button>
      {row.editable ? (
        <select
          className={`caption-speaker speaker-${color}`}
          aria-label="Speaker"
          value={cue.speaker.id}
          onChange={(event) => {
            const speaker = row.speakers.find((item) => item.id === event.target.value);
            if (speaker) row.edits.assign(cue, speaker);
            // Hand the keyboard back, so Space and Enter play the timeline again.
            event.currentTarget.blur();
          }}
        >
          {row.speakers.map((speaker) => (
            <option key={speaker.id} value={speaker.id}>
              {speaker.name}
            </option>
          ))}
        </select>
      ) : (
        <span className={`caption-speaker speaker-${color}`}>{cue.speaker.name}</span>
      )}
      {row.editable ? (
        <CueText
          cue={cue}
          focus={row.focus}
          focused={() => {
            row.focused();
            if (!row.selected) row.editing(cue);
          }}
          commit={(text) => row.edits.text(cue, text)}
        />
      ) : (
        <p className="caption-cue-text" onClick={() => row.pick(cue)}>
          {cue.text}
        </p>
      )}
    </div>
  );
});

function CueText({
  cue,
  focus,
  focused,
  commit,
}: {
  cue: Cue;
  focus: boolean;
  focused: () => void;
  commit: (text: string) => boolean;
}) {
  return (
    <textarea
      data-project-text
      key={cue.text}
      className="caption-cue-text"
      aria-label="Caption text"
      autoFocus={focus}
      rows={1}
      maxLength={2000}
      defaultValue={cue.text}
      onFocus={focused}
      onBlur={(event) => {
        if (!commit(event.target.value)) event.target.value = cue.text;
      }}
      onKeyDown={(event) => {
        // Escape restores the caption; Enter keeps the change (Shift+Enter adds a line).
        if (event.key === 'Escape') {
          event.currentTarget.value = cue.text;
          event.currentTarget.blur();
        } else if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
