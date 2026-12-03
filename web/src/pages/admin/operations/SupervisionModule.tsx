import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import { Barres, Colonnes } from '../../../components/Graphiques';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Onglets } from '../../../components/Onglets';
import { formatCompact, formaterFcfa } from '../../../lib/format';
import { listerEmf, type Emf } from '../../../services/emf';
import { aujourdhui } from '../../../services/referentielEmf';
import {
  dateHeureRegistre,
  LIBELLES_CONFIRMATION,
  LIBELLES_TYPE_OPERATION,
  lireSupervision,
  messageErreurRegistre,
  type Supervision,
} from '../../../services/registre';
import { decalerJour, part, serieJournaliere } from '../../../services/tableauDeBord';
import { DetailOperationPage, JournalOperations, type Noms } from '../../commun/registre/Operations';
import { TachesOnglet } from './TachesOnglet';
import { DetailJourneeLecture, RapprochementsEmfLecture, VueRapprochements } from '../../commun/rapprochement/VueRapprochements';
import { Chargement, EtatVide } from '../../../components/EtatVide';

const BASE = '/admin/operations';
const PERIODES = [
  { jours: 7, libelle: '7 jours' },
  { jours: 30, libelle: '30 jours' },
  { jours: 90, libelle: '90 jours' },
];
const jourMois = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Supervision des opérations [ADM-04] : l'administration NTÊMO voit tous les EMF, numéros masqués. */
export function SupervisionModule() {
  const [emfs, setEmfs] = useState<Emf[]>([]);
  useEffect(() => {
    listerEmf().then(setEmfs).catch(console.error);
  }, []);
  const noms = useMemo<Noms>(() => Object.fromEntries(emfs.map((e) => [e.code, e.sigle])), [emfs]);

  return (
    <Routes>
      <Route index element={<Accueil emfs={emfs} noms={noms} />} />
      <Route path="operation/:id" element={<DetailOperationPage base={BASE} noms={noms} />} />
      <Route path="rapprochement/:emfId" element={<RapprochementsEmfLecture base={BASE} retour={`${BASE}?onglet=rapprochements`} noms={noms} />} />
      <Route path="rapprochement/:emfId/:jour" element={<DetailJourneeLecture base={BASE} noms={noms} />} />
    </Routes>
  );
}

function Accueil({ emfs, noms }: { emfs: Emf[]; noms: Noms }) {
  const [params, setParams] = useSearchParams();
  const param = params.get('onglet');
  const onglet = param === 'operations' || param === 'rapprochements' || param === 'taches' ? param : 'ensemble';
  return (
    <section>
      <h1>Supervision des opérations</h1>
      <p className="sous-titre">
        Activité financière de tous les EMF partenaires, lue dans le registre. Les numéros mobile money sont masqués : NTÊMO supervise sans
        accéder aux coordonnées complètes des clients.
      </p>
      <Onglets
        onglets={[
          { id: 'ensemble', libelle: 'Vue d’ensemble' },
          { id: 'operations', libelle: 'Toutes les opérations' },
          { id: 'rapprochements', libelle: 'Rapprochements EMF' },
          { id: 'taches', libelle: 'Traitements automatiques' },
        ]}
        actif={onglet}
        onChange={(o) => setParams(o === 'ensemble' ? {} : { onglet: o })}
      />
      {onglet === 'ensemble' && <VueEnsembleSupervision base={BASE} emfs={emfs} noms={noms} />}
      {onglet === 'operations' && <JournalOperations base={BASE} noms={noms} afficherEmf numerosMasques rechercheInitiale={params.get('recherche') ?? ''} />}
      {onglet === 'rapprochements' && <VueRapprochements base={BASE} noms={noms} />}
      {onglet === 'taches' && <TachesOnglet noms={noms} />}
    </section>
  );
}

