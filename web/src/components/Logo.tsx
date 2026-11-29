/** Logo NTEMO Fin : l'emblème dans un rond blanc (lisible sur tous les fonds) et le nom. */
export function Logo({ taille = 'normal' }: { taille?: 'normal' | 'grand' }) {
  return (
    <span className={`logo logo-${taille}`}>
      <span className="logo-embleme">
        <img src={taille === 'grand' ? '/images/logo-256.png' : '/images/logo-128.png'} alt="" width={taille === 'grand' ? 96 : 40} height={taille === 'grand' ? 96 : 40} />
      </span>
      <span className="logo-texte" aria-label="NTEMO Fin">
        <span className="logo-ntemo">NTEMO</span> <span className="logo-fin">Fin</span>
      </span>
    </span>
  );
}
