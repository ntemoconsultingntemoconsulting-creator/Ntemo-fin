const initiales = (nom: string) => {
  const parts = nom.trim().split(/\s+/);
  return (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : nom.trim().slice(0, 2)).toUpperCase();
};

/** Pastille ronde aux initiales ; la couleur dépend du nom, donc reste la même d'un écran à l'autre. */
export function Avatar({ nom }: { nom: string }) {
  let somme = 0;
  for (const c of nom) somme += c.charCodeAt(0);
  return (
    <span className={`avatar avatar-${somme % 5}`} aria-hidden="true">
      {initiales(nom)}
    </span>
  );
}
