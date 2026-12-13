// Original icons drawn for vFSS
import type { SVGProps } from 'react';

function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props} />
  );
}

const HANDSET = 'M5 3.5h3.2l1.6 4.4-2.1 1.6a13 13 0 0 0 6.8 6.8l1.6-2.1 4.4 1.6V19a2 2 0 0 1-2.2 2A17 17 0 0 1 3 5.7a2 2 0 0 1 2-2.2z';

export const CallIcon = () => <Icon fill="currentColor" stroke="none"><path d={HANDSET} /></Icon>;

export const AnswerIcon = CallIcon;

export const EndIcon = () => (
  <Icon fill="currentColor" stroke="none"><path d={HANDSET} transform="rotate(135 12 12)" /></Icon>
);

export const BackIcon = () => <Icon><path d="m15 5-7 7 7 7" /></Icon>;

export const SearchIcon = () => <Icon><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></Icon>;

export const MuteIcon = () => (
  <Icon>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M6 11a6 6 0 0 0 12 0M12 17v4M4 4l16 16" />
  </Icon>
);

export const PersonIcon = () => (
  <Icon fill="currentColor" stroke="none">
    <circle cx="12" cy="8.5" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0z" />
  </Icon>
);

export const GearIcon = () => (
  <Icon strokeWidth="1.4">
    <circle cx="12" cy="12" r="10.6" />
    <circle cx="12" cy="12" r="6.8" />
    <circle cx="12" cy="12" r="2.2" />
    {Array.from({ length: 16 }, (_, i) => (
      <path key={i} d="M12 3v2" transform={'rotate(' + i * 22.5 + ' 12 12)'} />
    ))}
    <path d="M12 5.2v4.6m2 3.3 4 2.2m-8-2.2-4 2.2" />
  </Icon>
);

export const SignalIcon = ({ connected }: { connected: boolean }) => (
  <svg viewBox="0 0 18 12" fill="currentColor" aria-hidden="true">
    {[3, 6, 9, 12].map((height, i) => (
      <rect key={height} x={i * 4.7} y={12 - height} width="3.2" height={height} rx="1" opacity={connected ? 1 : 0.3} />
    ))}
  </svg>
);

export const BatteryIcon = () => (
  <svg viewBox="0 0 27 12" aria-hidden="true">
    <rect x=".5" y=".5" width="22" height="11" rx="3.5" fill="none" stroke="currentColor" opacity=".45" />
    <rect x="2" y="2" width="19" height="8" rx="2" fill="currentColor" />
    <path d="M24 4v4c1.300-.3 2-1 2-2s-.7-1.700-2-2z" fill="currentColor" opacity=".5" />
  </svg>
);
