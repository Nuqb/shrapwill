import { useEffect, useRef, useState } from 'react';
import { Play, SkipBack, SkipForward, UserPlus } from 'lucide-react';
import { CaptionDialog } from './CaptionDialog';
import { isUnsure, timecode, type CaptionSpeaker, type CaptionTrack, type Cue } from './transcript';

type Props = {
  entry: CaptionTrack;
  fps: number;
  play: (start: number, end: number) => void;
  assign: (cue: Cue, speaker: CaptionSpeaker) => void;
  close: () => void;
};

/**
 * Plays each caption whose speaker could not be told apart, one at a time, so the user
 * can say who said it. Each answer is one undoable edit.
 */
export function UnsureSpeakers({ entry, fps, play, assign, close }: Props) {
  // The list is fixed when the dialog opens, so answered captions keep their place.
  const [queue] = useState(() => entry.cues.filter((cue) => isUnsure(cue.speaker)));
  const [index, setIndex] = useState(0);
  const [added, setAdded] = useState<CaptionSpeaker[]>([]);
  const cue = queue[index];
  const people = [...entry.speakers.filter((speaker) => !isUnsure(speaker)), ...added];
  const replay = () => cue && play(cue.start, cue.end);
  const answer = (speaker: CaptionSpeaker) => {
    if (!cue) return;
    assign(cue, speaker);
    setIndex(index + 1);
  };
  // Keys work wherever focus is in the dialog, except while typing a name.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (!cue || event.target instanceof HTMLInputElement) return;
    const person = people[Number(event.key) - 1];
    if (person) answer(person);
    else if (event.key === ' ') replay();
    else if (event.key === 'ArrowRight') setIndex(index + 1);
    else if (event.key === 'ArrowLeft') setIndex(Math.max(0, index - 1));
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);
  useEffect(() => {
    if (cue) play(cue.start, cue.end);
    // Plays each caption once as it comes up; Replay plays it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  if (!cue) {
    return (
      <CaptionDialog title="Unsure speakers" onClose={close}>
        <p>Every caption has a speaker now.</p>
        <div className="dialog-footer">
          <button className="primary" onClick={close}>
            Done
          </button>
        </div>
      </CaptionDialog>
    );
  }
  return (
    <CaptionDialog title="Who said this?" onClose={close}>
      <div className="unsure-speakers">
        <div className="caption-inline unsure-progress">
          <span>
            {index + 1} of {queue.length}
          </span>
          <span className="caption-hint">{timecode(cue.start, fps)}</span>
        </div>
        <blockquote className="unsure-text">{cue.text}</blockquote>
        <button className="unsure-replay" autoFocus onClick={replay}>
          <Play size={14} /> Replay
        </button>
        <div className="unsure-people" role="group" aria-label="Who is speaking">
          {people.map((person, number) => (
            <button key={person.id} onClick={() => answer(person)}>
              {number < 9 && <kbd>{number + 1}</kbd>} {person.name}
            </button>
          ))}
          <NewPerson
            add={(person) => {
              setAdded([...added, person]);
              answer(person);
            }}
          />
        </div>
        <div className="dialog-footer">
          <button disabled={index === 0} onClick={() => setIndex(index - 1)}>
            <SkipBack size={14} /> Back
          </button>
          <button onClick={() => setIndex(index + 1)}>
            Skip <SkipForward size={14} />
          </button>
        </div>
        <p className="caption-hint">
          Press a number to choose, Space to replay, and the arrow keys to move.
        </p>
      </div>
    </CaptionDialog>
  );
}

function NewPerson({ add }: { add: (person: CaptionSpeaker) => void }) {
  const [name, setName] = useState<string>();
  if (name === undefined) {
    return (
      <button onClick={() => setName('')}>
        <UserPlus size={14} /> Someone else
      </button>
    );
  }
  const save = () => {
    const value = name.trim();
    if (value) add({ id: `speaker:${crypto.randomUUID()}`, name: value });
    setName(undefined);
  };
  return (
    <span className="caption-inline">
      <input
        autoFocus
        aria-label="New speaker name"
        maxLength={80}
        placeholder="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
          if (event.key === 'Escape') {
            event.stopPropagation();
            setName(undefined);
          }
        }}
      />
      <button className="primary" disabled={!name.trim()} onClick={save}>
        Add
      </button>
    </span>
  );
}
