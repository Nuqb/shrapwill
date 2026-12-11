import { ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { importTexture, textureTiles } from './textureTiles';
export function TextureGrid({
  active,
  choose,
}: {
  active?: string;
  choose: (image: string) => void;
}) {
  const [tiles] = useState(textureTiles),
    [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null),
    ticket = useRef(0);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const pick = (image: string) => {
    ticket.current++;
    setError('');
    choose(image);
  };
  const load = async (file?: File) => {
    if (!file) return;
    const id = ++ticket.current;
    try {
      const image = await importTexture(file);
      if (id === ticket.current) pick(image);
    } catch (e) {
      if (id === ticket.current)
        setError(e instanceof Error ? e.message : 'Unable to read this image.');
    }
  };
  const custom =
    active && !tiles.some((t) => t.image === active)
      ? [{ name: 'Imported texture', image: active }]
      : [];
  return (
    <>
      <div className="cp-textures">
        <input
          ref={input}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            void load(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          title="Import texture"
          aria-label="Import texture"
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={17} />
        </button>
        {[...custom, ...tiles].map((t) => (
          <button
            key={t.name}
            type="button"
            aria-label={t.name}
            aria-pressed={t.image === active}
            title={t.name}
            style={{ backgroundImage: `url("${t.image}")` }}
            onClick={() => pick(t.image)}
          />
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
