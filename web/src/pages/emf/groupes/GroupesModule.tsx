import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Onglets } from '../../../components/Onglets';
import { formaterFcfa } from '../../../lib/format';
import {
  LIBELLES_CATEGORIE_COLLECTE,
  LIBELLES_FREQUENCE,
  LIBELLES_STATUT_COLLECTE,
  LIBELLES_STATUT_RETRAIT,
  LIBELLES_STATUT_TONTINE,
  collectesDeLEmf,
  lireCollecte,
  lireTontine,
  paiementsTontine,
  tontinesDeLEmf,
  type Collecte,
  type Contribution,
  type RetraitCollecte,
  type Tontine,
} from '../../../services/groupes';
import { etatCollecte, etatCycle, type EtatCycle, type Paiement } from '../../../services/moteurTontine';
import { aujourdhui } from '../../../services/referentielEmf';
import { TableauCycle } from '../../commun/groupes/TableauCycle';
import { Chargement } from '../../../components/EtatVide';

const dateFr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

/** Supervision des tontines et collectes des clients de l'EMF [EMF-01, EMF-12, TON-08]. */
export function GroupesModule() {
  return (
    <Routes>
      <Route index element={<Accueil />} />
      <Route path="tontine/:id" element={<DetailTontine />} />
      <Route path="collecte/:id" element={<DetailCollecte />} />
    </Routes>
  );
}

const CLASSES_STATUT_TONTINE = { RECRUTEMENT: 'pastille-info', EN_COURS: 'pastille-ok', SUSPENDUE: 'pastille-avert', TERMINEE: 'pastille-off', ANNULEE: 'pastille-off' } as const;

