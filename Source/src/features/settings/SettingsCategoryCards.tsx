import {
  ChevronRight,
  Keyboard,
  Palette,
  Download,
  SlidersHorizontal,
  Captions,
  Bot,
} from 'lucide-react';
import type { SettingsCategory } from './useSettingsNavigation';

export function SettingsCategoryCards({
  onCategory,
}: {
  onCategory: (category: Exclude<SettingsCategory, 'home'>) => void;
}) {
  return (
    <div className="settings-categories">
      <button className="settings-category" onClick={() => onCategory('updates')}>
        <Download size={25} />
        <strong>Updates</strong>
        <ChevronRight size={18} />
      </button>
      <button className="settings-category" onClick={() => onCategory('shortcuts')}>
        <Keyboard size={25} />
        <strong>Keyboard shortcuts</strong>
        <ChevronRight size={18} />
      </button>
      <button className="settings-category" onClick={() => onCategory('appearance')}>
        <Palette size={25} />
        <strong>Appearance</strong>
        <ChevronRight size={18} />
      </button>
      <button className="settings-category" onClick={() => onCategory('timeline')}>
        <SlidersHorizontal size={25} />
        <strong>Timeline</strong>
        <ChevronRight size={18} />
      </button>
      <button className="settings-category" onClick={() => onCategory('captions')}>
        <Captions size={25} />
        <strong>Captions &amp; speech</strong>
        <ChevronRight size={18} />
      </button>
      <button className="settings-category" onClick={() => onCategory('agent')}>
        <Bot size={25} />
        <strong>Henry</strong>
        <ChevronRight size={18} />
      </button>
    </div>
  );
}
