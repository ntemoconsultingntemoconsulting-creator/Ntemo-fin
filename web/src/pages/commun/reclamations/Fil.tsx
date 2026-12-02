import { useEffect, useId, useRef, useState } from 'react';
import { formaterDateHeure } from '../../../lib/format';
import { lienPiece, type MessageReclamation, type PieceJointe, type Visibilite } from '../../../services/reclamations';
import {
  controlerPieces,
  etatDelai,
  formaterDuree,
  PIECES_MAX,
  STATUTS_TERMINES,
  tailleLisible,
  TYPES_PIECE,
  type StatutReclamation,
} from '../../../services/reclamationsRegles';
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
          {m.contenu && <p>{m.contenu}</p>}
          {m.pieces && m.pieces.length > 0 && (
            <ul className="pieces-jointes" aria-label="Pièces jointes">
              {m.pieces.map((p) => (
                <li key={p.chemin}>
                  <LienPiece piece={p} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Lien vers une pièce jointe : l'adresse temporaire n'est demandée que si l'on a le droit de la lire. */
function LienPiece({ piece }: { piece: PieceJointe }) {
  const [url, setUrl] = useState<string | null>(null);
  const [refus, setRefus] = useState(false);
  useEffect(() => {
    let actif = true;
    lienPiece(piece.chemin)
      .then((u) => actif && setUrl(u))
      .catch(() => actif && setRefus(true));
    return () => {
      actif = false;
    };
  }, [piece.chemin]);
  const libelle = (
    <>
      <span className="piece-type">{piece.type === 'application/pdf' ? 'PDF' : 'Photo'}</span> {piece.nom}{' '}
      <span className="doux">({tailleLisible(piece.taille)})</span>
    </>
  );
  if (refus) return <span className="doux">{libelle} · indisponible</span>;
  if (!url) return <span className="doux">{libelle}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {libelle}
    </a>
  );
}

/** Zone de rédaction d'un message. `publicPossible` : le message peut être destiné au client. */
export function Redaction({
  onEnvoyer,
  publicPossible,
}: {
  onEnvoyer: (texte: string, visibilite: Visibilite, fichiers: File[]) => Promise<boolean>;
  publicPossible: boolean;
}) {
  const [texte, setTexte] = useState('');
  const [visibilite, setVisibilite] = useState<Visibilite>(publicPossible ? 'PUBLIC' : 'EQUIPE');
  const [envoi, setEnvoi] = useState(false);
  const [fichiers, setFichiers] = useState<File[]>([]);
  const entree = useRef<HTMLInputElement>(null);
  const idFichiers = useId();
  const probleme = controlerPieces(fichiers);

  return (
    <div className="redaction">
      <label htmlFor="message-reclamation">Nouveau message</label>
      <textarea id="message-reclamation" rows={3} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={4000} />
      {fichiers.length > 0 && (
        <ul className="pieces-jointes pieces-a-envoyer" aria-label="Pièces à joindre">
          {fichiers.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              {f.name} <span className="doux">({tailleLisible(f.size)})</span>{' '}
              <button type="button" className="btn-lien" onClick={() => setFichiers(fichiers.filter((_, j) => j !== i))} aria-label={`Retirer ${f.name}`}>
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
      {probleme && (
        <p className="texte-erreur" role="alert">
          {probleme}
        </p>
      )}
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
        <input
          ref={entree}
          id={idFichiers}
          type="file"
          className="sr-only"
          multiple
          accept={TYPES_PIECE.join(',')}
          onChange={(e) => {
            setFichiers([...fichiers, ...Array.from(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn btn-secondaire" disabled={envoi || fichiers.length >= PIECES_MAX} onClick={() => entree.current?.click()}>
          Joindre un fichier
        </button>
        <button
          type="button"
          className="btn btn-primaire"
          disabled={(!texte.trim() && fichiers.length === 0) || !!probleme || envoi}
          onClick={async () => {
            setEnvoi(true);
            try {
              if (await onEnvoyer(texte, visibilite, fichiers)) {
                setTexte('');
                setFichiers([]);
              }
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