function Accueil() {
  const { session } = useAuth();
  const emfId = session?.emfId ?? '';
  const [onglet, setOnglet] = useState<'tontines' | 'collectes'>('tontines');
  const [tontines, setTontines] = useState<{ t: Tontine; etat: EtatCycle | null }[] | null>(null);
  const [collectes, setCollectes] = useState<Collecte[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [jour] = useState(aujourdhui);

  useEffect(() => {
    Promise.all([tontinesDeLEmf(emfId), collectesDeLEmf(emfId)])
      .then(async ([ts, cs]) => {
        const avecEtat = await Promise.all(
          ts.map(async (t) => ({ t, etat: t.date_debut ? etatCycle({ ...t, date_debut: t.date_debut }, await paiementsTontine(t.id), jour) : null })),
        );
        // Les tontines à risque d'abord, puis celles en cours.
        avecEtat.sort(
          (a, b) =>
            Number(!!b.etat?.membres.some((m) => m.risque_eleve)) - Number(!!a.etat?.membres.some((m) => m.risque_eleve)) ||
            (b.etat?.taux_defaut ?? -1) - (a.etat?.taux_defaut ?? -1),
        );
        setTontines(avecEtat);
        setCollectes(cs);
      })
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger les tontines et collectes.');
      });
  }, [emfId, jour]);

  const nbRisque = tontines?.filter((x) => x.etat?.membres.some((m) => m.risque_eleve)).length ?? 0;

  return (
    <section>
      <h1>Tontines et collectes</h1>
      <p className="sous-titre">
        Les groupes de vos clients. Les fonds sont sur des comptes de groupe tenus par votre établissement (EMF-12) ; cet écran permet
        d’en suivre le bon déroulement.
      </p>
      {erreur && <p className="alerte alerte-erreur">{erreur}</p>}
      {nbRisque > 0 && (
        <p className="alerte alerte-erreur">
          {nbRisque} tontine(s) présentent un risque élevé : un membre déjà servi ne paie plus ses cotisations.
        </p>
      )}
      <Onglets
        onglets={[
          { id: 'tontines', libelle: `Tontines${tontines ? ` (${tontines.length})` : ''}` },
          { id: 'collectes', libelle: `Collectes${collectes ? ` (${collectes.length})` : ''}` },
        ]}
        actif={onglet}
        onChange={setOnglet}
      />

      {onglet === 'tontines' && (
        <div className="carte carte-tableau">
          <table className="tableau">
            <thead>
              <tr>
                <th>Tontine</th>
                <th>Cotisation</th>
                <th>Membres</th>
                <th>Avancement</th>
                <th>Défaut</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {(tontines ?? []).map(({ t, etat }) => {
                const risque = etat?.membres.some((m) => m.risque_eleve);
                return (
                  <tr key={t.id} className={risque ? 'ligne-risque' : ''}>
                    <td>
                      <Link to={`tontine/${t.id}`}>
                        <strong>{t.nom}</strong>
                      </Link>
                      <div className="doux">créée par {t.createur_nom}</div>
                    </td>
                    <td className="nowrap">
                      {formaterFcfa(t.montant_cotisation)}
                      <div className="doux">{LIBELLES_FREQUENCE[t.frequence].toLowerCase()}</div>
                    </td>
                    <td>{t.membres.length}</td>
                    <td className="nowrap">
                      {!etat ? 'Pas commencée' : etat.termine ? 'Cycle terminé' : `Tour ${etat.tour_courant} / ${etat.tours.length}`}
                    </td>
                    <td>
                      {etat?.taux_defaut == null ? (
                        '—'
                      ) : (
                        <span className={etat.taux_defaut > 0 ? 'texte-erreur' : ''}>{etat.taux_defaut} %</span>
                      )}
                      {risque && <div className="pastille pastille-off">Risque élevé</div>}
                    </td>
                    <td>
                      <span className={`pastille ${CLASSES_STATUT_TONTINE[t.statut]}`}>{LIBELLES_STATUT_TONTINE[t.statut]}</span>
                    </td>
                  </tr>
                );
              })}
              {tontines && tontines.length === 0 && (
                <tr>
                  <td colSpan={6} className="vide">Aucune tontine.</td>
                </tr>
              )}
              {!tontines && !erreur && (
                <tr>
                  <td colSpan={6} className="vide"><Chargement /></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {onglet === 'collectes' && (
        <div className="carte carte-tableau">
          <table className="tableau">
            <thead>
              <tr>
                <th>Collecte</th>
                <th>Catégorie</th>
                <th>Objectif</th>
                <th>Clôture</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {(collectes ?? []).map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to={`collecte/${c.id}`}>
                      <strong>{c.titre}</strong>
                    </Link>
                    <div className="doux">créée par {c.createur_nom}</div>
                  </td>
                  <td>{LIBELLES_CATEGORIE_COLLECTE[c.categorie]}</td>
                  <td className="nowrap">{c.montant_objectif ? formaterFcfa(c.montant_objectif) : 'Libre'}</td>
                  <td className="nowrap">{dateFr(c.date_cloture)}</td>
                  <td>{LIBELLES_STATUT_COLLECTE[c.statut]}</td>
                </tr>
              ))}
              {collectes && collectes.length === 0 && (
                <tr>
                  <td colSpan={5} className="vide">Aucune collecte.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DetailTontine() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const [donnees, setDonnees] = useState<{ t: Tontine; p: Paiement[] } | null | undefined>(undefined);
  const [jour] = useState(aujourdhui);

  useEffect(() => {
    let actif = true;
    Promise.all([lireTontine(id), paiementsTontine(id)])
      .then(([t, p]) => actif && setDonnees(t ? { t, p } : null))
      .catch(() => actif && setDonnees(null));
    return () => {
      actif = false;
    };
  }, [id]);

  if (donnees === undefined) return <Chargement />;
  if (!donnees || donnees.t.emf_id !== session?.emfId) {
    return (
      <section>
        <Link to="../.." relative="path" className="retour">← Tontines et collectes</Link>
        <p className="alerte alerte-erreur">Tontine introuvable ou inaccessible.</p>
      </section>
    );
  }
  const { t, p } = donnees;
  return (
    <section>
      <Link to="../.." relative="path" className="retour">← Tontines et collectes</Link>
      <div className="entete-page">
        <div>
          <h1>
            {t.nom} <span className={`pastille ${CLASSES_STATUT_TONTINE[t.statut]}`}>{LIBELLES_STATUT_TONTINE[t.statut]}</span>
          </h1>
          <p className="sous-titre">
            Créée par {t.createur_nom} · {t.membres.length} membres · {t.date_debut ? `début le ${dateFr(t.date_debut)}` : 'date de début à fixer'} · délai de grâce {t.delai_grace_jours} j ·
            pénalité de retard {formaterFcfa(t.penalite_retard)} · garantie {formaterFcfa(t.montant_garantie)}
          </p>
        </div>
      </div>
      <div className="carte">
        {t.statut === 'RECRUTEMENT' ? (
          <p>La tontine recrute encore ses membres : le cycle n’a pas commencé.</p>
        ) : (
          <TableauCycle tontine={t} paiements={p} aujourdhui={jour} />
        )}
      </div>
    </section>
  );
}

function DetailCollecte() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const [d, setD] = useState<{ collecte: Collecte; contributions: Contribution[]; retraits: RetraitCollecte[] } | null | undefined>(undefined);

  useEffect(() => {
    let actif = true;
    lireCollecte(id)
      .then((x) => actif && setD(x))
      .catch(() => actif && setD(null));
    return () => {
      actif = false;
    };
  }, [id]);

  const etat = useMemo(
    () =>
      d
        ? etatCollecte(
            d.collecte.montant_objectif,
            d.contributions.map((c) => ({ montant: c.montant, contributeur: c.contributeur_uid ?? c.nom })),
            d.retraits.filter((r) => r.statut === 'EXECUTE'),
          )
        : null,
    [d],
  );

  if (d === undefined) return <Chargement />;
  if (!d || !etat || d.collecte.emf_id !== session?.emfId) {
    return (
      <section>
        <Link to="../.." relative="path" className="retour">← Tontines et collectes</Link>
        <p className="alerte alerte-erreur">Collecte introuvable ou inaccessible.</p>
      </section>
    );
  }
  const { collecte: c, contributions, retraits } = d;
  return (
    <section>
      <Link to="../.." relative="path" className="retour">← Tontines et collectes</Link>
      <h1>
        {c.titre} <span className="pastille pastille-info">{LIBELLES_STATUT_COLLECTE[c.statut]}</span>
      </h1>
      <p className="sous-titre">
        {LIBELLES_CATEGORIE_COLLECTE[c.categorie]} · créée par {c.createur_nom} · clôture le {dateFr(c.date_cloture)} · trésorier{' '}
        {c.tresorier.nom}, validateur {c.validateur.nom}
      </p>
      <div className="carte pile">
        <div className="grille-indicateurs">
          <CarteIndicateur titre="Collecté" icone="wallet" valeur={formaterFcfa(etat.total_contributions)} meta={`collectés${c.montant_objectif ? ` sur ${formaterFcfa(c.montant_objectif)}` : ''}`} />
          <CarteIndicateur titre="Contributeurs" icone="users" valeur={etat.nb_contributeurs} meta="contributeurs" />
          <CarteIndicateur titre="Retraits" icone="activity" valeur={formaterFcfa(etat.total_retraits)} meta={`retirés (commission ${formaterFcfa(etat.total_commissions)})`} />
          <CarteIndicateur titre="Solde" icone="layers" valeur={formaterFcfa(etat.solde)} meta="solde du compte de groupe" />
        </div>
        {etat.progression !== null && (
          <div className="barre-progression" role="progressbar" aria-valuenow={etat.progression} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${etat.progression}%` }} />
            <span>{etat.progression} % de l’objectif</span>
          </div>
        )}

        <h3>Retraits</h3>
        <p className="doux">Chaque retrait exige la validation du trésorier ET d’un second responsable, deux personnes distinctes (RG-07).</p>
        <div className="carte-tableau">
          <table className="tableau tableau-compact">
            <thead>
              <tr>
                <th>Date</th>
                <th>Montant</th>
                <th>Motif</th>
                <th>Validations</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {retraits.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{dateFr(r.date)}</td>
                  <td className="nowrap">
                    {formaterFcfa(r.montant)}
                    <div className="doux">commission {formaterFcfa(r.commission)}</div>
                  </td>
                  <td>
                    {r.motif}
                    <div className="doux">vers {r.beneficiaire}</div>
                  </td>
                  <td>
                    {r.validations.length === 0
                      ? '—'
                      : r.validations.map((v) => (
                          <div key={v.uid}>
                            {v.nom} <span className="doux">({v.role === 'TRESORIER' ? 'trésorier' : 'validateur'}, {dateFr(v.date)})</span>
                          </div>
                        ))}
                  </td>
                  <td>{LIBELLES_STATUT_RETRAIT[r.statut]}</td>
                </tr>
              ))}
              {retraits.length === 0 && (
                <tr>
                  <td colSpan={5} className="vide">Aucun retrait.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <h3>Contributions</h3>
        <div className="carte-tableau">
          <table className="tableau tableau-compact">
            <thead>
              <tr>
                <th>Date</th>
                <th>Contributeur</th>
                <th>Montant</th>
              </tr>
            </thead>
            <tbody>
              {contributions.map((x) => (
                <tr key={x.id}>
                  <td className="nowrap">{dateFr(x.date)}</td>
                  <td>{x.anonyme ? <span className="doux">Anonyme (pour les membres)</span> : x.nom}</td>
                  <td className="nowrap">{formaterFcfa(x.montant)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="doux">
          L’anonymat choisi par un contributeur est respecté ici aussi (COT-03) : son nom n’est pas enregistré avec la contribution. Son
          identité reste dans le registre de l’EMF, pour la conformité.
        </p>
      </div>
    </section>
  );
}
