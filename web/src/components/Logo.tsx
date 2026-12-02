/** Logo NTEMO Fin : emblème vectoriel net (portefeuille bleu royal & bouclier/billets vert émeraude) et logotype. */
export function Logo({ taille = 'normal' }: { taille?: 'normal' | 'grand' }) {
  return (
    <span className={`logo logo-${taille}`}>
      <span className="logo-embleme" aria-hidden="true">
        <svg viewBox="0 0 40 40" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="ntemo-bleu" x1="4" y1="6" x2="36" y2="36" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1456cc" />
              <stop offset="100%" stopColor="#072a6e" />
            </linearGradient>
            <linearGradient id="ntemo-vert" x1="16" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#3ec44f" />
              <stop offset="100%" stopColor="#1f8a30" />
            </linearGradient>
          </defs>
          <rect width="40" height="40" rx="12" fill="url(#ntemo-bleu)" />
          <path d="M12 14.5L26.5 9.5L29 16.5H12V14.5Z" fill="url(#ntemo-vert)" />
          <rect x="8.5" y="14.5" width="21" height="14.5" rx="3.5" fill="#ffffff" fillOpacity="0.16" stroke="#ffffff" strokeWidth="1.6" />
          <rect x="24" y="19.5" width="7.5" height="5" rx="2.5" fill="#ffffff" />
          <circle cx="26.5" cy="22" r="1.1" fill="#0b3d9c" />
          <path
            d="M27.5 21.5L33 23.8V27.6C33 30.8 30.6 33.4 27.5 34.3C24.4 33.4 22 30.8 22 27.6V23.8L27.5 21.5Z"
            fill="url(#ntemo-vert)"
            stroke="#ffffff"
            strokeWidth="1.4"
          />
          <path d="M25.3 27.8L26.9 29.4L30 26.2" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="logo-texte" aria-label="NTEMO Fin">
        <span className="logo-ntemo">NTÊMO</span> <span className="logo-fin">Fin</span>
      </span>
    </span>
  );
}
