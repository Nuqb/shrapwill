import { useMemo, useState } from 'react';
import { compareNames } from '../../displayOrder';
import type { StaticTitle, Track } from '../../types';
import { InspectorTabs } from '../inspector/InspectorTabs';
import { StaticTitleFields, staticTitleTabs } from './StaticTitleFields';
import { SaveTitlePreset } from './SaveTitlePreset';
import { TrackTitlePicker } from './TrackTitlePicker';
import { TextDefaultPrompt } from './TextDefaultPrompt';
import { useTextDefaultEdit } from './useTextDefaultEdit';
import { useTitleLibrary } from './useTitleLibrary';
import { insertable, type Preset } from '../../services/desktop/captions';

export function TextTrackInspector({ track }: { track: Track }) {
  const [tab, setTab] = useState('Titles');
  const { library, error } = useTitleLibrary();
  const value = track.textDefault ?? library?.defaultStyle;
  return (
    <aside className="inspector panel" aria-label="Text track defaults">
      <header className="text-track-header">
        <h2>Text track defaults</h2>
        {value && (
          <SaveTitlePreset
            key={track.id}
            title={value.title}
            name={track.name}
            seconds={value.seconds}
            placement={value}
            picture={value.picture}
          />
        )}
      </header>
      <InspectorTabs
        label="Text track settings"
        items={staticTitleTabs}
        value={tab}
        onChange={setTab}
      />
      <div
        className={
          'inspector-scroll inspector-surface' + (tab === 'Animation' ? ' animation-layout' : '')
        }
      >
        {error && <p role="alert">{error}</p>}
        {value && (
          <TrackFields
            key={track.id}
            track={track}
            tab={tab}
            saved={value}
            defaultStyle={library?.defaultStyle}
            presets={library?.presets ?? []}
          />
        )}
      </div>
    </aside>
  );
}

function TrackFields({
  track,
  tab,
  saved,
  defaultStyle,
  presets,
}: {
  track: Track;
  tab: string;
  saved: StaticTitle;
  defaultStyle?: StaticTitle;
  presets: Preset[];
}) {
  const serialized = useMemo(() => JSON.stringify(saved), [saved]);
  const { value, setValue, commit, pending, choose, cancel } = useTextDefaultEdit(
    track,
    saved,
    serialized,
  );
  const titles = useMemo(() => presets.filter(insertable).sort(compareNames), [presets]);
  const assigned = useMemo(() => {
    if (saved.presetId) return titles.find((p) => p.id === saved.presetId);
    // Older tracks stored only the settings copied from the library.
    if (serialized !== JSON.stringify(defaultStyle))
      return titles.find((p) => JSON.stringify(p.value) === serialized);
  }, [titles, saved.presetId, serialized, defaultStyle]);
  return (
    <>
      {pending && <TextDefaultPrompt trackName={track.name} choose={choose} cancel={cancel} />}
      <StaticTitleFields
        tab={tab}
        value={value}
        disabled={track.locked}
        setValue={setValue}
        commit={(next) => void commit(next)}
      >
        {track.locked && <p className="inspector-lock-note">Track locked</p>}
        <TrackTitlePicker
          titles={titles}
          current={assigned}
          disabled={track.locked || !defaultStyle}
          apply={(preset) => void commit({ ...preset.value, presetId: preset.id })}
        />
      </StaticTitleFields>
    </>
  );
}
