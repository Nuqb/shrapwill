import type { ReactNode, Ref } from 'react';

const line = '#a1a9ae';
const fill = '#373f44';

function Frame({ transform, outline = true }: { transform?: string; outline?: boolean }) {
  return (
    <rect
      x="-24"
      y="-16"
      width="48"
      height="32"
      transform={transform}
      fill={fill}
      stroke={outline ? line : 'none'}
      strokeWidth="1.3"
    />
  );
}

// A dotted tail keeps the arrow readable beside the destination frame.
function Arrow({ transform }: { transform: string }) {
  return (
    <g transform={transform} fill="none" stroke={line} strokeWidth="2.4">
      <path d="M0 0h11" strokeDasharray="2.5 3" />
      <path d="M12 0h12m-6-6 6 6-6 6" />
    </g>
  );
}

function Spiral({ outward }: { outward: boolean }) {
  return (
    <g
      transform={outward ? 'translate(100 0) scale(-1 1)' : undefined}
      fill="none"
      stroke={line}
      strokeWidth="1.3"
    >
      {[0, 90, 180, 270].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 50 32)`}
          d="M37 9c8-8 20-5 20 4m-3-3 3 3 3-3"
        />
      ))}
    </g>
  );
}

function ZoomCorners({ inward }: { inward: boolean }) {
  return (
    <g fill="none" stroke={line} strokeWidth="1.7">
      {['scale(1 1)', 'scale(-1 1)', 'scale(1 -1)', 'scale(-1 -1)'].map((scale) => (
        <g key={scale} transform={'translate(50 32) ' + scale}>
          <path d="M-34-23l6 4" strokeDasharray="2 2" />
          <path d={inward ? 'M-28-19l12 9m-7 0h7v-7' : 'M-16-10l-12-9m7 0h-7v7'} />
        </g>
      ))}
    </g>
  );
}

const tiltedFrame = (
  <g transform="rotate(-16)">
    <Frame transform="scale(.5)" />
    <rect x="-4" y="-3" width="8" height="6" fill="none" stroke={line} />
  </g>
);
const zoomFrame = <Frame transform="scale(.56 .48)" />;
const icons: Record<string, { guide: ReactNode; picture: ReactNode }> = {
  'fade in': {
    guide: <path d="M24 20v33h48" fill="none" stroke="#41494e" strokeWidth="2.6" />,
    picture: <Frame transform="translate(3 -2)" />,
  },
  'fade out': {
    guide: <path d="M24 20v33h48" fill="none" stroke={line} strokeWidth="2.6" />,
    picture: <Frame transform="translate(3 -2)" outline={false} />,
  },
  pause: {
    guide: (
      <>
        <Arrow transform="translate(5 32)" />
        <Arrow transform="translate(65 32)" />
      </>
    ),
    picture: <path d="M-5-10v20M5-10v20" stroke={line} strokeWidth="3" />,
  },
  'slide right': {
    guide: <Arrow transform="translate(8 32)" />,
    picture: <Frame transform="translate(16 0)" />,
  },
  'slide left': {
    guide: <Arrow transform="translate(92 32) rotate(180)" />,
    picture: <Frame transform="translate(-16 0)" />,
  },
  'slide up': {
    guide: <Arrow transform="translate(50 57) rotate(-90) scale(.66)" />,
    picture: <Frame transform="translate(0 -9) scale(.94)" />,
  },
  'slide down': {
    guide: <Arrow transform="translate(50 7) rotate(90) scale(.66)" />,
    picture: <Frame transform="translate(0 9) scale(.94)" />,
  },
  'vortex in': { guide: <Spiral outward={false} />, picture: tiltedFrame },
  'vortex out': { guide: <Spiral outward />, picture: tiltedFrame },
  'zoom in': { guide: <ZoomCorners inward />, picture: zoomFrame },
  'zoom out': { guide: <ZoomCorners inward={false} />, picture: zoomFrame },
};

export function KeyframeArt({ name, picture }: { name: string; picture: Ref<SVGGElement> }) {
  const icon = icons[name.toLowerCase()];
  return (
    <>
      <g className="keyframe-direction-guide">{icon?.guide}</g>
      <g ref={picture} className="keyframe-moving-picture" transform="translate(50 32)">
        {icon?.picture ?? <Frame />}
      </g>
    </>
  );
}
