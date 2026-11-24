/** Barre d'onglets accessible. */
export function Onglets<T extends string>({
  onglets,
  actif,
  onChange,
}: {
  onglets: readonly { id: T; libelle: string }[];
  actif: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="onglets" role="tablist">
      {onglets.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={actif === o.id}
          className={actif === o.id ? 'actif' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.libelle}
        </button>
      ))}
    </div>
  );
}

export function MessageModule({ message }: { message: { type: 'ok' | 'erreur'; texte: string } | null }) {
  if (!message) return null;
  return (
    <p className={`alerte ${message.type === 'ok' ? 'alerte-succes' : 'alerte-erreur'}`} role={message.type === 'ok' ? 'status' : 'alert'}>
      {message.texte}
    </p>
  );
}
