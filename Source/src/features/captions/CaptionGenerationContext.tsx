import { createContext, useContext, type ReactNode } from 'react';
import { CaptionConflictPrompt } from './CaptionConflictPrompt';
import { SpeakerTracksPrompt } from './SpeakerTracksPrompt';
import { useCaptionDraft } from './useCaptionDraft';

type CaptionGeneration = ReturnType<typeof useCaptionDraft>;

const CaptionGenerationContext = createContext<CaptionGeneration | null>(null);

/**
 * Keeps caption generation running for the whole editor session, so leaving the Titles
 * tab or working on the timeline does not stop it. The captions are added when it finishes;
 * if captions are already in their place, it asks first whether to replace or keep them.
 */
export function CaptionGenerationProvider({ children }: { children: ReactNode }) {
  const generation = useCaptionDraft();
  return (
    <CaptionGenerationContext.Provider value={generation}>
      {children}
      {generation.speakerTracks && <SpeakerTracksPrompt {...generation.speakerTracks} />}
      {generation.conflict && <CaptionConflictPrompt {...generation.conflict} />}
    </CaptionGenerationContext.Provider>
  );
}

export function useCaptionGeneration() {
  const generation = useContext(CaptionGenerationContext);
  if (!generation) throw Error('useCaptionGeneration needs a CaptionGenerationProvider.');
  return generation;
}
