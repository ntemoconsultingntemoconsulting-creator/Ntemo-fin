import { useState } from 'react';
import { formaterDateHeure } from '../../../lib/format';
import { type MessageReclamation, type Visibilite } from '../../../services/reclamations';
import { etatDelai, formaterDuree, STATUTS_TERMINES, type StatutReclamation } from '../../../services/reclamationsRegles';
import type { Timestamp } from 'firebase/firestore';

const CLASSES_STATUT: Record<StatutReclamation, string> = {
  OUVERTE: 'pastille-avert',
  EN_COURS: 'pastille-info',
  ATTENTE_CLIENT: 'pastille-info',
  ESCALADEE_EMF: 'pastille-avert',
  RESOLUE: 'pastille-ok',
  REJETEE: 'pastille-off',
  CLOTUREE: 'pastille-off',
};

export function PastilleStatutReclamation({ statut, libelle }: { statut: StatutReclamation; libelle: string }) {
  return <span className={`pastille ${CLASSES_STATUT[statut]}`}>{libelle}</span>;
}

/** Délai de 48 h : temps restant, retard, ou durée de traitement. */
export function Delai({ creeLe, resolueLe, statut, maintenant }: { creeLe: Timestamp | null; resolueLe: Timestamp | null; statut: StatutReclamation; maintenant: Date }) {
  if (!creeLe) return <span className="doux">—</span>;
  const termine = STATUTS_TERMINES.includes(statut);
  const e = etatDelai(creeLe.toDate(), termine ? (resolueLe?.toDate() ?? null) : null, maintenant);
  if (termine) {
    return e.dureeMinutes === null ? (
      <span className="doux">—</span>
    ) : (
      <span className={e.dansLeDelai ? 'doux' : 'texte-erreur'}>traitée en {formaterDuree(e.dureeMinutes)}</span>
    );
  }
  return e.dansLeDelai ? (
    <span>reste {formaterDuree(e.restantMinutes ?? 0)}</span>
  ) : (
    <span className="pastille pastille-off">en retard de {formaterDuree(e.restantMinutes ?? 0)}</span>
  );
}

const LIBELLE_AUTEUR = { CLIENT: 'Client', SUPPORT: 'Support NTÊMO', EMF: 'EMF' } as const;

/** Fil de la réclamation, du plus ancien au plus récent. */
export function Fil({ messages }: { messages: MessageReclamation[] }) {
  if (messages.length === 0) return <p className="doux">Aucun message.</p>;
  return (
    <ol className="fil">
      {messages.map((m) => (
        <li key={m.id} className={`message auteur-${m.auteur_type.toLowerCase()} ${m.evenement ? 'evenement' : ''} ${m.visibilite === 'EQUIPE' ? 'equipe' : ''}`}>
          <div className="message-entete">
            <strong>{m.auteur_nom}</strong>
            <span className="doux">{LIBELLE_AUTEUR[m.auteur_type]}</span>
            {m.visibilite === 'EQUIPE' && <span className="pastille pastille-avert">Équipe · non visible du client</span>}
            <span className="doux message-date">{formaterDateHeure(m.cree_le)}</span>
          </div>
          <p>{m.contenu}</p>
        </li>
      ))}
    </ol>
  );
}

/** Zone de rédaction d'un message. `publicPossible` : le message peut être destiné au client. */
export function Redaction({
  onEnvoyer,
  publicPossible,
}: {
  onEnvoyer: (texte: string, visibilite: Visibilite) => Promise<boolean>;
  publicPossible: boolean;
}) {
  const [texte, setTexte] = useState('');
  const [visibilite, setVisibilite] = useState<Visibilite>(publicPossible ? 'PUBLIC' : 'EQUIPE');
  const [envoi, setEnvoi] = useState(false);

  return (
    <div className="redaction">
      <label htmlFor="message-reclamation">Nouveau message</label>
      <textarea id="message-reclamation" rows={3} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={4000} />
      <div className="actions-formulaire">
        {publicPossible && (
          <div className="choix-statut" role="radiogroup" aria-label="Destinataire">
            {(
              [
                ['PUBLIC', 'Réponse au client'],
                ['EQUIPE', 'Note interne (équipe)'],
              ] as const
            ).map(([v, l]) => (
              <label key={v} className={`option-statut ${visibilite === v ? 'choisie' : ''}`}>
                <input type="radio" name="visibilite" value={v} checked={visibilite === v} onChange={() => setVisibilite(v)} />
                {l}
              </label>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn-primaire"
          disabled={!texte.trim() || envoi}
          onClick={async () => {
            setEnvoi(true);
            try {
              if (await onEnvoyer(texte, visibilite)) setTexte('');
            } finally {
              setEnvoi(false);
            }
          }}
        >
          {envoi ? 'Envoi…' : 'Envoyer'}
        </button>
      </div>
    </div>
  );
}