export function VueEnsembleSupervision({ base, emfs, noms }: { base: string; emfs: Emf[]; noms: Noms }) {
  const [jour] = useState(aujourdhui);
  const [jours, setJours] = useState(30);
  const [emf, setEmf] = useState('');
  const [s, setS] = useState<Supervision | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const du = decalerJour(jour, -(jours - 1));

  useEffect(() => {
    let actif = true;
    lireSupervision(du, jour, emf || null)
      .then((r) => actif && (setS(r), setErreur(null)))
      .catch((e) => actif && setErreur(messageErreurRegistre(e)));
    return () => {
      actif = false;
    };
  }, [du, jour, emf]);

  const t = useMemo(() => {
    if (!s) return null;
    const somme = (k: 'reussies' | 'echouees' | 'en_attente' | 'volume_depots' | 'volume_retraits' | 'frais') => s.parEmf.reduce((x, l) => x + l[k], 0);
    const reussies = somme('reussies');
    const echouees = somme('echouees');
    return {
      reussies,
      echouees,
      depots: somme('volume_depots'),
      retraits: somme('volume_retraits'),
      frais: somme('frais'),
      tauxEchec: part(echouees, reussies + echouees),
      serie: serieJournaliere(s.periode.du, s.periode.au, s.parJour, { volume: 0, nombre: 0 }),
    };
  }, [s]);

  return (
    <div className="pile">
      <div className="barre-filtres">
        <div className="segments" role="group" aria-label="Période">
          {PERIODES.map((p) => (
            <button key={p.jours} type="button" className={jours === p.jours ? 'actif' : ''} aria-pressed={jours === p.jours} onClick={() => setJours(p.jours)}>
              {p.libelle}
            </button>
          ))}
        </div>
        <select aria-label="EMF" value={emf} onChange={(e) => setEmf(e.target.value)}>
          <option value="">Tous les EMF</option>
          {emfs.map((e) => (
            <option key={e.code} value={e.code}>
              {e.sigle}
            </option>
          ))}
        </select>
        <span className="doux">
          du {jourMois(du)} au {jourMois(jour)}
        </span>
      </div>

      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!s && !erreur && <Chargement />}

      {s && t && (
        <>
          {/* Ce qui demande une action : toujours à l'instant présent. */}
          {(s.integrite.length > 0 || s.attentesAnormales.length > 0 || s.confirmationsSuspectes.length > 0) && (
            <div className="carte carte-attention">
              <h2>À examiner</h2>
              {s.integrite.length > 0 && (
                <p className="alerte alerte-erreur">
                  <strong>Intégrité du registre : {s.integrite.length} compte(s) dont le solde ne correspond pas à la somme des écritures.</strong> Bloquer
                  les opérations concernées et prévenir l’équipe technique.
                </p>
              )}
              {s.attentesAnormales.length > 0 && (
                <>
                  <h3>Opérations sans réponse de l’opérateur depuis plus de 15 minutes ({s.attentesAnormales.length})</h3>
                  <ul className="liste-simple">
                    {s.attentesAnormales.map((o) => (
                      <li key={o.id}>
                        <Link to={`${base}/operation/${o.id}`}>
                          {LIBELLES_TYPE_OPERATION[o.type]} de {formaterFcfa(o.montant)}
                        </Link>{' '}
                        · {noms[o.emf_id] ?? o.emf_id} · {o.operateur} {o.numero_mobile_money} · lancée le {dateHeureRegistre(o.initiee_le)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {s.confirmationsSuspectes.length > 0 && (
                <>
                  <h3>Confirmations d’opérateur rejetées ({s.confirmationsSuspectes.length})</h3>
                  <p className="doux">Aucune n’a crédité de compte. Une signature invalide peut signaler une tentative de fraude : à transmettre à l’opérateur.</p>
                  <ul className="liste-simple">
                    {s.confirmationsSuspectes.map((c, i) => (
                      <li key={i}>
                        <strong>{LIBELLES_CONFIRMATION[c.resultat] ?? c.resultat}</strong> · {c.operateur} · réf. <code>{c.ref_externe}</code>
                        {c.montant !== null && ` · ${formaterFcfa(c.montant)} annoncés`} · {dateHeureRegistre(c.recu_le)}
                        {c.emf_id && ` · ${noms[c.emf_id] ?? c.emf_id}`}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {s.integrite.length === 0 && (
            <p className="alerte alerte-succes" role="status">
              Intégrité du registre vérifiée : le solde de chaque compte est égal à la somme de ses écritures.
            </p>
          )}

          <div className="grille-indicateurs grille-indicateurs-larges">
            <CarteIndicateur titre="Dépôts" icone="activity" valeur={formaterFcfa(t.depots)} meta="déposés par mobile money" />
            <CarteIndicateur titre="Retraits" icone="wallet" valeur={formaterFcfa(t.retraits)} meta="retirés par mobile money" />
            <CarteIndicateur titre="Frais perçus" icone="layers" valeur={formaterFcfa(t.frais)} meta="frais perçus par les EMF" />
            <CarteIndicateur
              titre="Taux d’échec"
              icone="alert"
              valeur={t.tauxEchec === null ? '—' : `${t.tauxEchec} %`}
              meta={`d’échecs · ${t.reussies} réussie(s), ${t.echouees} échouée(s)`}
              alerte={(t.tauxEchec ?? 0) >= 10}
            />
          </div>

          <div className="grille-graphiques">
            <div className="carte">
              <Colonnes
                titre="Volume mobile money par jour (dépôts et retraits réussis)"
                entete={['Jour', 'Volume (FCFA)']}
                format={formatCompact}
                labelTous={Math.max(2, Math.ceil(t.serie.length / 8))}
                points={t.serie.map((j) => ({
                  libelle: jourMois(j.jour),
                  valeur: j.volume,
                  detail: `${jourMois(j.jour)} : ${formaterFcfa(j.volume)} (${j.nombre} opération${j.nombre > 1 ? 's' : ''})`,
                }))}
              />
            </div>
            <div className="carte">
              {s.echecs.length ? (
                <Barres
                  titre="Échecs par motif"
                  entete={['Motif', 'Opérations']}
                  points={s.echecs.map((e) => ({ libelle: e.motif, valeur: e.nombre, detail: `${e.motif} : ${e.nombre}` }))}
                />
              ) : (
                <>
                  <h2>Échecs par motif</h2>
                  <p className="doux">Aucun échec sur la période.</p>
                </>
              )}
            </div>
          </div>

          <div className="carte carte-tableau">
            <table className="tableau">
              <thead>
                <tr>
                  <th>EMF</th>
                  <th className="num">Dépôts</th>
                  <th className="num">Retraits</th>
                  <th className="num">Frais</th>
                  <th className="num">Réussies</th>
                  <th className="num">Échouées</th>
                  <th className="num">En attente</th>
                </tr>
              </thead>
              <tbody>
                {s.parEmf.map((l) => (
                  <tr key={l.emf_id}>
                    <td>
                      <strong>{noms[l.emf_id] ?? l.emf_id}</strong>
                    </td>
                    <td className="num nowrap">{formaterFcfa(l.volume_depots)}</td>
                    <td className="num nowrap">{formaterFcfa(l.volume_retraits)}</td>
                    <td className="num nowrap">{formaterFcfa(l.frais)}</td>
                    <td className="num">{l.reussies}</td>
                    <td className="num">{l.echouees}</td>
                    <td className="num">{l.en_attente ? <span className="pastille pastille-avert">{l.en_attente}</span> : 0}</td>
                  </tr>
                ))}
                {s.parEmf.length === 0 && (
                  <tr>
                    <td colSpan={7} className="vide">
                      <EtatVide icone="activity" titre="Aucune opération mobile money sur la période." />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
