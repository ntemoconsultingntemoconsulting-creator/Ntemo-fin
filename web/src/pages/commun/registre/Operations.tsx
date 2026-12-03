import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ChampRecherche } from '../../../components/CarteIndicateur';
import { formaterFcfa } from '../../../lib/format';
import {
  dateHeureRegistre,
  LIBELLES_CONFIRMATION,
  LIBELLES_STATUT_OPERATION,
  LIBELLES_TYPE_COMPTE,
  LIBELLES_TYPE_OPERATION,
  lireOperation,
  lireOperations,
  messageErreurRegistre,
  type DetailOperation,
  type FiltresOperations,
  type OperationRegistre,
  type StatutOperation,
} from '../../../services/registre';
import { Chargement, EtatVide } from '../../../components/EtatVide';

/** Noms à afficher : identifiant du titulaire (client, tontine…) ou code d'EMF → libellé. */
export type Noms = Record<string, string>;

const CLASSE_STATUT: Record<StatutOperation, string> = {
  REUSSIE: 'pastille-ok',
  ECHOUEE: 'pastille-erreur',
  ANNULEE: 'pastille-off',
  INITIEE: 'pastille-avert',
  EN_ATTENTE_OPERATEUR: 'pastille-avert',
};

export function PastilleStatut({ statut }: { statut: StatutOperation }) {
  return <span className={`pastille ${CLASSE_STATUT[statut]}`}>{LIBELLES_STATUT_OPERATION[statut]}</span>;
}

/** Montant signé du point de vue du client : + pour l'argent qui entre chez lui, − pour celui qui sort. */
function sensClient(type: string): '+' | '−' | '' {
  if (['DEPOT_MM', 'DEPOT_ESPECES', 'LIBERATION_RESERVATION', 'DEBLOCAGE_COFFRE', 'VERSEMENT_TOUR', 'RESTITUTION_GARANTIE', 'RETRAIT_COLLECTE'].includes(type)) return '+';
  if (['RETRAIT_MM', 'RESERVATION_RETRAIT', 'COTISATION_TONTINE', 'DEPOT_GARANTIE', 'PENALITE', 'CONTRIBUTION_COLLECTE', 'PAIEMENT_ABONNEMENT'].includes(type)) return '−';
  return '';
}

/** Types proposés dans le filtre : ceux qu'un humain cherche (les mouvements techniques restent visibles dans le détail). */
const TYPES_FILTRE = ['DEPOT_MM', 'RETRAIT_MM', 'ALIMENTATION_COFFRE', 'DEBLOCAGE_COFFRE', 'COTISATION_TONTINE', 'VERSEMENT_TOUR', 'CONTRIBUTION_COLLECTE', 'RETRAIT_COLLECTE'];

