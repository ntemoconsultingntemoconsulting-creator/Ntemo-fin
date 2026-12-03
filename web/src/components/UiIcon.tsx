export type NomUiIcon =
  | 'users'
  | 'shield'
  | 'building'
  | 'clock'
  | 'calendar'
  | 'alert'
  | 'activity'
  | 'wallet'
  | 'refresh'
  | 'download'
  | 'search'
  | 'sun'
  | 'moon'
  | 'menu'
  | 'logout'
  | 'x'
  | 'layers'
  | 'info'
  | 'eye'
  | 'eye-off'
  | 'lock'
  | 'mail'
  | 'edit'
  | 'key'
  | 'ban'
  | 'check'
  | 'trend'
  | 'clipboard'
  | 'coins'
  | 'message'
  | 'chevron-left'
  | 'chevron-right';

/** Icônes vectorielles UI (cartes KPI, barres de recherche, boutons d'action). */
export function UiIcon({ nom, taille = 18 }: { nom: NomUiIcon; taille?: number }) {
  const props = {
    width: taille,
    height: taille,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className: 'ui-icone',
  };

  switch (nom) {
    case 'users':
      return (
        <svg {...props}>
          <circle cx="9" cy="8" r="3.5" fill="currentColor" fillOpacity="0.14" />
          <circle cx="9" cy="8" r="3.5" />
          <path d="M3 19.5c0-3 2.7-5 6-5s6 2 6 5" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M17.5 14.5c2 .4 3.5 1.8 3.5 4" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...props}>
          <path d="M12 3l7 3v5.5c0 4.5-3 8.1-7 9.5-4-1.4-7-5-7-9.5V6l7-3z" fill="currentColor" fillOpacity="0.14" />
          <path d="M12 3l7 3v5.5c0 4.5-3 8.1-7 9.5-4-1.4-7-5-7-9.5V6l7-3z" />
          <path d="M9.5 12l1.8 1.8 3.5-3.6" />
        </svg>
      );
    case 'building':
      return (
        <svg {...props}>
          <path d="M3 21h18" />
          <path d="M5 21V9l7-5 7 5v12" fill="currentColor" fillOpacity="0.14" />
          <path d="M5 21V9l7-5 7 5v12" />
          <path d="M9 21v-5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...props}>
          <path d="M4 10h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" fill="currentColor" fillOpacity="0.14" />
          <rect x="4" y="5" width="16" height="16" rx="2" />
          <path d="M4 10h16M8 3v4M16 3v4" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.14" />
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'alert':
      return (
        <svg {...props}>
          <path d="M12 3.5L2.5 19.5h19L12 3.5z" fill="currentColor" fillOpacity="0.14" />
          <path d="M12 3.5L2.5 19.5h19L12 3.5z" />
          <path d="M12 10v4M12 17h.01" />
        </svg>
      );
    case 'activity':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" fillOpacity="0.14" />
          <path d="M3 12h4l2.5-4.5L13 16l2.5-4H21" />
        </svg>
      );
    case 'wallet':
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="13" rx="3" fill="currentColor" fillOpacity="0.14" />
          <rect x="3" y="6" width="18" height="13" rx="3" />
          <path d="M16 12.5h5" />
          <circle cx="16.5" cy="12.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...props}>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </svg>
      );
    case 'download':
      return (
        <svg {...props}>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <path d="M7 10l5 5 5-5" />
          <path d="M12 15V3" />
        </svg>
      );
    case 'search':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity="0.18" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...props}>
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="currentColor" fillOpacity="0.16" />
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...props}>
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="M16 17l5-5-5-5" />
          <path d="M21 12H9" />
        </svg>
      );
    case 'x':
      return (
        <svg {...props}>
          <path d="M18 6L6 18M6 6l12 12" />
        </svg>
      );
    case 'layers':
      return (
        <svg {...props}>
          <path d="M12 2L2 7l10 5 10-5-10-5z" fill="currentColor" fillOpacity="0.16" />
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
      );
    case 'info':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.14" />
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...props}>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'eye-off':
      return (
        <svg {...props}>
          <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <path d="M2 2l20 20" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...props}>
          <rect x="4" y="11" width="16" height="10" rx="2.5" fill="currentColor" fillOpacity="0.14" />
          <rect x="4" y="11" width="16" height="10" rx="2.5" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      );
    case 'edit':
      return (
        <svg {...props}>
          <path d="M4 20h4L19 9l-4-4L4 16v4z" fill="currentColor" fillOpacity="0.14" />
          <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
        </svg>
      );
    case 'key':
      return (
        <svg {...props}>
          <circle cx="8" cy="15" r="4" fill="currentColor" fillOpacity="0.14" />
          <circle cx="8" cy="15" r="4" />
          <path d="M11 12l8-8M16 7l3 3" />
        </svg>
      );
    case 'ban':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M5.7 5.7l12.6 12.6" />
        </svg>
      );
    case 'check':
      return (
        <svg {...props}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      );
    case 'trend':
      return (
        <svg {...props}>
          <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />
        </svg>
      );
    case 'clipboard':
      return (
        <svg {...props}>
          <rect x="5" y="4" width="14" height="17" rx="2.5" fill="currentColor" fillOpacity="0.14" />
          <rect x="5" y="4" width="14" height="17" rx="2.5" />
          <path d="M9 4V3h6v1M9 10h6M9 14h6" />
        </svg>
      );
    case 'coins':
      return (
        <svg {...props}>
          <circle cx="9" cy="9" r="6" fill="currentColor" fillOpacity="0.14" />
          <circle cx="9" cy="9" r="6" />
          <path d="M14.5 9.2A6 6 0 1 1 9.2 14.5" />
        </svg>
      );
    case 'message':
      return (
        <svg {...props}>
          <path d="M4 5h16v11H9l-5 4V5z" fill="currentColor" fillOpacity="0.14" />
          <path d="M4 5h16v11H9l-5 4V5zM8 9h8M8 12h5" />
        </svg>
      );
    case 'chevron-left':
      return (
        <svg {...props}>
          <path d="M15 18l-6-6 6-6" />
        </svg>
      );
    case 'chevron-right':
      return (
        <svg {...props}>
          <path d="M9 18l6-6-6-6" />
        </svg>
      );
    case 'mail':
      return (
        <svg {...props}>
          <rect x="3" y="5" width="18" height="14" rx="2.5" fill="currentColor" fillOpacity="0.14" />
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <path d="M3 7l9 6 9-6" />
        </svg>
      );
  }
}

