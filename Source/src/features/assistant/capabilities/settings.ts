import { saveTheme, themes, type ThemeId } from '../../../services/themes';
import { keyframeStore } from '../../keyframes/keyframeStore';
import { saveZoomAnchor } from '../../../services/timelineZoom';
import {
  isTitleUpdateMode,
  saveTitleUpdateMode,
  titleUpdateModes,
} from '../../../services/textTrackDefaults';
import { getTranscription, saveTranscription } from '../../../services/desktop/transcription';
import { assignBindings, commands, type ActionId } from '../../../shortcuts';
import { obj, readList, readString, str } from './schema';
import { ToolError, type AgentContext, type Capability } from './types';

const settingNames = [
  'theme',
  'zoom_anchor',
  'keyframe_visibility',
  'keyframe_rows',
  'text_track_defaults',
  'shortcut',
  'caption_provider',
  'caption_language',
  'rebuild_preview_media',
] as const;
type Setting = (typeof settingNames)[number];

async function change(ctx: AgentContext, setting: Setting, input: Record<string, unknown>) {
  switch (setting) {
    case 'theme': {
      const value = readString(input, 'value') as ThemeId;
      if (!themes.some((t) => t.id === value))
        throw new ToolError(`Themes: ${themes.map((t) => t.id).join(', ')}.`);
      saveTheme(value);
      return `Accent colour set to ${value}.`;
    }
    case 'keyframe_rows':
    case 'keyframe_visibility': {
      const value = readString(input, 'value');
      if (value !== 'always' && value !== 'selected')
        throw new ToolError('Use always or selected.');
      if (setting === 'keyframe_rows') {
        keyframeStore.setRowsAlways(value === 'always');
        return value === 'always'
          ? 'Showing expanded rows for all keyed clips.'
          : 'Showing expanded rows for selected clips.';
      }
      keyframeStore.setVisibility(value);
      return value === 'always'
        ? 'Showing keyframe markers on all clips.'
        : 'Showing keyframe markers on selected clips.';
    }
    case 'zoom_anchor': {
      const value = readString(input, 'value');
      if (value !== 'playhead' && value !== 'pointer')
        throw new ToolError('Use playhead or pointer.');
      saveZoomAnchor(value);
      return `Ctrl + wheel zoom now keeps the ${value} in place.`;
    }
    case 'text_track_defaults': {
      const value = readString(input, 'value');
      if (!isTitleUpdateMode(value)) throw new ToolError('Use ask, existing or future.');
      saveTitleUpdateMode(value);
      return `Text track defaults: ${titleUpdateModes[value]}.`;
    }
    case 'shortcut': {
      const action = readString(input, 'action') as ActionId;
      if (!(action in commands)) throw new ToolError('Unknown action id.');
      const keys = readList<string>(input, 'keys');
      const next = assignBindings(ctx.editor().bindings, action, keys);
      ctx.editor().commitShortcuts(next);
      return `${commands[action].name}: ${keys.join(', ') || 'no shortcut'}.`;
    }
    case 'caption_provider':
    case 'caption_language': {
      const view = await getTranscription();
      const value = readString(input, 'value');
      const key = setting === 'caption_provider' ? 'provider' : 'language';
      await saveTranscription({ ...view.settings, [key]: value });
      return `Caption ${key} set to ${value}.`;
    }
    case 'rebuild_preview_media':
      await ctx.editor().changeQuality(ctx.editor().quality);
      return 'Preview media is being rebuilt.';
  }
}

export const settingsCapabilities: Capability[] = [
  {
    name: 'change_setting',
    domain: 'settings',
    description:
      'Changes an app setting the user asked about: theme (accent colour id), zoom_anchor (playhead or pointer), keyframe_visibility (on-clip markers: always or selected), keyframe_rows (expanded bars and graphs: always or selected), text_track_defaults (ask, existing or future), shortcut (action id and keys such as ["Ctrl+Shift+K"]), caption_provider (local or a cloud service id; the user enters API keys), caption_language (auto or a language code) or rebuild_preview_media. The agent’s own settings are not available.',
    schema: obj(
      {
        setting: str('Setting to change.', settingNames),
        value: str('New value, for settings with one value.'),
        action: str('Action id, for shortcut.'),
        keys: {
          type: 'array',
          items: { type: 'string' },
          description: 'Key combinations, for shortcut.',
        },
      },
      ['setting'],
    ),
    risk: 'confirm',
    summary: (input) =>
      `Change the ${String(input.setting).replace(/_/g, ' ')} setting${input.value ? ` to ${String(input.value)}` : ''}`,
    run: async (ctx, input) => {
      const setting = readString(input, 'setting') as Setting;
      if (!settingNames.includes(setting))
        throw new ToolError(`Settings: ${settingNames.join(', ')}.`);
      return change(ctx, setting, input);
    },
  },
];
