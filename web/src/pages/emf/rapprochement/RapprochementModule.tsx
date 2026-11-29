import { useCallback, useEffect, useState } from 'react';
import { Link, Route, Routes, useParams, useSearchParams } from 'react-router';
import { ChampNombre } from '../../../components/Champ';
import { Colonnes } from '../../../components/Graphiques';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { formaterFcfa } from '../../../lib/format';
import { aujourdhui } from '../../../services/referentielEmf';
import {
  cloturerJournee,
  dateHeureRegistre,
  importerReleve,
  justifierEcart,
  LIBELLES_TYPE_ECART,
  lireJournee,
  lireJournees,
  lireTresorerie,
  messageErreurRegistre,
  type EcartRapprochement,
  type EtatJournee,
  type JourneeResume,
  type Tresorerie,
} from '../../../services/registre';
import { lireReleve, type ResultatLecture } from '../../../services/releveOperateur';
import { decalerJour } from '../../../services/tableauDeBord';
import { useMessage } from '../../admin/plateforme/usePlateforme';

const BASE = '/emf/rapprochement';
const NOM_OPERATEUR = { MTN: 'MTN Mobile Money', AIRTEL: 'Airtel Money' } as const;
const JUSTIFICATION_MIN = 20;

const formatJour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
/** « 2026-11-28 » → « samedi 28/11/2026 ». */
const libelleJour = (j: string) => formatJour.format(new Date(`${j}T12:00:00Z`));

/** Rapprochement quotidien et trésorerie [EMF-04, EMF-10, RG-04]. */
export function RapprochementModule() {
  return (
    <Routes>
      <Route index element={<Accueil />} />
      <Route path="journee/:jour" element={<PageJournee />} />
    </Routes>
  );
}

function Accueil() {
  const [params, setParams] = useSearchParams();
  const onglet = params.get('onglet') === 'tresorerie' ? 'tresorerie' : 'rapprochement';
  return (
    <section>
      <h1>Rapprochement et trésorerie</h1>
      <p className="sous-titre">
        Chaque jour, les opérations du registre sont comparées aux relevés de vos comptes marchands MTN et Airtel. Une journée ne se clôture
        que lorsque chaque écart est justifié.
      </p>
      <Onglets
        onglets={[
          { id: 'rapprochement', libelle: 'Rapprochement quotidien' },
          { id: 'tresorerie', libelle: 'Trésorerie' },
        ]}
        actif={onglet}
        onChange={(o) => setParams(o === 'rapprochement' ? {} : { onglet: o })}
      />
      {onglet === 'rapprochement' ? <ListeJournees /> : <OngletTresorerie />}
    </section>
  );
}

function etatJourneeResume(j: JourneeResume): { libelle: string; classe: string; aFaire: boolean } {
  if (j.statut === 'CLOTURE') return { libelle: 'Clôturée', classe: 'pastille-ok', aFaire: false };
  if (j.statut === 'ECARTS') return { libelle: `${j.ecarts_ouverts} écart(s) à justifier`, classe: 'pastille-erreur', aFaire: true };
  if (j.statut === 'JUSTIFIE') return { libelle: 'Justifiée, à clôturer', classe: 'pastille-avert', aFaire: true };
  if (j.statut === 'EN_COURS') return { libelle: 'Relevés importés, à clôturer', classe: 'pastille-avert', aFaire: true };
  if (j.operations > 0) return { libelle: 'À rapprocher', classe: 'pastille-avert', aFaire: true };
  return { libelle: 'Aucune opération', classe: 'pastille-neutre', aFaire: false };
}

