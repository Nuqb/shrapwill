import { useState } from 'react';

export function PinName({
  name,
  save,
  disabled,
}: {
  name: string;
  save: (name: string) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? name;
  const tooLong = new TextEncoder().encode(value.trim()).length > 64;
  function commit() {
    const next = value.trim();
    if (next && !tooLong && next !== name) save(next);
    setDraft(null);
  }
  return (
    <label className="puppet-pin-name">
      Pin name
      <input
        value={value}
        disabled={disabled}
        maxLength={64}
        aria-invalid={tooLong}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      {tooLong && <span>Shorten this name to 64 UTF-8 bytes.</span>}
    </label>
  );
}
