import { useState } from 'react';
import { Tab } from '../config';
import type { PreviewSource } from '../../types';
import { defaultPresetTuning } from '../actions/presetTuning';
/** Which part of the Titles library is showing. */
export type TitleSection = 'built-in' | 'custom' | 'voices' | 'captions';

export function useLibraryState() {
  const [tab, setTab] = useState<Tab>('Media');
  const [search, setSearch] = useState('');
  const [titlePreset, setTitlePreset] = useState('plain');
  const [titleSection, setTitleSection] = useState<TitleSection>('built-in');
  const [source, setSource] = useState<PreviewSource | null>(null);
  const [presetTuning, setPresetTuning] = useState(defaultPresetTuning);
  return {
    tab,
    setTab,
    search,
    setSearch,
    titlePreset,
    setTitlePreset,
    titleSection,
    setTitleSection,
    source,
    setSource,
    presetTuning,
    setPresetTuning,
  };
}
