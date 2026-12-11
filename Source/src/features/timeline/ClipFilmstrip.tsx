import type { Clip, MediaAsset } from '../../types';
import { assetUrl } from '../../bridge';
import { filmstripTiles, stripFrame, type Span } from './clipArtwork';

/**
 * Frames from across the clip's source range, or the poster while artwork prepares.
 * `height` follows the track height so taller tracks show larger frames.
 */
export function ClipFilmstrip({
  asset,
  clip,
  span,
  ppf,
  fps,
  height,
}: {
  asset: MediaAsset;
  clip: Clip;
  span: Span;
  ppf: number;
  fps: number;
  height: number;
}) {
  const strip = asset.analysis?.filmstrip;
  const poster = asset.thumbnailPath ? `url("${assetUrl(asset.thumbnailPath)}")` : undefined;
  if (!strip?.chunks?.length) {
    if (!poster) return null;
    return <div className="clip-thumbnails" style={{ height, backgroundImage: poster }} />;
  }
  const tileWidth = (height * strip.tileWidth) / strip.tileHeight;
  return (
    <div className="clip-thumbnails filmstrip" aria-hidden="true" style={{ height }}>
      {filmstripTiles(strip, { asset, clip, ppf, fps }, tileWidth, span).map((tile) => (
        <span key={tile.x} style={{ left: tile.x, width: tileWidth, ...tileImage(tile.frame) }} />
      ))}
    </div>
  );

  /** A frame from its chunk image, or the poster while that chunk prepares. */
  function tileImage(frame: number): React.CSSProperties {
    const at = stripFrame(strip!, frame);
    if (!at) return { backgroundImage: poster, backgroundSize: 'cover', opacity: 0.6 };
    return {
      backgroundImage: `url("${assetUrl(at.path)}")`,
      backgroundSize: `${at.count * tileWidth}px ${height}px`,
      backgroundPosition: `${-at.slot * tileWidth}px 0`,
    };
  }
}
