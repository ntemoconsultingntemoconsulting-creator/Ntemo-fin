import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Champ, ChampNombre } from '../../../components/Champ';
import { formaterFcfa } from '../../../lib/format';
import {
  apercuDepotGuichet,
  deposerAuGuichet,
  messageErreurRegistre,
  type ApercuGuichet,
  type CompteRegistre,
  type ResultatDepotGuichet,
} from '../../../services/registre';

const LIBELLE_PAYEUR = { CLIENT: 'retenus sur le dépôt', NTEMO: 'pris en charge par NTÊMO', EMF: 'pris en charge par l’EMF' } as const;

/**
 * Enregistrement d'un dépôt en espèces encaissé au guichet [EMF-02].
 * Les frais affichés et les plafonds du client sont ceux du serveur : rien n'est calculé ici.
 */
export function DepotGuichet({
  compte,
  nomClient,
  onFermer,
  onDepose,
}: {
  compte: CompteRegistre;
  nomClient: string;
  onFermer: () => void;
  onDepose: () => void;
}) {
  // Clé d'idempotence fixée à l'ouverture : deux clics = un seul dépôt.
  const [reference] = useState(() => crypto.randomUUID());
  const [montant, setMontant] = useState(NaN);
  const [note, setNote] = useState('');
  const [apercu, setApercu] = useState<ApercuGuichet | null>(null);
  const [calcul, setCalcul] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<ResultatDepotGuichet | null>(null);

  const montantValide = Number.isSafeInteger(montant) && montant > 0;

  function changerMontant(v: number) {
    setMontant(v);
    setApercu(null);
    setErreur(null);
    setCalcul(Number.isSafeInteger(v) && v > 0);
  }

  // Frais demandés au serveur une fois la saisie posée (350 ms).
  useEffect(() => {
    if (!montantValide) return;
    let actif = true;
    const t = setTimeout(() => {
      apercuDepotGuichet(montant)
        .then((a) => actif && setApercu(a))
        .catch((e) => actif && setErreur(messageErreurRegistre(e)))
        .finally(() => actif && setCalcul(false));
    }, 350);
    return () => {
      actif = false;
      clearTimeout(t);
    };
  }, [montant, montantValide]);

  // Verrou synchrone : un double clic part avant que « envoi » ne désactive le bouton.
  const enCours = useRef(false);

  async function valider() {
    if (enCours.current) return;
    enCours.current = true;
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await deposerAuGuichet({ reference, compteId: compte.id, montant, note: note.trim() || undefined });
      setFait(r);
      onDepose();
    } catch (e) {
      setErreur(messageErreurRegistre(e));
    } finally {
      enCours.current = false;
      setEnvoi(false);
    }
  }

  const fermer = () => !envoi && onFermer();

  return (
    <div className="modale-voile" role="presentation" onClick={fermer}>
      <div className="modale carte" role="dialog" aria-modal="true" aria-labelledby="titre-depot-guichet" onClick={(e) => e.stopPropagation()}>
        <h2 id="titre-depot-guichet">Dépôt en espèces</h2>
        <p className="doux">
          <strong>{nomClient}</strong>
          {compte.ref_core_banking && (
            <>
              {' '}
              · compte <code>{compte.ref_core_banking}</code>
            </>
          )}{' '}
          · solde actuel {formaterFcfa(compte.solde)}
        </p>

        {fait ? (
          <>
            <p className="alerte alerte-succes" role="status">
              {fait.deja ? 'Ce dépôt était déjà enregistré.' : 'Dépôt enregistré.'} Le client est crédité de <strong>{formaterFcfa(fait.credit)}</strong>
              {fait.frais > 0 && <> (frais {formaterFcfa(fait.frais)})</>}.
            </p>
            <div className="modale-actions">
              <Link className="btn btn-secondaire" to={`/emf/comptes/operation/${fait.operationId}`}>
                Voir l’opération
              </Link>
              <button type="button" className="btn btn-primaire" onClick={onFermer}>
                Fermer
              </button>
            </div>
          </>
        ) : (
          <form
            className="pile"
            onSubmit={(e) => {
              e.preventDefault();
              if (apercu?.possible) void valider();
            }}
          >
            <ChampNombre libelle="Montant encaissé" valeur={montant} onChange={changerMontant} suffixe="FCFA, espèces remises au guichet" disabled={envoi} />
            <Champ libelle="Note (facultatif)" valeur={note} onChange={setNote} maxLength={120} aide="Agence, numéro du bordereau…" disabled={envoi} />

            {calcul && <p className="doux">Calcul des frais…</p>}
            {apercu && !apercu.possible && (
              <p className="alerte alerte-erreur" role="alert">
                {apercu.message}
              </p>
            )}
            {apercu?.possible && (
              <dl className="details">
                <dt>Frais</dt>
                <dd>
                  {formaterFcfa(apercu.frais)} <span className="doux">{LIBELLE_PAYEUR[apercu.payeur]}</span>
                </dd>
                <dt>Crédité au client</dt>
                <dd>
                  <strong>{formaterFcfa(apercu.credit)}</strong>
                </dd>
              </dl>
            )}
            {erreur && (
              <p className="alerte alerte-erreur" role="alert">
                {erreur}
              </p>
            )}
            <p className="doux">Les plafonds liés au niveau de vérification du client sont contrôlés à la validation.</p>

            <div className="modale-actions">
              <button type="button" className="btn btn-secondaire" disabled={envoi} onClick={onFermer}>
                Annuler
              </button>
              <button type="submit" className="btn btn-primaire" disabled={envoi || calcul || !apercu?.possible}>
                {envoi ? 'Enregistrement…' : 'Enregistrer le dépôt'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
