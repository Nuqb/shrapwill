import snapIcon from './icons/snap.png';
import magneticIcon from './icons/magnetic.png';
import rippleOff from './icons/ripple-off.png';
import rippleOn from './icons/ripple-on.png';

const icons = { snap: snapIcon, magnetic: magneticIcon, ripple: rippleOff };

export function ModeIcon({ mode, enabled }: { mode: keyof typeof icons; enabled: boolean }) {
  const image = mode === 'ripple' && enabled ? rippleOn : icons[mode];
  return (
    <span
      aria-hidden="true"
      className="timeline-mode-icon"
      style={{ maskImage: `url("${image}")` }}
    />
  );
}

/** Two clips of different lengths on separate tracks, joined by a connector. */
export function ConnectedClipsIcon() {
  return (
    <svg
      className="timeline-mode-svg"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="2.75" y="2.75" width="8.5" height="4.5" rx="1.25" />
      <rect x="2.75" y="12.75" width="14.5" height="4.5" rx="1.25" />
      <path d="M7 7.25v5.5" />
      <circle cx="7" cy="7.25" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="7" cy="12.75" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}
