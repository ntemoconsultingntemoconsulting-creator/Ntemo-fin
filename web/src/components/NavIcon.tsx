/** Icônes duotone professionnelles (23×23 sur grille 24×24) pour la barre latérale. */
export function NavIcon({ chemin }: { chemin: string }) {
  const props = {
    width: 23,
    height: 23,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className: 'nav-icone',
  };

  switch (chemin) {
    case '':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="8" height="8" rx="2.2" fill="currentColor" fillOpacity="0.14" />
          <rect x="13" y="3" width="8" height="5" rx="2" />
          <rect x="13" y="10" width="8" height="11" rx="2.2" fill="currentColor" fillOpacity="0.14" />
          <rect x="3" y="13" width="8" height="8" rx="2" />
        </svg>
      );
    case 'emf':
      return (
        <svg {...props}>
          <path d="M3 21h18" />
          <path d="M5 21V9l7-5 7 5v12" fill="currentColor" fillOpacity="0.12" />
          <path d="M5 21V9l7-5 7 5v12" />
          <path d="M9 21v-5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5" />
          <path d="M9 11h.01M15 11h.01" strokeWidth="2.2" />
        </svg>
      );
    case 'offres':
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="13" rx="3" fill="currentColor" fillOpacity="0.12" />
          <rect x="3" y="6" width="18" height="13" rx="3" />
          <path d="M3 10h18" />
          <path d="M7 15h4" />
        </svg>
      );
    case 'contenus':
      return (
        <svg {...props}>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" fill="currentColor" fillOpacity="0.12" />
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
      );
    case 'operations':
    case 'comptes':
    case 'registre':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" fillOpacity="0.12" />
          <path d="M3 12h4l2.5-4.5L13 16l2.5-4H21" />
        </svg>
      );
    case 'reclamations':
      return (
        <svg {...props}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H9l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-8z" fill="currentColor" fillOpacity="0.12" />
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H9l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-8z" />
          <path d="M8.5 8.5h7M8.5 11.5h4.5" />
        </svg>
      );
    case 'facturation':
    case 'commissions':
      return (
        <svg {...props}>
          <path d="M6 3h12a1.5 1.5 0 0 1 1.5 1.5V21l-2.5-1.5L14.5 21 12 19.5 9.5 21 7 19.5 4.5 21V4.5A1.5 1.5 0 0 1 6 3z" fill="currentColor" fillOpacity="0.12" />
          <path d="M6 3h12a1.5 1.5 0 0 1 1.5 1.5V21l-2.5-1.5L14.5 21 12 19.5 9.5 21 7 19.5 4.5 21V4.5A1.5 1.5 0 0 1 6 3z" />
          <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
        </svg>
      );
    case 'commercial':
      return (
        <svg {...props}>
          <circle cx="9.5" cy="8" r="3.5" fill="currentColor" fillOpacity="0.14" />
          <circle cx="9.5" cy="8" r="3.5" />
          <path d="M3.5 19.5c0-3 2.7-5 6-5s6 2 6 5" />
          <path d="M16.5 11l2 2 3.5-3.5" />
        </svg>
      );
    case 'personnel':
    case 'clients':
    case 'utilisateurs':
      return (
        <svg {...props}>
          <circle cx="9" cy="8" r="3.5" fill="currentColor" fillOpacity="0.14" />
          <circle cx="9" cy="8" r="3.5" />
          <path d="M3 19.5c0-3 2.7-5 6-5s6 2 6 5" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M17.5 14.5c2 .4 3.5 1.8 3.5 4" />
        </svg>
      );
    case 'journal':
    case 'rapports':
      return (
        <svg {...props}>
          <path d="M12 3l7 3v5.5c0 4.5-3 8.1-7 9.5-4-1.4-7-5-7-9.5V6l7-3z" fill="currentColor" fillOpacity="0.14" />
          <path d="M12 3l7 3v5.5c0 4.5-3 8.1-7 9.5-4-1.4-7-5-7-9.5V6l7-3z" />
          <path d="M9.5 12l1.8 1.8 3.5-3.6" />
        </svg>
      );
    case 'groupes':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity="0.12" />
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2.5" />
        </svg>
      );
    case 'validations':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3.5" fill="currentColor" fillOpacity="0.12" />
          <rect x="4" y="4" width="16" height="16" rx="3.5" />
          <path d="M8.5 12l2.5 2.5 4.5-5" />
        </svg>
      );
    case 'rapprochement':
      return (
        <svg {...props}>
          <path d="M7 7h11l-3-3M17 17H6l3 3" />
          <circle cx="6.5" cy="7" r="2" fill="currentColor" fillOpacity="0.2" />
          <circle cx="17.5" cy="17" r="2" fill="currentColor" fillOpacity="0.2" />
        </svg>
      );
    case 'conformite':
    case 'listes':
      return (
        <svg {...props}>
          <path d="M12 3.5L2.5 19.5h19L12 3.5z" fill="currentColor" fillOpacity="0.14" />
          <path d="M12 3.5L2.5 19.5h19L12 3.5z" />
          <path d="M12 10v4M12 17h.01" />
        </svg>
      );
    case 'deconnexion':
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="M16 17l5-5-5-5" />
          <path d="M21 12H9" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity="0.2" />
        </svg>
      );
  }
}