/** Journal des opérations du registre, filtrable et paginé [ADM-04, CPT-01]. */
export function JournalOperations({
  base,
  emfId,
  noms,
  afficherEmf = false,
  titulaireId = null,
  numerosMasques = false,
}: {
  /** Chemin du module (le détail s'ouvre sur `${base}/operation/:id`). */
  base: string;
  emfId?: string | null;
  noms: Noms;
  afficherEmf?: boolean;
  titulaireId?: string | null;
  numerosMasques?: boolean;
}) {
  const [statut, setStatut] = useState<StatutOperation | ''>('');
  const [type, setType] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [saisie, setSaisie] = useState('');
  const [recherche, setRecherche] = useState('');
  const [liste, setListe] = useState<OperationRegistre[] | null>(null);
  const [suite, setSuite] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [plus, setPlus] = useState(false);

  const filtres: FiltresOperations = { emfId, statut: statut || null, type: type || null, du: du || null, au: au || null, recherche: recherche || null, titulaireId, limite: 30 };
  const cle = JSON.stringify(filtres);

  useEffect(() => {
    let actif = true;
    lireOperations(JSON.parse(cle) as FiltresOperations)
      .then((r) => {
        if (!actif) return;
        setListe(r.operations);
        setSuite(r.suite);
        setErreur(null);
      })
      .catch((e) => actif && setErreur(messageErreurRegistre(e)));
    return () => {
      actif = false;
    };
  }, [cle]);

  const afficherPlus = useCallback(async () => {
    if (!liste?.length) return;
    setPlus(true);
    try {
      const r = await lireOperations({ ...(JSON.parse(cle) as FiltresOperations), apres: liste[liste.length - 1].id });
      setListe([...liste, ...r.operations]);
      setSuite(r.suite);
    } catch (e) {
      setErreur(messageErreurRegistre(e));
    } finally {
      setPlus(false);
    }
  }, [liste, cle]);

  const chercher = (e: FormEvent) => {
    e.preventDefault();
    setRecherche(saisie.trim());
  };
  const filtresActifs = !!(statut || type || du || au || recherche);

  return (
    <div className="pile">
      <form className="barre-filtres" onSubmit={chercher} role="search">
        <ChampRecherche
          placeholder={numerosMasques ? 'Référence NTÊMO ou opérateur…' : 'Référence, réf. opérateur, fin de numéro…'}
          aria-label="Rechercher une opération"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
        />
        <select aria-label="Statut" value={statut} onChange={(e) => setStatut(e.target.value as StatutOperation | '')}>
          <option value="">Tous les statuts</option>
          {Object.entries(LIBELLES_STATUT_OPERATION).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="Type d’opération" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Tous les types</option>
          {TYPES_FILTRE.map((t) => (
            <option key={t} value={t}>
              {LIBELLES_TYPE_OPERATION[t]}
            </option>
          ))}
        </select>
        <label className="filtre-date">
          Du <input type="date" value={du} max={au || undefined} onChange={(e) => setDu(e.target.value)} />
        </label>
        <label className="filtre-date">
          au <input type="date" value={au} min={du || undefined} onChange={(e) => setAu(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-secondaire">
          Rechercher
        </button>
        {filtresActifs && (
          <button
            type="button"
            className="btn-lien"
            onClick={() => {
              setStatut('');
              setType('');
              setDu('');
              setAu('');
              setSaisie('');
              setRecherche('');
            }}
          >
            Effacer les filtres
          </button>
        )}
      </form>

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
              {afficherEmf && <th>EMF</th>}
              <th>Opération</th>
              <th>Titulaire</th>
              <th className="num">Montant</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {liste?.map((o) => {
              const s = sensClient(o.type);
              return (
                <tr key={o.id} className="ligne-cliquable">
                  <td className="nowrap">{dateHeureRegistre(o.initiee_le)}</td>
                  {afficherEmf && <td>{noms[o.emf_id] ?? o.emf_id}</td>}
                  <td>
                    <Link to={`${base}/operation/${o.id}`}>
                      <strong>{LIBELLES_TYPE_OPERATION[o.type] ?? o.type}</strong>
                    </Link>
                    <div className="doux">
                      {o.operateur && `${o.operateur === 'MTN' ? 'MTN' : 'Airtel'} · ${o.numero_mobile_money ?? ''}`}
                      {!o.operateur && o.reference_unique}
                    </div>
                  </td>
                  <td>{o.titulaire_id ? (noms[o.titulaire_id] ?? o.titulaire_id) : '—'}</td>
                  <td className={`num nowrap ${s === '+' ? 'montant-entrant' : ''}`}>
                    {s}
                    {s && ' '}
                    {formaterFcfa(o.montant)}
                    {o.frais > 0 && <div className="doux">frais {formaterFcfa(o.frais)}</div>}
                  </td>
                  <td>
                    <PastilleStatut statut={o.statut} />
                    {o.motif_echec && <div className="doux">{o.motif_echec}</div>}
                  </td>
                </tr>
              );
            })}
            {liste && liste.length === 0 && (
              <tr>
                <td colSpan={afficherEmf ? 6 : 5} className="vide">
                  <EtatVide icone="activity" titre={filtresActifs ? 'Aucune opération ne correspond à ces filtres.' : 'Aucune opération.'} />
                </td>
              </tr>
            )}
            {!liste && !erreur && (
              <tr>
                <td colSpan={afficherEmf ? 6 : 5} className="vide"><Chargement /></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {suite && (
        <button type="button" className="btn btn-secondaire centre" onClick={() => void afficherPlus()} disabled={plus}>
          {plus ? 'Chargement…' : 'Afficher les opérations plus anciennes'}
        </button>
      )}
    </div>
  );
}

/** Détail d'une opération : ce qui était prévu, ce qui a été écrit, ce que l'opérateur a répondu. */
export function DetailOperationPage({ base, noms }: { base: string; noms: Noms }) {
  const { id = '' } = useParams();
  const [d, setD] = useState<DetailOperation | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    lireOperation(id)
      .then((r) => actif && (setD(r), setErreur(null)))
      .catch((e) => actif && setErreur(messageErreurRegistre(e)));
    return () => {
      actif = false;
    };
  }, [id]);

  const nomCompte = (type: string, titulaireType: string, titulaireId: string) =>
    titulaireType === 'EMF' ? LIBELLES_TYPE_COMPTE[type] ?? type : `${LIBELLES_TYPE_COMPTE[type] ?? type} · ${noms[titulaireId] ?? titulaireId}`;

  return (
    <section>
      <Link to={base} className="retour">
        ← Retour aux opérations
      </Link>
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!d && !erreur && <Chargement />}
      {d && (
        <>
          <div className="entete-page">
            <div>
              <h1>
                {LIBELLES_TYPE_OPERATION[d.operation.type] ?? d.operation.type} <PastilleStatut statut={d.operation.statut} />
              </h1>
              <p className="sous-titre">
                {formaterFcfa(d.operation.montant)}
                {d.operation.frais > 0 && ` (dont frais ${formaterFcfa(d.operation.frais)})`} · {noms[d.operation.emf_id] ?? d.operation.emf_id}
              </p>
            </div>
          </div>
          {d.operation.motif_echec && <p className="alerte alerte-erreur">Motif : {d.operation.motif_echec}</p>}
          {d.operation.statut === 'EN_ATTENTE_OPERATEUR' && (
            <p className="alerte alerte-avertissement">
              En attente de la confirmation de l’opérateur : aucun montant n’est crédité tant qu’elle n’est pas reçue et vérifiée.
            </p>
          )}

          <div className="examen examen-ecritures">
            <div className="carte">
              <h2>Informations</h2>
              <dl className="details">
                <dt>Référence NTÊMO</dt>
                <dd>
                  <code>{d.operation.reference_unique}</code>
                </dd>
                <dt>Titulaire</dt>
                <dd>{d.operation.titulaire_id ? (noms[d.operation.titulaire_id] ?? d.operation.titulaire_id) : '—'}</dd>
                {d.operation.operateur && (
                  <>
                    <dt>Opérateur</dt>
                    <dd>
                      {d.operation.operateur === 'MTN' ? 'MTN Mobile Money' : 'Airtel Money'} · {d.operation.numero_mobile_money}
                    </dd>
                    <dt>Référence de l’opérateur</dt>
                    <dd>{d.operation.ref_operateur ? <code>{d.operation.ref_operateur}</code> : '—'}</dd>
                  </>
                )}
                <dt>Canal</dt>
                <dd>{d.operation.canal}</dd>
                <dt>Initiée le</dt>
                <dd>{dateHeureRegistre(d.operation.initiee_le)}</dd>
                <dt>Terminée le</dt>
                <dd>{dateHeureRegistre(d.operation.terminee_le)}</dd>
              </dl>
            </div>

            <div className="carte">
              <h2>Écritures comptables</h2>
              {d.ecritures.length ? (
                <>
                  <table className="tableau tableau-compact">
                    <thead>
                      <tr>
                        <th>Compte</th>
                        <th className="num">Débit</th>
                        <th className="num">Crédit</th>
                        <th className="num">Solde après</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.ecritures.map((e) => {
                        const m = d.mouvements.find((x) => x.compte_id === e.compte_id);
                        return (
                          <tr key={e.id}>
                            <td>{m ? nomCompte(m.type_compte, m.titulaire_type, m.titulaire_id) : LIBELLES_TYPE_COMPTE[e.type_compte]}</td>
                            <td className="num nowrap">{e.sens === 'DEBIT' ? formaterFcfa(e.montant) : ''}</td>
                            <td className="num nowrap">{e.sens === 'CREDIT' ? formaterFcfa(e.montant) : ''}</td>
                            <td className="num nowrap">{formaterFcfa(e.solde_apres)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>Total (équilibré)</th>
                        <th className="num nowrap">{formaterFcfa(d.ecritures.filter((e) => e.sens === 'DEBIT').reduce((s, e) => s + e.montant, 0))}</th>
                        <th className="num nowrap">{formaterFcfa(d.ecritures.filter((e) => e.sens === 'CREDIT').reduce((s, e) => s + e.montant, 0))}</th>
                        <th />
                      </tr>
                    </tfoot>
                  </table>
                </>
              ) : (
                <>
                  <p className="doux">Aucune écriture : l’opération n’a pas réussi, donc aucun compte n’a bougé. Voici ce qui était prévu :</p>
                  <ul className="liste-simple">
                    {d.mouvements.map((m) => (
                      <li key={m.rang}>
                        {m.sens === 'DEBIT' ? 'Débit' : 'Crédit'} {formaterFcfa(m.montant)} · {nomCompte(m.type_compte, m.titulaire_type, m.titulaire_id)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>

          {d.confirmations.length > 0 && (
            <div className="carte">
              <h2>Confirmations de l’opérateur</h2>
              <table className="tableau tableau-compact">
                <thead>
                  <tr>
                    <th>Reçue le</th>
                    <th>Référence</th>
                    <th>Annoncé</th>
                    <th className="num">Montant annoncé</th>
                    <th>Signature</th>
                    <th>Traitement</th>
                  </tr>
                </thead>
                <tbody>
                  {d.confirmations.map((c, i) => (
                    <tr key={i}>
                      <td className="nowrap">{dateHeureRegistre(c.recu_le)}</td>
                      <td>
                        <code>{c.ref_externe}</code>
                      </td>
                      <td>{c.statut_operateur === 'SUCCES' ? 'Succès' : 'Échec'}</td>
                      <td className="num nowrap">{c.montant === null ? '—' : formaterFcfa(c.montant)}</td>
                      <td>{c.signature_valide ? <span className="pastille pastille-ok">Valide</span> : <span className="pastille pastille-erreur">Invalide</span>}</td>
                      <td>{LIBELLES_CONFIRMATION[c.resultat] ?? c.resultat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {d.liees.length > 0 && (
            <div className="carte">
              <h2>Opérations liées</h2>
              <p className="doux">
                Un retrait se fait en deux temps : l’argent est d’abord réservé sur le compte du client, puis versé, ou libéré si l’opérateur échoue.
              </p>
              <ul className="liste-simple">
                {d.liees.map((o) => (
                  <li key={o.id}>
                    <Link to={`${base}/operation/${o.id}`}>{LIBELLES_TYPE_OPERATION[o.type] ?? o.type}</Link> · {formaterFcfa(o.montant)} ·{' '}
                    <PastilleStatut statut={o.statut} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
