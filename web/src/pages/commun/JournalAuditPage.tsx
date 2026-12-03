import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../../firebase/config';
import { UiIcon } from '../../components/UiIcon';
import { formaterDateHeure, idCourt } from '../../lib/format';
import { versCsv } from '../../services/csv';
import { ControleIntegrite } from './ControleIntegrite';
import { LIBELLES_ACTIONS, type EntreeJournal } from '../../services/journal';

const TAILLE_PAGE = 25;

const LIBELLES_ACTEURS: Record<string, string> = {
  PERSONNEL: 'Personnel',
  OUTIL_ADMIN: 'Outil admin',
  SYSTEME: 'Système',
  CLIENT: 'Client',
};

const LIBELLES_OBJETS: Record<string, string> = {
  PARAMETRES_PLATEFORME: 'Paramètres plateforme',
  REGLE_COMMISSION: 'Règle de commission',
  OFFRE: 'Offre',
  PERSONNEL: 'Personnel',
  EMF: 'EMF',
  DOCUMENT: 'Document',
  FAQ: 'FAQ',
  ANNONCE: 'Annonce',
  CLIENT: 'Client',
  VALIDATION: 'Validation',
  AMBASSADEUR: 'Ambassadeur',
  RELEVE_COMMISSIONS: 'Relevé commissions',
  FACTURE: 'Facture',
  RAPPORT: 'Rapport CSV',
};

function libelleType(valeur: string | undefined, carte: Record<string, string>): string {
  if (!valeur) return '—';
  if (carte[valeur]) return carte[valeur];
  const joli = valeur.toLowerCase().replaceAll('_', ' ');
  return joli.charAt(0).toUpperCase() + joli.slice(1);
}

function classeAction(action: string): string {
  if (/(DESACTIVE|REFUSE|REJETE|REJETEE|ANNULE|ANNULEE|CONTESTE)/.test(action)) return 'pastille-off';
  if (/(CREE|CREEE|AJOUTE|AJOUTEE|VALIDE|APPROUVEE|PUBLIE|PAYEE|CLOTUREE)/.test(action)) return 'pastille-ok';
  return '';
}

