import type { TeamDef } from '../game/types';

interface TeamJerseyProps {
  team: TeamDef;
  size?: number;
}

export function TeamJersey({ team, size = 68 }: TeamJerseyProps) {
  const isLight =
    team.primary.toLowerCase() === '#f8fafc' ||
    team.primary.toLowerCase() === '#ffffff' ||
    team.primary.toLowerCase() === '#eab308';
  const numColor = isLight ? '#0f172a' : '#ffffff';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      aria-label={`${team.name} 유니폼`}
      className="drop-shadow-lg shrink-0"
    >
      <defs>
        <clipPath id={`kit-${team.id}`}>
          <path d="M24 12 L56 12 L72 26 L61 37 L55 31 L55 70 L25 70 L25 31 L19 37 L8 26 Z" />
        </clipPath>
        <linearGradient id={`shade-${team.id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.45" />
        </linearGradient>
      </defs>

      {/* Base jersey */}
      <g clipPath={`url(#kit-${team.id})`}>
        <rect x="0" y="0" width="80" height="80" fill={team.primary} />
        {team.pattern === 'stripes' && (
          <>
            <rect x="29" y="10" width="6" height="64" fill={team.secondary} />
            <rect x="45" y="10" width="6" height="64" fill={team.secondary} />
          </>
        )}
        {team.pattern === 'sash' && (
          <path
            d="M14 68 L62 10 L72 16 L24 74 Z"
            fill={team.secondary}
            opacity="0.9"
          />
        )}
        {team.pattern === 'half' && (
          <rect x="40" y="10" width="38" height="64" fill={team.secondary} />
        )}
        {/* Subtle shading */}
        <rect x="0" y="0" width="80" height="80" fill={`url(#shade-${team.id})`} opacity="0.16" />
        {/* Collar */}
        <path
          d="M31 12 Q40 22 49 12"
          fill="none"
          stroke={team.accent}
          strokeWidth="3.5"
        />
        {/* Sleeve trims */}
        <rect x="8" y="25" width="14" height="4" transform="rotate(42 15 27)" fill={team.accent} opacity="0.9" />
        <rect x="58" y="25" width="14" height="4" transform="rotate(-42 65 27)" fill={team.accent} opacity="0.9" />
      </g>

      {/* Jersey outline */}
      <path
        d="M24 12 L56 12 L72 26 L61 37 L55 31 L55 70 L25 70 L25 31 L19 37 L8 26 Z"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />

      {/* OVR crest number */}
      <text
        x="40"
        y="50"
        textAnchor="middle"
        fill={numColor}
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="800"
        fontSize="24"
        style={{ paintOrder: 'stroke', stroke: isLight ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.35)', strokeWidth: 2 }}
      >
        {team.players[6].number}
      </text>
    </svg>
  );
}
