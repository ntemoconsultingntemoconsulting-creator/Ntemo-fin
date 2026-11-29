import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '../../firebase/config';
import { formaterDateHeure, idCourt } from '../../lib/format';

/** Entrée du journal d'audit [ADM-06, SFD-10]. Écrite uniquement côté serveur, en ajout seul. */
interface EntreeJournal {
  id: string;
  horodatage: Timestamp | null;
  acteur_type: string;
  acteur_id: string;
  action: string;
  objet_type?: string;
  objet_id?: string;
  valeur_avant?: unknown;
  valeur_apres?: unknown;
}

const LIBELLES_ACTIONS: Record<string, string> = {
  PERSONNEL_CREE: 'Personnel créé',
  ROLES_MODIFIES: 'Rôles modifiés',
  PERSONNEL_DESACTIVE: 'Personnel désactivé',
  EMF_CREE: 'EMF créé',
  EMF_MODIFIE: 'Fiche EMF modifiée',
  EMF_PARAMETRES_MODIFIES: 'Paramètres EMF modifiés',
  EMF_PLAFONDS_MODIFIES: 'Plafonds KYC modifiés',
  EMF_FRAIS_AJOUTE: 'Ligne de frais ajoutée',
  EMF_FRAIS_MODIFIE: 'Ligne de frais modifiée',
  EMF_AGENCE_AJOUTEE: 'Agence ajoutée',
  EMF_AGENCE_MODIFIEE: 'Agence modifiée',
  EMF_COMPTE_MARCHAND_AJOUTE: 'Compte marchand ajouté',
  EMF_COMPTE_MARCHAND_MODIFIE: 'Compte marchand modifié',
  EMF_COMPTE_BANCAIRE_AJOUTE: 'Compte bancaire ajouté',
  EMF_COMPTE_BANCAIRE_MODIFIE: 'Compte bancaire modifié',
  EMF_CONVENTION_AJOUTEE: 'Convention ajoutée',
  EMF_CONVENTION_MODIFIEE: 'Convention modifiée',
  OFFRE_CREEE: 'Offre créée',
  OFFRE_MODIFIEE: 'Offre modifiée',
  COMMISSION_REGLE_AJOUTEE: 'Règle de commission ajoutée',
  COMMISSION_REGLE_MODIFIEE: 'Règle de commission modifiée',
  PARAMETRES_DEFINIS: 'Paramètres définis',
  PARAMETRES_MODIFIES: 'Paramètres modifiés',
  DOCUMENT_BROUILLON_CREE: 'Document : brouillon créé',
  DOCUMENT_BROUILLON_MODIFIE: 'Document : brouillon modifié',
  DOCUMENT_PUBLIE: 'Document publié',
  FAQ_AJOUTEE: 'Question FAQ ajoutée',
  FAQ_MODIFIEE: 'Question FAQ modifiée',
  ANNONCE_AJOUTEE: 'Annonce ajoutée',
  ANNONCE_MODIFIEE: 'Annonce modifiée',
  KYC_VALIDE: 'KYC validé',
  KYC_REFUSE: 'KYC refusé',
  KYC_A_COMPLETER: 'KYC : complément demandé',
  VALIDATION_DEMANDEE: 'Validation demandée',
  VALIDATION_SIGNEE: 'Validation : 1re signature',
  VALIDATION_APPROUVEE: 'Validation approuvée',
  VALIDATION_REJETEE: 'Validation refusée',
  REGLES_LBC_MODIFIEES: 'Règles anti-blanchiment modifiées',
  AMBASSADEUR_AJOUTE: 'Ambassadeur ajouté',
  AMBASSADEUR_MODIFIE: 'Ambassadeur modifié',
};

const TAILLE_PAGE = 25;

export function JournalAuditPage() {
  const [entrees, setEntrees] = useState<EntreeJournal[]>([]);
  const [curseur, setCurseur] = useState<QueryDocumentSnapshot | null>(null);
  const [fin, setFin] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);

  const charger = useCallback(async (apres: QueryDocumentSnapshot | null) => {
    if (!db) return;
    setChargement(true);
    setErreur(null);
    try {
      const tri = orderBy('horodatage', 'desc');
      const q = apres
        ? query(collection(db, 'journal_audit'), tri, startAfter(apres), limit(TAILLE_PAGE))
        : query(collection(db, 'journal_audit'), tri, limit(TAILLE_PAGE));
      const snap = await getDocs(q);
      const nouvelles = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as EntreeJournal);
      setEntrees((prec) => (apres ? [...prec, ...nouvelles] : nouvelles));
      setCurseur(snap.docs.at(-1) ?? null);
      setFin(snap.docs.length < TAILLE_PAGE);
    } catch (e) {
      console.error(e);
      setErreur('Impossible de charger le journal. Vérifiez vos droits ou votre connexion.');
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    // Chargement initial depuis Firestore (système externe) : setState est voulu ici.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger(null);
  }, [charger]);

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Journal d’audit</h1>
          <p className="sous-titre">
            Toutes les actions sensibles, horodatées (heure de Brazzaville). Le journal ne peut être ni
            modifié ni supprimé.
          </p>
        </div>
        <button type="button" className="btn btn-secondaire" onClick={() => void charger(null)} disabled={chargement}>
          Actualiser
        </button>
      </div>

      {erreur && <p className="alerte alerte-erreur" role="alert">{erreur}</p>}

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Date</th>
              <th>Action</th>
              <th>Acteur</th>
              <th>Objet</th>
              <th aria-label="Détails" />
            </tr>
          </thead>
          <tbody>
            {entrees.map((e) => (
              <Fragment key={e.id}>
                <tr>
                  <td className="nowrap">{formaterDateHeure(e.horodatage)}</td>
                  <td>
                    <span className="pastille">{LIBELLES_ACTIONS[e.action] ?? e.action}</span>
                  </td>
                  <td>
                    {e.acteur_type} <span className="doux">{idCourt(e.acteur_id)}</span>
                  </td>
                  <td>
                    {e.objet_type ?? '—'} {e.objet_id && <code title={e.objet_id}>{idCourt(e.objet_id)}</code>}
                  </td>
                  <td>
                    {(e.valeur_avant !== undefined || e.valeur_apres !== undefined) && (
                      <button
                        type="button"
                        className="btn-lien"
                        aria-expanded={ouverte === e.id}
                        onClick={() => setOuverte(ouverte === e.id ? null : e.id)}
                      >
                        {ouverte === e.id ? 'Masquer' : 'Détails'}
                      </button>
                    )}
                  </td>
                </tr>
                {ouverte === e.id && (
                  <tr className="ligne-details">
                    <td colSpan={5}>
                      {e.valeur_avant !== undefined && (
                        <>
                          <strong>Avant</strong>
                          <pre>{JSON.stringify(e.valeur_avant, null, 2)}</pre>
                        </>
                      )}
                      {e.valeur_apres !== undefined && (
                        <>
                          <strong>Après</strong>
                          <pre>{JSON.stringify(e.valeur_apres, null, 2)}</pre>
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {!chargement && entrees.length === 0 && !erreur && (
              <tr>
                <td colSpan={5} className="vide">Aucune entrée pour l’instant.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pied-tableau">
        {chargement && <span className="doux">Chargement…</span>}
        {!chargement && !fin && curseur && (
          <button type="button" className="btn btn-secondaire" onClick={() => void charger(curseur)}>
            Afficher plus
          </button>
        )}
      </div>
    </section>
  );
}
