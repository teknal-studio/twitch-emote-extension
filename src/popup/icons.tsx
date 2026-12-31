// Small stroke icons, drawn in currentColor. The control carries the accessible name.
const base = {
  width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
  'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
} as const;

export const PlusIcon = () => <svg {...base}><path d="M8 3v10M3 8h10" /></svg>;

export const HeartIcon = () => (
  <svg {...base}>
    <path d="M8 14 2.5 8.5a3.7 3.7 0 0 1 5.23-5.23L8 3.54l.27-.27a3.7 3.7 0 0 1 5.23 5.23Z" />
  </svg>
);

export const GearIcon = () => (
  <svg {...base}>
    <path d="M13.08 6.17 L14.85 6.56 L14.85 9.44 L13.08 9.83 L12.89 10.30 L13.86 11.82 L11.82 13.86 L10.30 12.89 L9.83 13.08 L9.44 14.85 L6.56 14.85 L6.17 13.08 L5.70 12.89 L4.18 13.86 L2.14 11.82 L3.11 10.30 L2.92 9.83 L1.15 9.44 L1.15 6.56 L2.92 6.17 L3.11 5.70 L2.14 4.18 L4.18 2.14 L5.70 3.11 L6.17 2.92 L6.56 1.15 L9.44 1.15 L9.83 2.92 L10.30 3.11 L11.82 2.14 L13.86 4.18 L12.89 5.70Z" stroke-width="1.25" />
    <circle cx="8" cy="8" r="2.25" />
  </svg>
);

export const MoreIcon = () => (
  <svg {...base} fill="currentColor" stroke="none">
    <circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" />
  </svg>
);

export const BackIcon = () => <svg {...base}><path d="M10 3L5 8l5 5" /></svg>;

export const GripIcon = () => (
  <svg {...base} fill="currentColor" stroke="none">
    <circle cx="6" cy="4" r="1.1" /><circle cx="10" cy="4" r="1.1" />
    <circle cx="6" cy="8" r="1.1" /><circle cx="10" cy="8" r="1.1" />
    <circle cx="6" cy="12" r="1.1" /><circle cx="10" cy="12" r="1.1" />
  </svg>
);
