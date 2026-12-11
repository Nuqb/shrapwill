import type { Title } from '../../../types';
import { ChevronDown } from 'lucide-react';

type Props = {
  title: Title;
  disabled: boolean;
  onChange: (title: Title) => void;
  onSlotCommit: (slot: string, text: string) => void;
};
// Layered titles keep their design; only their editable text slots change.
export function TemplateSlots({ title, disabled, onChange, onSlotCommit }: Props) {
  const template = title.template!;
  const setSlot = (id: string, text: string) =>
    onChange({
      ...title,
      template: {
        ...template,
        slots: (template.slots ?? []).map((slot) => (slot.id === id ? { ...slot, text } : slot)),
      },
    });
  return (
    <div className="property-section">
      <h4>
        <ChevronDown size={13} /> Text
      </h4>
      {(template.slots ?? []).map((slot) => (
        <label key={slot.id} className="title-slot-field">
          <span>{slot.label || 'Text'}</span>
          <textarea
            data-project-text
            aria-label={slot.label || 'Title text'}
            value={slot.text}
            disabled={disabled}
            maxLength={2000}
            onChange={(e) => setSlot(slot.id, e.target.value)}
            onBlur={(e) => onSlotCommit(slot.id, e.target.value)}
          />
        </label>
      ))}
      <p className="field-note">This animated title keeps its design; edit its text here.</p>
    </div>
  );
}
