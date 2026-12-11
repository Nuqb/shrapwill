import type { CaptionCue, CaptionDraft, StaticTitle } from '../../services/desktop/captions';

/** Labels each line with its detected speaker, in a recognised voice's style when there is one. */
export function captionCues(draft: CaptionDraft, token: string, style: StaticTitle): CaptionCue[] {
  const speakers = new Map(draft.speakers.map((speaker) => [speaker.index, speaker]));
  return draft.lines.map((line) => {
    const speaker = line.speaker === null ? undefined : speakers.get(line.speaker);
    return {
      start: line.start,
      end: line.end,
      text: line.text,
      speaker: speaker
        ? { id: speaker.id, name: speaker.name }
        : { id: `${token}:unknown`, name: 'Unassigned' },
      style: speaker?.style ?? style,
    };
  });
}
