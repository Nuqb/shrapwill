import {
  applyCaptions,
  captionConflicts,
  discardCaptions,
  fetchCaptions,
  getTitleLibrary,
  startCaptions,
} from '../../../services/desktop/captions';
import { exportSrt } from '../../../services/desktop/assistant';
import { captionCues } from '../../captions/captionCues';
import { describeChanges } from '../changes';
import {
  anyObject,
  bool,
  int,
  list,
  obj,
  readBool,
  readList,
  readNumber,
  readObject,
  readOptionalString,
  readString,
  str,
} from './schema';
import { ToolError, type AgentContext, type Capability } from './types';
import { job } from './wait';

const json = (value: unknown) => JSON.stringify(value);

/** Transcribes speech with the user's caption settings; the draft is discarded by the caller. */
async function transcribe(ctx: AgentContext, input: Record<string, unknown>) {
  const selection = input.clipIds === undefined ? [] : readList<string>(input, 'clipIds');
  const speakers = input.speakerCount === undefined ? null : readNumber(input, 'speakerCount');
  const generation = await startCaptions(
    selection,
    readBool(input, 'identifySpeakers', false),
    speakers,
    ctx.workspace,
  );
  try {
    await job(ctx, generation.job, 'Transcribing');
    const draft = await fetchCaptions(generation.token, ctx.workspace);
    return { token: generation.token, draft };
  } catch (problem) {
    void discardCaptions(generation.token).catch(() => {});
    throw problem;
  }
}

function readExisting(input: Record<string, unknown>): 'replace' | 'keep' | undefined {
  const existing = readOptionalString(input, 'existing');
  if (existing === undefined || existing === 'replace' || existing === 'keep') return existing;
  throw new ToolError('existing must be "replace" or "keep".');
}

/** The tracks chosen by speaker name, keyed by the speaker ids the captions carry. */
function speakerTracks(
  input: Record<string, unknown>,
  cues: { speaker: { id: string; name: string } }[],
) {
  if (input.speakerTracks === undefined) return undefined;
  const chosen: Record<string, string> = {};
  for (const [name, track] of Object.entries(readObject(input, 'speakerTracks'))) {
    const cue = cues.find((cue) => cue.speaker.name.toLowerCase() === name.trim().toLowerCase());
    if (!cue) throw new ToolError(`No speaker is called ${name}.`);
    if (typeof track !== 'string') throw new ToolError('Each speaker needs a track id.');
    chosen[cue.speaker.id] = track;
  }
  return chosen;
}

const transcribeFields = {
  clipIds: list('Only these clips; omit for the whole timeline.', { type: 'string' }),
  identifySpeakers: bool('Detect who is speaking (default false).'),
  speakerCount: int('How many people speak, when known.'),
};

export const captionCapabilities: Capability[] = [
  {
    name: 'generate_captions',
    domain: 'captions',
    description:
      'Transcribes speech on the timeline (or in the given clips) with the user’s caption settings and adds timed captions on a text track, or on a track for each speaker. Takes a while for long projects. Restyle the result with style_caption_track and set_caption_speaker edits.',
    schema: obj({
      ...transcribeFields,
      trackId: str('Existing text track for the captions; omit for a new one.'),
      perSpeaker: bool(
        'Put each speaker’s captions on the text track named after them, in that track’s default text, making a track for anyone without one (default false). Do not combine with trackId.',
      ),
      speakerTracks: anyObject(
        'With perSpeaker, the text track for a speaker, by speaker name: {"Speaker 1": trackId}. Speakers left out go to the track with their name, or a new one.',
      ),
      existing: str(
        'What to do where a new caption overlaps one already on its track: "replace" removes the old captions there, "keep" leaves the new one out. Pass it whenever the destination track may already have captions; without it, an overlap adds nothing and the transcription is lost.',
      ),
    }),
    risk: 'safe',
    run: async (ctx, input) => {
      const before = await ctx.snapshot();
      const { token, draft } = await transcribe(ctx, input);
      try {
        if (!draft.lines.length) throw new ToolError('No speech was found.');
        const library = await getTitleLibrary();
        const cues = captionCues(draft, token, library.defaultStyle);
        const placement = {
          trackId: readOptionalString(input, 'trackId'),
          bySpeaker: readBool(input, 'perSpeaker', false),
          existing: readExisting(input),
          speakerTracks: speakerTracks(input, cues),
        };
        const clash = placement.existing
          ? 0
          : await captionConflicts(cues, placement, ctx.workspace);
        if (clash) {
          throw new ToolError(
            `${clash} of the ${cues.length} new captions overlap captions already on the track. Nothing was added. Ask the user, then call again with existing "replace" or "keep".`,
          );
        }
        const after = await ctx.apply(await applyCaptions(token, cues, placement, ctx.workspace));
        const changes = describeChanges(before, after);
        return json({
          captions: cues.length,
          speakers: draft.speakers.map((s) => s.name),
          addedTracks: changes.addedTracks,
        });
      } finally {
        void discardCaptions(token).catch(() => {});
      }
    },
  },
  {
    name: 'get_transcript',
    domain: 'captions',
    footage: true,
    description:
      'Transcribes speech without changing the project and returns the lines with timeline seconds and speakers, so you can find moments by what is said. Uses the user’s caption settings.',
    schema: obj(transcribeFields),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const { token, draft } = await transcribe(ctx, input);
      void discardCaptions(token).catch(() => {});
      const names = new Map(draft.speakers.map((s) => [s.index, s.name]));
      return json(
        draft.lines.map((line) => ({
          start: line.start,
          end: line.end,
          text: line.text,
          ...(line.speaker === null ? {} : { speaker: names.get(line.speaker) }),
        })),
      );
    },
  },
  {
    name: 'export_captions',
    domain: 'captions',
    description: 'Saves the project’s captions as a SubRip (.srt) subtitle file at a full path.',
    schema: obj({ path: str('Full path ending in .srt.') }, ['path']),
    risk: 'confirm',
    summary: (input) => `Save captions to ${String(input.path)}`,
    run: async (_ctx, input) => {
      const path = readString(input, 'path');
      if (!/\.srt$/i.test(path)) throw new ToolError('The path must end in .srt.');
      await exportSrt(path);
      return `Captions saved to ${path}.`;
    },
  },
];
