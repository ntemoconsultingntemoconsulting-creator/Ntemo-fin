import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Colonnes } from '../../../components/Graphiques';
import { formaterFcfa } from '../../../lib/format';
import { aujourdhui } from '../../../services/referentielEmf';
import {
  dateHeureRegistre,
  LIBELLES_TYPE_ECART,
  lireJournee,
  lireJournees,
  lireSyntheseRapprochements,
  lireTresorerie,
  messageErreurRegistre,
  type EtatJournee,
  type JourneeResume,
  type SyntheseRapprochementEmf,
  type Tresorerie,
} from '../../../services/registre';
import { decalerJour } from '../../../services/tableauDeBord';
import { Chargement } from '../../../components/EtatVide';

const formatJour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const libelleJour = (j: string) => formatJour.format(new Date(`${j}T12:00:00Z`));

function etatJourneeResume(j: JourneeResume): { libelle: string; classe: string; aFaire: boolean } {
  if (j.statut === 'CLOTURE') return { libelle: 'Clôturée', classe: 'pastille-ok', aFaire: false };
  if (j.statut === 'ECARTS') return { libelle: `${j.ecarts_ouverts} écart(s) à justifier`, classe: 'pastille-erreur', aFaire: true };
  if (j.statut === 'JUSTIFIE') return { libelle: 'Justifiée, à clôturer', classe: 'pastille-avert', aFaire: true };
  if (j.statut === 'EN_COURS') return { libelle: 'Relevés importés, à clôturer', classe: 'pastille-avert', aFaire: true };
  if (j.operations > 0) return { libelle: 'À rapprocher', classe: 'pastille-avert', aFaire: true };
  return { libelle: 'Aucune opération', classe: 'pastille-neutre', aFaire: false };
}