function ListeJournees() {
  const [jour] = useState(aujourdhui);
  const [toutes, setToutes] = useState(false);
  const [liste, setListe] = useState<JourneeResume[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    // Hier et avant : la journée en cours ne se rapproche qu'une fois terminée.
    lireJournees(decalerJour(jour, -30), decalerJour(jour, -1))
      .then(setListe)
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [jour]);

  if (erreur)
    return (
      <p className="alerte alerte-erreur" role="alert">
        {erreur}
      </p>
    );
  if (!liste) return <p className="doux">Chargement…</p>;

  const aFaire = liste.filter((j) => etatJourneeResume(j).aFaire);
  const derniere = liste.find((j) => j.statut === 'CLOTURE');
  const ouverts = liste.reduce((s, j) => s + j.ecarts_ouverts, 0);
  // Les journées sans opération ni rapprochement n'ont rien à vérifier : repliées par défaut.
  const vides = liste.filter((j) => j.operations === 0 && !j.statut);
  const affichees = toutes ? liste : liste.filter((j) => j.operations > 0 || j.statut);

  return (
    <div className="pile">
      <div className="grille-indicateurs grille-indicateurs-larges">
        <div className={`carte indicateur ${aFaire.length ? 'indicateur-alerte' : ''}`}>
          <strong>{aFaire.length}</strong>
          <span>journée(s) à rapprocher ou à clôturer</span>
        </div>
        <div className={`carte indicateur ${ouverts ? 'indicateur-alerte' : ''}`}>
          <strong>{ouverts}</strong>
          <span>écart(s) en attente de justification</span>
        </div>
        <div className="carte indicateur">
          <strong>{derniere ? `${derniere.journee.slice(8, 10)}/${derniere.journee.slice(5, 7)}` : '—'}</strong>
          <span>dernière journée clôturée</span>
        </div>
      </div>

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
            {affichees.map((j) => {
              const e = etatJourneeResume(j);
              return (
                <tr key={j.journee} className={e.aFaire ? '' : 'ligne-inactive'}>
                  <td className="premiere-majuscule">{libelleJour(j.journee)}</td>
                  <td className="num">{j.operations}</td>
                  <td>
                    <span className={`pastille ${e.classe}`}>{e.libelle}</span>
                  </td>
                  <td className="actions-ligne">
                    {(j.operations > 0 || j.statut) && (
                      <Link to={`${BASE}/journee/${j.journee}`} className="btn-lien">
                        {e.aFaire ? 'Rapprocher' : 'Consulter'}
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {vides.length > 0 && (
        <button type="button" className="btn-lien centre" onClick={() => setToutes(!toutes)}>
          {toutes ? 'Masquer les journées sans opération' : `Afficher aussi les ${vides.length} journées sans opération mobile money`}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Une journée

function PageJournee() {
  const { jour = '' } = useParams();
  const { message, signaler } = useMessage();
  const [etat, setEtat] = useState<EtatJournee | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    lireJournee(jour)
      .then((e) => {
        setEtat(e);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [jour, version]);

  const cloturee = etat?.rapprochement?.statut === 'CLOTURE';

  return (
    <section>
      <Link to={BASE} className="retour">
        ← Retour aux journées
      </Link>
      <h1 className="premiere-majuscule">Rapprochement du {libelleJour(jour)}</h1>
      <MessageModule message={message} />
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!etat && !erreur && <p className="doux">Chargement…</p>}
      {etat && (
        <div className="pile">
          {cloturee ? (
            <ResumeCloture etat={etat} />
          ) : etat.blocages.length > 0 ? (
            <div className="carte carte-attention">
              <h2>Avant de clôturer</h2>
              <ul className="liste-simple">
                {etat.blocages.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="alerte alerte-succes" role="status">
              Tout concorde ou chaque écart est justifié : la journée peut être clôturée.
            </p>
          )}

          <div className="grille-graphiques">
            {(['MTN', 'AIRTEL'] as const).map((op) => (
              <CarteOperateur
                key={op}
                operateur={op}
                etat={etat}
                modifiable={!cloturee && !etat.ecarts.some((e) => e.operateur === op && e.justification)}
                onImport={(texte) => {
                  signaler('ok', texte);
                  recharger();
                }}
                onErreur={(t) => signaler('erreur', t)}
                journee={jour}
              />
            ))}
          </div>

          {etat.ecarts.length > 0 && (
            <div className="carte">
              <h2>Écarts ({etat.ecarts.length})</h2>
              <div className="pile">
                {etat.ecarts.map((e) => (
                  <LigneEcart
                    key={e.id}
                    ecart={e}
                    modifiable={!cloturee}
                    onJustifie={() => {
                      signaler('ok', 'Écart justifié.');
                      recharger();
                    }}
                    onErreur={(t) => signaler('erreur', t)}
                  />
                ))}
              </div>
            </div>
          )}

          {!cloturee && etat.blocages.length === 0 && (
            <FormulaireCloture
              journee={jour}
              onCloture={(t) => {
                signaler('ok', t);
                recharger();
              }}
              onErreur={(t) => signaler('erreur', t)}
            />
          )}
        </div>
      )}
    </section>
  );
}

function CarteOperateur({
  operateur,
  etat,
  journee,
  modifiable,
  onImport,
  onErreur,
}: {
  operateur: 'MTN' | 'AIRTEL';
  etat: EtatJournee;
  journee: string;
  modifiable: boolean;
  onImport: (texte: string) => void;
  onErreur: (texte: string) => void;
}) {
  const t = etat.operateurs[operateur];
  const [lecture, setLecture] = useState<(ResultatLecture & { fichier: string }) | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const net = (x: { entrees: number; sorties: number }) => x.entrees - x.sorties;
  const importe = operateur === 'MTN' ? etat.rapprochement?.releve_mtn_importe_le : etat.rapprochement?.releve_airtel_importe_le;
  const difference = t.releve ? net(t.releve) - net(t.plateforme) : null;

  const lireFichier = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2_000_000) return onErreur('Fichier trop volumineux (2 Mo au plus).');
    setLecture({ ...lireReleve(await f.text()), fichier: f.name });
  };

  const envoyer = async () => {
    if (!lecture) return;
    setEnvoi(true);
    try {
      const r = await importerReleve(journee, operateur, lecture.lignes);
      setLecture(null);
      onImport(`Relevé ${operateur === 'MTN' ? 'MTN' : 'Airtel'} importé : ${r.lignes} ligne(s), ${r.ecarts ? `${r.ecarts} écart(s) détecté(s)` : 'aucun écart'}.`);
    } catch (e) {
      onErreur(messageErreurRegistre(e));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="carte">
      <div className="entete-carte">
        <h2>{NOM_OPERATEUR[operateur]}</h2>
        {importe ? <span className="pastille pastille-ok">Relevé importé</span> : t.plateforme.nombre > 0 ? <span className="pastille pastille-avert">Relevé attendu</span> : null}
      </div>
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
            <td>Entrées (dépôts)</td>
            <td className="num nowrap">{formaterFcfa(t.plateforme.entrees)}</td>
            <td className="num nowrap">{t.releve ? formaterFcfa(t.releve.entrees) : '—'}</td>
          </tr>
          <tr>
            <td>Sorties (retraits)</td>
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
      {difference !== null && (
        <p className={difference === 0 ? 'texte-ok' : 'texte-alerte'}>
          {difference === 0 ? 'Les totaux concordent.' : `Différence de ${formaterFcfa(Math.abs(difference))} entre le relevé et le registre.`}
        </p>
      )}

      {modifiable && (
        <div className="import-releve">
          <label className="btn btn-secondaire">
            {importe ? 'Remplacer le relevé…' : 'Choisir le relevé (CSV)…'}
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label={`Relevé ${operateur}`}
              onChange={(e) => {
                void lireFichier(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {lecture && (
            <div className="apercu-releve">
              <p>
                <strong>{lecture.fichier}</strong> : {lecture.lignes.length} ligne(s) lisible(s)
                {lecture.lignes.length > 0 &&
                  `, entrées ${formaterFcfa(lecture.lignes.filter((l) => l.sens === 'ENTREE').reduce((s, l) => s + l.montant, 0))}, sorties ${formaterFcfa(
                    lecture.lignes.filter((l) => l.sens === 'SORTIE').reduce((s, l) => s + l.montant, 0),
                  )}`}
                .
              </p>
              {lecture.erreurs.length > 0 ? (
                <div className="alerte alerte-erreur" role="alert">
                  Fichier refusé, corrigez-le puis réessayez :
                  <ul className="liste-simple">
                    {lecture.erreurs.slice(0, 8).map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                    {lecture.erreurs.length > 8 && <li>… et {lecture.erreurs.length - 8} autre(s).</li>}
                  </ul>
                </div>
              ) : (
                <div className="actions">
                  <button type="button" className="btn btn-primaire" disabled={envoi} onClick={() => void envoyer()}>
                    {envoi ? 'Import…' : 'Importer ce relevé'}
                  </button>
                  <button type="button" className="btn-lien" onClick={() => setLecture(null)}>
                    Annuler
                  </button>
                </div>
              )}
            </div>
          )}
          <p className="doux aide-import">Export CSV du portail de l’opérateur : colonnes Date, Référence, Type (encaissement, décaissement), Montant.</p>
        </div>
      )}
    </div>
  );
}

function LigneEcart({ ecart: e, modifiable, onJustifie, onErreur }: { ecart: EcartRapprochement; modifiable: boolean; onJustifie: () => void; onErreur: (t: string) => void }) {
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const court = texte.trim().length < JUSTIFICATION_MIN;

  const envoyer = async () => {
    setEnvoi(true);
    try {
      await justifierEcart(e.id, texte);
      onJustifie();
    } catch (err) {
      onErreur(messageErreurRegistre(err));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className={`ecart ${e.justification ? 'ecart-justifie' : ''}`}>
      <div className="ecart-entete">
        <span className={`pastille ${e.justification ? 'pastille-ok' : 'pastille-erreur'}`}>{LIBELLES_TYPE_ECART[e.type_ecart]}</span>
        <strong>{e.operateur === 'MTN' ? 'MTN' : 'Airtel'}</strong>
        {e.ref_operateur && <code>{e.ref_operateur}</code>}
        {e.operation_id && <Link to={`/emf/comptes/operation/${e.operation_id}`}>voir l’opération</Link>}
      </div>
      <p>{e.detail}</p>
      {e.justification ? (
        <p className="ecart-justification">
          <strong>Justifié</strong> par {e.resolu_par_nom} le {dateHeureRegistre(e.resolu_le)} : {e.justification}
        </p>
      ) : (
        modifiable && (
          <div className="ecart-formulaire">
            <label htmlFor={`justif-${e.id}`}>Justification ({JUSTIFICATION_MIN} caractères minimum)</label>
            <textarea
              id={`justif-${e.id}`}
              rows={2}
              value={texte}
              onChange={(x) => setTexte(x.target.value)}
              placeholder="Ce qui s’est passé, ce qui a été vérifié, et la régularisation prévue…"
            />
            <button type="button" className="btn btn-secondaire" disabled={court || envoi} onClick={() => void envoyer()}>
              {envoi ? 'Enregistrement…' : 'Justifier'}
            </button>
          </div>
        )
      )}
    </div>
  );
}

function FormulaireCloture({ journee, onCloture, onErreur }: { journee: string; onCloture: (t: string) => void; onErreur: (t: string) => void }) {
  // Champ vide = NaN (convention de ChampNombre).
  const [mtn, setMtn] = useState(NaN);
  const [airtel, setAirtel] = useState(NaN);
  const [banque, setBanque] = useState(NaN);
  const [envoi, setEnvoi] = useState(false);
  const entier = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const complet = entier(mtn) && entier(airtel) && (Number.isNaN(banque) || entier(banque));

  const envoyer = async () => {
    if (!complet) return;
    setEnvoi(true);
    try {
      const r = await cloturerJournee(journee, { mtn, airtel, banque: Number.isNaN(banque) ? null : banque });
      onCloture(`Journée clôturée. Taux de couverture : ${r.taux_couverture === null ? '—' : `${r.taux_couverture.toLocaleString('fr-FR')} %`}.`);
    } catch (e) {
      onErreur(messageErreurRegistre(e));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="carte">
      <h2>Clôturer la journée</h2>
      <p className="doux">
        Saisissez les soldes réels en fin de journée, lus sur le portail de chaque opérateur et sur le relevé bancaire. Ils servent à mesurer la
        couverture de l’épargne des clients. Une journée clôturée ne peut plus être modifiée.
      </p>
      <div className="grille-champs">
        <ChampNombre libelle="Solde constaté MTN" valeur={mtn} onChange={setMtn} suffixe="FCFA" />
        <ChampNombre libelle="Solde constaté Airtel" valeur={airtel} onChange={setAirtel} suffixe="FCFA" />
        <ChampNombre libelle="Solde bancaire (facultatif)" valeur={banque} onChange={setBanque} suffixe="FCFA" />
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primaire" disabled={!complet || envoi} onClick={() => void envoyer()}>
          {envoi ? 'Clôture…' : 'Clôturer la journée'}
        </button>
      </div>
    </div>
  );
}

function ResumeCloture({ etat }: { etat: EtatJournee }) {
  const r = etat.rapprochement!;
  const tresorerie = (r.solde_constate_mtn ?? 0) + (r.solde_constate_airtel ?? 0) + (r.solde_constate_banque ?? 0);
  const taux = r.encours_clients ? Math.round((tresorerie / r.encours_clients) * 1000) / 10 : null;
  return (
    <div className="carte carte-calme">
      <h2>Journée clôturée</h2>
      <p className="doux">
        Par {r.cloture_par_nom} le {dateHeureRegistre(r.cloture_le)}. Plus aucune modification n’est possible.
      </p>
      <div className="chiffres">
        <div>
          <strong>{formaterFcfa(tresorerie)}</strong>
          <span>trésorerie constatée (MTN, Airtel, banque)</span>
        </div>
        <div>
          <strong>{formaterFcfa(r.encours_clients ?? 0)}</strong>
          <span>encours dû aux clients en fin de journée</span>
        </div>
        <div>
          <strong className={taux !== null && taux < 100 ? 'texte-alerte' : ''}>{taux === null ? '—' : `${taux.toLocaleString('fr-FR')} %`}</strong>
          <span>taux de couverture</span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Trésorerie

function OngletTresorerie() {
  const [t, setT] = useState<Tresorerie | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    lireTresorerie()
      .then(setT)
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, []);
  if (erreur)
    return (
      <p className="alerte alerte-erreur" role="alert">
        {erreur}
      </p>
    );
  if (!t) return <p className="doux">Chargement…</p>;

  const derniere = t.clotures[0];
  const serie = [...t.clotures].reverse();
  return (
    <div className="pile">
      {derniere && derniere.taux_couverture !== null && derniere.taux_couverture < 100 && (
        <p className="alerte alerte-erreur" role="alert">
          À la dernière clôture, la trésorerie constatée ne couvrait que {derniere.taux_couverture.toLocaleString('fr-FR')} % de l’épargne des clients.
          Réapprovisionnez les comptes (demande à double validation dans « Validations en attente »).
        </p>
      )}
      <div className="grille-indicateurs grille-indicateurs-larges">
        <div className="carte indicateur indicateur-principal">
          <strong>{derniere?.taux_couverture === null || !derniere ? '—' : `${derniere.taux_couverture.toLocaleString('fr-FR')} %`}</strong>
          <span>taux de couverture à la dernière clôture{derniere ? ` (${derniere.journee.slice(8, 10)}/${derniere.journee.slice(5, 7)})` : ''}</span>
        </div>
        <div className="carte indicateur">
          <strong>{formaterFcfa(t.registre.encours_clients)}</strong>
          <span>encours dû aux clients, à l’instant</span>
        </div>
        <div className="carte indicateur">
          <strong>{formaterFcfa(t.registre.mtn)}</strong>
          <span>compte marchand MTN selon le registre</span>
        </div>
        <div className="carte indicateur">
          <strong>{formaterFcfa(t.registre.airtel)}</strong>
          <span>compte marchand Airtel selon le registre</span>
        </div>
      </div>

      {serie.length > 0 ? (
        <>
          <div className="carte">
            <Colonnes
              titre="Taux de couverture à chaque clôture (trésorerie constatée ÷ encours des clients)"
              entete={['Journée', 'Couverture (%)']}
              format={(n) => `${n.toLocaleString('fr-FR')} %`}
              labelTous={Math.max(2, Math.ceil(serie.length / 8))}
              points={serie.map((c) => ({
                libelle: `${c.journee.slice(8, 10)}/${c.journee.slice(5, 7)}`,
                valeur: c.taux_couverture ?? 0,
                detail: `${c.journee.slice(8, 10)}/${c.journee.slice(5, 7)} : ${c.taux_couverture?.toLocaleString('fr-FR') ?? '—'} % (${formaterFcfa(
                  c.solde_constate_mtn + c.solde_constate_airtel + (c.solde_constate_banque ?? 0),
                )} pour ${formaterFcfa(c.encours_clients)} dus)`,
              }))}
            />
          </div>
          <div className="carte carte-tableau">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Journée</th>
                  <th className="num">MTN constaté</th>
                  <th className="num">Airtel constaté</th>
                  <th className="num">Banque</th>
                  <th className="num">Encours des clients</th>
                  <th className="num">Couverture</th>
                </tr>
              </thead>
              <tbody>
                {t.clotures.map((c) => (
                  <tr key={c.journee}>
                    <td>
                      <Link to={`${BASE}/journee/${c.journee}`}>{`${c.journee.slice(8, 10)}/${c.journee.slice(5, 7)}/${c.journee.slice(0, 4)}`}</Link>
                    </td>
                    <td className="num nowrap">{formaterFcfa(c.solde_constate_mtn)}</td>
                    <td className="num nowrap">{formaterFcfa(c.solde_constate_airtel)}</td>
                    <td className="num nowrap">{c.solde_constate_banque === null ? '—' : formaterFcfa(c.solde_constate_banque)}</td>
                    <td className="num nowrap">{formaterFcfa(c.encours_clients)}</td>
                    <td className={`num ${c.taux_couverture !== null && c.taux_couverture < 100 ? 'texte-alerte' : ''}`}>
                      {c.taux_couverture === null ? '—' : `${c.taux_couverture.toLocaleString('fr-FR')} %`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="doux">Aucune journée clôturée pour le moment : le taux de couverture apparaîtra à la première clôture.</p>
      )}
    </div>
  );
}