export function JournalAuditPage() {
  const [entrees, setEntrees] = useState<EntreeJournal[]>([]);
  const [curseur, setCurseur] = useState<QueryDocumentSnapshot | null>(null);
  const [fin, setFin] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [filtreAction, setFiltreAction] = useState('');
  const [filtreActeur, setFiltreActeur] = useState('');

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

  const actionsPresentes = useMemo(
    () => Array.from(new Set(entrees.map((e) => e.action))).sort(),
    [entrees],
  );

  const acteursPresents = useMemo(
    () => Array.from(new Set(entrees.map((e) => e.acteur_type))).sort(),
    [entrees],
  );

  const filtres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return entrees.filter((e) => {
      if (filtreAction && e.action !== filtreAction) return false;
      if (filtreActeur && e.acteur_type !== filtreActeur) return false;
      if (!q) return true;
      const libAction = (LIBELLES_ACTIONS[e.action] ?? e.action).toLowerCase();
      const libActeur = libelleType(e.acteur_type, LIBELLES_ACTEURS).toLowerCase();
      const libObjet = libelleType(e.objet_type, LIBELLES_OBJETS).toLowerCase();
      return (
        libAction.includes(q) ||
        libActeur.includes(q) ||
        libObjet.includes(q) ||
        e.acteur_id.toLowerCase().includes(q) ||
        (e.objet_id ?? '').toLowerCase().includes(q)
      );
    });
  }, [entrees, recherche, filtreAction, filtreActeur]);

  const derniere = entrees[0];
  const filtresActifs = Boolean(recherche || filtreAction || filtreActeur);

  function exporterCsv() {
    const contenu = versCsv(
      ['Date', 'Action', 'Acteur', 'Identifiant acteur', 'Objet', 'Identifiant objet'],
      filtres.map((e) => [
        formaterDateHeure(e.horodatage),
        LIBELLES_ACTIONS[e.action] ?? e.action,
        libelleType(e.acteur_type, LIBELLES_ACTEURS),
        e.acteur_id,
        libelleType(e.objet_type, LIBELLES_OBJETS),
        e.objet_id ?? '',
      ]),
    );
    const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = `journal-audit_${new Date().toISOString().slice(0, 10)}.csv`;
    lien.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Journal d’audit</h1>
          <p className="sous-titre">
            Toutes les actions sensibles, horodatées (heure de Brazzaville). Le journal ne peut être ni modifié ni supprimé.
          </p>
        </div>
        <div className="entete-actions">
          <button
            type="button"
            className="btn btn-secondaire"
            onClick={exporterCsv}
            disabled={filtres.length === 0}
          >
            <UiIcon nom="download" taille={16} />
            <span>Exporter CSV</span>
          </button>
          <button type="button" className="btn btn-primaire" onClick={() => void charger(null)} disabled={chargement}>
            <UiIcon nom="refresh" taille={16} />
            <span>{chargement ? 'Actualisation…' : 'Actualiser'}</span>
          </button>
        </div>
      </div>

      <div className="grille-indicateurs grille-indicateurs-larges" style={{ marginBottom: '1rem' }}>
        <div className="carte indicateur indicateur-principal">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Événements affichés</span>
            <span className="indicateur-icone">
              <UiIcon nom="activity" taille={18} />
            </span>
          </div>
          <strong>{filtres.length}</strong>
          <span className="indicateur-meta">sur {entrees.length} chargé(s) · heure de Brazzaville</span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Dernière activité</span>
            <span className="indicateur-icone">
              <UiIcon nom="clock" taille={18} />
            </span>
          </div>
          <strong style={{ fontSize: '1.15rem' }}>{derniere ? formaterDateHeure(derniere.horodatage) : '—'}</strong>
          <span className="indicateur-meta">
            {derniere ? (LIBELLES_ACTIONS[derniere.action] ?? derniere.action) : 'Aucune entrée'}
          </span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Types d’actions</span>
            <span className="indicateur-icone">
              <UiIcon nom="layers" taille={18} />
            </span>
          </div>
          <strong>{actionsPresentes.length}</strong>
          <span className="indicateur-meta">opérations distinctes tracées</span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Intégrité</span>
            <span className="indicateur-icone indicateur-icone-vert">
              <UiIcon nom="shield" taille={18} />
            </span>
          </div>
          <strong style={{ fontSize: '1.15rem' }}>Ajout seul</strong>
          <span className="indicateur-meta">altérations détectées par le contrôle ci-dessous</span>
        </div>
      </div>

      <ControleIntegrite />

      <div className="barre-filtres">
        <div className="champ-recherche">
          <UiIcon nom="search" taille={16} />
          <input
            type="search"
            aria-label="Rechercher dans le journal"
            placeholder="Rechercher une action, un acteur ou un objet…"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
          />
        </div>
        <select aria-label="Filtrer par action" value={filtreAction} onChange={(e) => setFiltreAction(e.target.value)}>
          <option value="">Toutes les actions</option>
          {actionsPresentes.map((a) => (
            <option key={a} value={a}>
              {LIBELLES_ACTIONS[a] ?? a}
            </option>
          ))}
        </select>
        <select aria-label="Filtrer par type d’acteur" value={filtreActeur} onChange={(e) => setFiltreActeur(e.target.value)}>
          <option value="">Tous les acteurs</option>
          {acteursPresents.map((a) => (
            <option key={a} value={a}>
              {libelleType(a, LIBELLES_ACTEURS)}
            </option>
          ))}
        </select>
        {filtresActifs && (
          <button
            type="button"
            className="btn btn-secondaire"
            onClick={() => {
              setRecherche('');
              setFiltreAction('');
              setFiltreActeur('');
            }}
          >
            <UiIcon nom="x" taille={15} />
            <span>Réinitialiser</span>
          </button>
        )}
      </div>

      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Date</th>
              <th>Action</th>
              <th>Acteur</th>
              <th>Objet</th>
              <th className="actions-ligne" aria-label="Détails" />
            </tr>
          </thead>
          <tbody>
            {filtres.map((e) => (
              <Fragment key={e.id}>
                <tr>
                  <td className="nowrap">{formaterDateHeure(e.horodatage)}</td>
                  <td>
                    <span className={`pastille ${classeAction(e.action)}`}>{LIBELLES_ACTIONS[e.action] ?? e.action}</span>
                  </td>
                  <td>
                    <span className="cellule-libelle">{libelleType(e.acteur_type, LIBELLES_ACTEURS)}</span>{' '}
                    <code className="badge-id" title={e.acteur_id}>
                      {idCourt(e.acteur_id)}
                    </code>
                  </td>
                  <td>
                    <span className="cellule-libelle">{libelleType(e.objet_type, LIBELLES_OBJETS)}</span>{' '}
                    {e.objet_id && (
                      <code className="badge-id" title={e.objet_id}>
                        {idCourt(e.objet_id)}
                      </code>
                    )}
                  </td>
                  <td className="actions-ligne">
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
                      <div className="grille-diff">
                        {e.valeur_avant !== undefined && (
                          <div className="diff-bloc">
                            <strong>Avant la modification</strong>
                            <pre>{JSON.stringify(e.valeur_avant, null, 2)}</pre>
                          </div>
                        )}
                        {e.valeur_apres !== undefined && (
                          <div className="diff-bloc">
                            <strong>Après la modification</strong>
                            <pre>{JSON.stringify(e.valeur_apres, null, 2)}</pre>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {!chargement && filtres.length === 0 && !erreur && (
              <tr>
                <td colSpan={5} className="vide">
                  {entrees.length === 0 ? 'Aucune entrée pour l’instant.' : 'Aucune entrée ne correspond aux filtres.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(chargement || (!fin && curseur)) && (
        <div className="pied-tableau">
          {chargement && <span className="doux">Chargement…</span>}
          {!chargement && !fin && curseur && (
            <button type="button" className="btn btn-secondaire" onClick={() => void charger(curseur)}>
              Afficher plus
            </button>
          )}
        </div>
      )}
    </section>
  );
}