/** Vue transversale en lecture seule des rapprochements de tous les EMF (NTÊMO et auditeur). */
export function VueRapprochements({ base, noms }: { base: string; noms: Record<string, string> }) {
  const [jour] = useState(aujourdhui);
  const [jours, setJours] = useState(30);
  const [liste, setListe] = useState<SyntheseRapprochementEmf[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    lireSyntheseRapprochements(decalerJour(jour, -jours), decalerJour(jour, -1))
      .then((l) => actif && setListe(l))
      .catch((e) => actif && setErreur(messageErreurRegistre(e)));
    return () => {
      actif = false;
    };
  }, [jour, jours]);

  if (erreur)
    return (
      <p className="alerte alerte-erreur" role="alert">
        {erreur}
      </p>
    );
  if (!liste) return <Chargement />;

  const totalOuverts = liste.reduce((s, l) => s + l.ecarts_ouverts, 0);
  const totalEnCours = liste.reduce((s, l) => s + l.en_cours, 0);
  const totalClotures = liste.reduce((s, l) => s + l.clotures, 0);

  return (
    <div className="pile">
      <div className="barre-filtres">
        <div className="segments" role="group" aria-label="Période">
          {[7, 30, 90].map((n) => (
            <button key={n} type="button" className={jours === n ? 'actif' : ''} aria-pressed={jours === n} onClick={() => setJours(n)}>
              {n} jours
            </button>
          ))}
        </div>
      </div>
      <div className="grille-indicateurs grille-indicateurs-larges">
        <CarteIndicateur titre="Journées clôturées" icone="shield" valeur={totalClotures} meta={`journées clôturées (${jours} derniers jours)`} />
        <CarteIndicateur
          titre="À rapprocher"
          icone="clock"
          valeur={totalEnCours}
          meta="journée(s) en attente de clôture"
          alerte={totalEnCours > 0}
        />
        <CarteIndicateur
          titre="Écarts ouverts"
          icone="alert"
          valeur={totalOuverts}
          meta="écart(s) non justifié(s)"
          alerte={totalOuverts > 0}
        />
      </div>

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>EMF</th>
              <th className="num">Jours actifs</th>
              <th className="num">Clôturées</th>
              <th className="num">À clôturer</th>
              <th className="num">Écarts ouverts</th>
              <th>Dernière clôture</th>
              <th className="num">Couverture</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {liste.map((l) => (
              <tr key={l.emf_id}>
                <td>
                  <strong>{noms[l.emf_id] ?? l.emf_id}</strong>
                  <div className="doux">{l.emf_id}</div>
                </td>
                <td className="num">{l.jours_activite}</td>
                <td className="num">{l.clotures}</td>
                <td className="num">{l.en_cours ? <span className="pastille pastille-avert">{l.en_cours}</span> : 0}</td>
                <td className="num">{l.ecarts_ouverts ? <span className="pastille pastille-erreur">{l.ecarts_ouverts}</span> : 0}</td>
                <td className="nowrap">{l.derniere_cloture ? l.derniere_cloture.split('-').reverse().join('/') : '—'}</td>
                <td className="num">
                  {l.dernier_taux_couverture === null ? (
                    '—'
                  ) : (
                    <span className={`pastille ${l.dernier_taux_couverture < 100 ? 'pastille-erreur' : 'pastille-ok'}`}>
                      {l.dernier_taux_couverture.toLocaleString('fr-FR')} %
                    </span>
                  )}
                </td>
                <td className="actions-ligne">
                  <Link to={`${base}/rapprochement/${l.emf_id}`} className="btn-lien">
                    Consulter
                  </Link>
                </td>
              </tr>
            ))}
            {liste.length === 0 && (
              <tr>
                <td colSpan={8} className="vide">
                  Aucun rapprochement ni opération mobile money sur les 30 derniers jours.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Détail des rapprochements et de la trésorerie d'un EMF en lecture seule. */
export function RapprochementsEmfLecture({ base, retour, noms }: { base: string; retour: string; noms: Record<string, string> }) {
  const { emfId = '' } = useParams();
  const [jour] = useState(aujourdhui);
  const [journees, setJournees] = useState<JourneeResume[] | null>(null);
  const [treso, setTreso] = useState<Tresorerie | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!emfId) return;
    Promise.all([lireJournees(decalerJour(jour, -30), decalerJour(jour, -1), emfId), lireTresorerie(emfId)])
      .then(([j, t]) => {
        setJournees(j);
        setTreso(t);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [emfId, jour]);

  const derniere = treso?.clotures[0];
  const serie = treso ? [...treso.clotures].reverse() : [];

  return (
    <section>
      <Link to={retour} className="retour">
        ← Retour aux rapprochements
      </Link>
      <h1>Rapprochements · {noms[emfId] ?? emfId}</h1>
      <p className="sous-titre">Consultation en lecture seule des rapprochements quotidiens et de la trésorerie.</p>

      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {(!journees || !treso) && !erreur && <Chargement />}

      {journees && treso && (
        <div className="pile">
          <div className="grille-indicateurs grille-indicateurs-larges">
            <CarteIndicateur
              titre="Couverture"
              icone="shield"
              valeur={derniere?.taux_couverture === null || !derniere ? '—' : `${derniere.taux_couverture.toLocaleString('fr-FR')} %`}
              meta={derniere ? `dernière clôture (${derniere.journee.slice(8, 10)}/${derniere.journee.slice(5, 7)})` : 'aucune clôture'}
            />
            <CarteIndicateur titre="Encours clients" icone="users" valeur={formaterFcfa(treso.registre.encours_clients)} meta="encours dû aux clients" />
            <CarteIndicateur titre="Marchand MTN" icone="wallet" valeur={formaterFcfa(treso.registre.mtn)} meta="compte marchand MTN" />
            <CarteIndicateur titre="Marchand Airtel" icone="wallet" valeur={formaterFcfa(treso.registre.airtel)} meta="compte marchand Airtel" />
          </div>

          {serie.length > 0 && (
            <div className="carte">
              <Colonnes
                titre="Taux de couverture à chaque clôture"
                entete={['Journée', 'Couverture (%)']}
                format={(n) => `${n.toLocaleString('fr-FR')} %`}
                labelTous={Math.max(2, Math.ceil(serie.length / 8))}
                points={serie.map((c) => ({
                  libelle: `${c.journee.slice(8, 10)}/${c.journee.slice(5, 7)}`,
                  valeur: c.taux_couverture ?? 0,
                  detail: `${c.journee.slice(8, 10)}/${c.journee.slice(5, 7)} : ${c.taux_couverture?.toLocaleString('fr-FR') ?? '—'} %`,
                }))}
              />
            </div>
          )}

          <div className="carte carte-tableau">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Journée</th>
                  <th className="num">Opérations mobile money</th>
                  <th>État</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {journees
                  .filter((j) => j.operations > 0 || j.statut)
                  .map((j) => {
                    const e = etatJourneeResume(j);
                    return (
                      <tr key={j.journee}>
                        <td className="premiere-majuscule">{libelleJour(j.journee)}</td>
                        <td className="num">{j.operations}</td>
                        <td>
                          <span className={`pastille ${e.classe}`}>{e.libelle}</span>
                        </td>
                        <td className="actions-ligne">
                          <Link to={`${base}/rapprochement/${emfId}/${j.journee}`} className="btn-lien">
                            Détail
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

/** Détail d'une journée de rapprochement en lecture seule (NTÊMO et auditeur). */
export function DetailJourneeLecture({ base, noms }: { base: string; noms: Record<string, string> }) {
  const { emfId = '', jour = '' } = useParams();
  const [etat, setEtat] = useState<EtatJournee | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!emfId || !jour) return;
    lireJournee(jour, emfId)
      .then((e) => {
        setEtat(e);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [emfId, jour]);

  const cloturee = etat?.rapprochement?.statut === 'CLOTURE';
  const net = (x: { entrees: number; sorties: number }) => x.entrees - x.sorties;

  return (
    <section>
      <Link to={`${base}/rapprochement/${emfId}`} className="retour">
        ← Retour à {noms[emfId] ?? emfId}
      </Link>
      <h1 className="premiere-majuscule">
        {noms[emfId] ?? emfId} · {libelleJour(jour)}
      </h1>
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!etat && !erreur && <Chargement />}
      {etat && (
        <div className="pile">
          {cloturee && etat.rapprochement && (
            <div className="carte carte-calme">
              <h2>Journée clôturée</h2>
              <p>
                Clôturée par {etat.rapprochement.cloture_par_nom} le {dateHeureRegistre(etat.rapprochement.cloture_le)} · encours clients{' '}
                {formaterFcfa(etat.rapprochement.encours_clients ?? 0)} · soldes constatés : MTN{' '}
                {formaterFcfa(etat.rapprochement.solde_constate_mtn ?? 0)}, Airtel {formaterFcfa(etat.rapprochement.solde_constate_airtel ?? 0)}
                {etat.rapprochement.solde_constate_banque !== null && `, banque ${formaterFcfa(etat.rapprochement.solde_constate_banque)}`}.
              </p>
            </div>
          )}

          <div className="grille-graphiques">
            {(['MTN', 'AIRTEL'] as const).map((op) => {
              const t = etat.operateurs[op];
              return (
                <div key={op} className="carte">
                  <h2>{op === 'MTN' ? 'MTN Mobile Money' : 'Airtel Money'}</h2>
                  <table className="tableau tableau-compact">
                    <thead>
                      <tr>
                        <th />
                        <th className="num">Registre</th>
                        <th className="num">Relevé</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Opérations</td>
                        <td className="num">{t.plateforme.nombre}</td>
                        <td className="num">{t.releve?.nombre ?? '—'}</td>
                      </tr>
                      <tr>
                        <td>Entrées</td>
                        <td className="num nowrap">{formaterFcfa(t.plateforme.entrees)}</td>
                        <td className="num nowrap">{t.releve ? formaterFcfa(t.releve.entrees) : '—'}</td>
                      </tr>
                      <tr>
                        <td>Sorties</td>
                        <td className="num nowrap">{formaterFcfa(t.plateforme.sorties)}</td>
                        <td className="num nowrap">{t.releve ? formaterFcfa(t.releve.sorties) : '—'}</td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>Solde du jour</th>
                        <th className="num nowrap">{formaterFcfa(net(t.plateforme))}</th>
                        <th className="num nowrap">{t.releve ? formaterFcfa(net(t.releve)) : '—'}</th>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })}
          </div>

          {etat.ecarts.length > 0 && (
            <div className="carte">
              <h2>Écarts ({etat.ecarts.length})</h2>
              <div className="pile">
                {etat.ecarts.map((e) => (
                  <div key={e.id} className={`ecart ${e.justification ? 'ecart-justifie' : ''}`}>
                    <div className="ecart-entete">
                      <span className={`pastille ${e.justification ? 'pastille-ok' : 'pastille-erreur'}`}>{LIBELLES_TYPE_ECART[e.type_ecart]}</span>
                      <strong>{e.operateur}</strong>
                      {e.ref_operateur && <code>{e.ref_operateur}</code>}
                      {e.operation_id && <Link to={`${base}/operation/${e.operation_id}`}>voir l’opération</Link>}
                    </div>
                    <p>{e.detail}</p>
                    {e.justification && (
                      <p className="ecart-justification">
                        <strong>Justifié</strong> par {e.resolu_par_nom} le {dateHeureRegistre(e.resolu_le)} : {e.justification}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

