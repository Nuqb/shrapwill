import { useState } from 'react';
import { Play } from 'lucide-react';
import type { VoiceAnswer, VoiceProfile } from '../../services/desktop/captions';
import { longestCue } from './transcript';
import type { SpeakerPrompt } from './useVoicePrompts';

type Props = {
  prompts: SpeakerPrompt[];
  profiles: VoiceProfile[];
  busy: boolean;
  play: (start: number, end: number) => void;
  name: (prompt: SpeakerPrompt, answer: VoiceAnswer) => void;
  dismiss: (prompt: SpeakerPrompt) => void;
};

/** Asks who each unrecognised voice is; answers are saved to voice profiles on this PC. */
export function SpeakerPrompts({ prompts, ...actions }: Props) {
  if (!prompts.length) return null;
  return (
    <section className="caption-voices" aria-label="Who is speaking">
      <h3>Who is this?</h3>
      <p className="caption-hint">
        Listen to each voice and name it. Named voices are recognised automatically the next time
        you generate captions on this PC.
      </p>
      {prompts.map((prompt) => (
        <VoiceQuestion key={prompt.id} prompt={prompt} {...actions} />
      ))}
    </section>
  );
}

function VoiceQuestion({
  prompt,
  profiles,
  busy,
  play,
  name,
  dismiss,
}: Omit<Props, 'prompts'> & { prompt: SpeakerPrompt }) {
  const [label, setLabel] = useState('');
  const sample = longestCue(prompt.track.cues, prompt.id);
  const suggestion = prompt.suggestion;
  const locked = prompt.track.track.locked;
  const disabled = busy || locked;
  return (
    <div className="caption-voice">
      <div className="caption-inline">
        <strong>{prompt.speaker.name}</strong>
        {sample && (
          <button
            aria-label={`Play a sample of ${prompt.speaker.name}`}
            onClick={() => play(sample.start, sample.end)}
          >
            <Play size={13} /> Play sample
          </button>
        )}
        <button className="caption-voice-skip" disabled={busy} onClick={() => dismiss(prompt)}>
          Skip
        </button>
      </div>
      {locked && <p className="caption-hint">Unlock the caption track to name this voice.</p>}
      {suggestion && (
        <div className="caption-inline">
          <span>Sounds like {suggestion.name}.</span>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => name(prompt, { type: 'profile', id: suggestion.id })}
          >
            Yes, it’s {suggestion.name}
          </button>
        </div>
      )}
      <div className="caption-inline">
        {profiles.length > 0 && (
          <select
            aria-label={`Saved voice for ${prompt.speaker.name}`}
            disabled={disabled}
            value=""
            onChange={(event) => {
              if (event.target.value) name(prompt, { type: 'profile', id: event.target.value });
            }}
          >
            <option value="">Choose a saved voice</option>
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
        )}
        <form
          className="caption-inline"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim()) name(prompt, { type: 'new', name: label });
          }}
        >
          <input
            aria-label={`New name for ${prompt.speaker.name}`}
            placeholder="New name"
            maxLength={80}
            disabled={disabled}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
          <button disabled={disabled || !label.trim()}>Save voice</button>
        </form>
      </div>
    </div>
  );
}
