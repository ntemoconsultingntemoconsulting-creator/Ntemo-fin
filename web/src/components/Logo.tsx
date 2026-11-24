export function Logo({ taille = 'normal' }: { taille?: 'normal' | 'grand' }) {
  return (
    <span className={`logo logo-${taille}`} aria-label="NTEMO Fin">
      <span className="logo-ntemo">NTEMO</span> <span className="logo-fin">Fin</span>
    </span>
  );
}
