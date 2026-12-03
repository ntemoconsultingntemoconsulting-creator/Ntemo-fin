import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { formaterFcfa } from '../../../lib/format';
import { listerEmf } from '../../../services/emf';
import {
  apercuFacturation,
  etablirReleve,
  libelleMois,
  LIBELLES_STATUT_FACTURE,
  LIBELLES_STATUT_RELEVE,
  listerFactures,
  montantEncaisse,
  resteAPayer,
  listerReleves,
  type ApercuEmf,
  type Facture,
  type Releve,
} from '../../../services/facturation';
import { nomsDesGroupes } from '../../../services/groupes';
import { aujourdhui } from '../../../services/referentielEmf';
import { messageErreurRegistre } from '../../../services/registre';
import { ListeAvoirs, PageAvoir, PageFacture, PageReleve, PastilleReleve, TableFactures, TableReleves, type Noms } from '../../commun/facturation/Facturation';
import { useMessage } from '../plateforme/usePlateforme';
import { BarreFiltres, PeriodeFiltre, SelectFiltre } from '../../../components/Filtres';
import { dansPeriode, enOptions } from '../../../components/filtresOutils';
import { Chargement } from '../../../components/EtatVide';

const BASE = '/admin/facturation';

/** Facturation des EMF [FAC-03..06] : relevés mensuels, factures, encaissements. */
export function FacturationModule() {
  const [noms, setNoms] = useState<Noms>({});
  useEffect(() => {
    Promise.all([listerEmf(), nomsDesGroupes()])
      .then(([emfs, groupes]) => setNoms({ ...groupes, ...Object.fromEntries(emfs.map((e) => [e.code, e.sigle])) }))
      .catch(console.error);
  }, []);
  return (
    <Routes>
      <Route index element={<Accueil noms={noms} />} />
      <Route path="releve/:id" element={<PageReleve base={BASE} cote="ntemo" noms={noms} />} />
      <Route path="facture/:id" element={<PageFacture base={BASE} cote="ntemo" />} />
      <Route path="avoir/:id" element={<PageAvoir base={BASE} reglable />} />
    </Routes>
  );
}

/** Les 12 derniers mois terminés, du plus récent au plus ancien. */
function moisTermines(jour: string): string[] {
  const [a, m] = jour.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 2 - i, 15));
    return d.toISOString().slice(0, 7);
  });
}

/** EMF présents dans une liste de relevés ou de factures. */
const optionsEmf = (l: readonly { emf_id: string }[], noms: Noms) =>
  [...new Set(l.map((x) => x.emf_id))].map((id) => ({ valeur: id, libelle: noms[id] ?? id })).sort((a, b) => a.libelle.localeCompare(b.libelle));

function Accueil({ noms }: { noms: Noms }) {
  const [params, setParams] = useSearchParams();
  const onglet = params.get('onglet') === 'factures' ? 'factures' : 'releves';
  return (
    <section>
      <h1>Facturation</h1>
      <p className="sous-titre">
        Chaque mois, NTÊMO facture à chaque EMF sa part des commissions réellement prélevées (tours de tontine, retraits de collecte) et la
        licence prévue par la convention. L’EMF valide le relevé, ce qui émet la facture, ou le conteste.
      </p>
      <Onglets
        onglets={[
          { id: 'releves', libelle: 'Relevés mensuels' },
          { id: 'factures', libelle: 'Factures' },
        ]}
        actif={onglet}
        onChange={(o) => setParams(o === 'releves' ? {} : { onglet: o })}
      />
      {onglet === 'releves' ? <OngletReleves noms={noms} /> : <OngletFactures noms={noms} />}
    </section>
  );
}

function OngletReleves({ noms }: { noms: Noms }) {
  const [jour] = useState(aujourdhui);
  const mois = useMemo(() => moisTermines(jour), [jour]);
  const [periode, setPeriode] = useState(mois[0]);
  // Aperçu associé au mois chargé : tant qu'il ne correspond pas au mois choisi, on affiche « Chargement… ».
  const [charge, setCharge] = useState<{ periode: string; apercus: ApercuEmf[] } | null>(null);
  const [historique, setHistorique] = useState<Releve[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [emf, setEmf] = useState('');
  const [statut, setStatut] = useState('');
  const [envoi, setEnvoi] = useState<string | null>(null);
  const { message, signaler } = useMessage();
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let actif = true;
    Promise.all([apercuFacturation(periode), listerReleves()])
      .then(([a, h]) => {
        if (!actif) return;
        setCharge({ periode, apercus: a });
        setHistorique(h);
        setErreur(null);
      })
      .catch((e) => actif && setErreur(messageErreurRegistre(e)));
    return () => {
      actif = false;
    };
  }, [periode, version]);

  const apercus = charge?.periode === periode ? charge.apercus : null;

  const etablir = async (emf: string) => {
    setEnvoi(emf);
    try {
      const r = await etablirReleve(emf, periode);
      signaler('ok', `Relevé établi (${formaterFcfa(r.montant_ht)} HT). Vérifiez-le, puis envoyez-le à l’EMF.`);
      recharger();
    } catch (e) {
      signaler('erreur', messageErreurRegistre(e));
    } finally {
      setEnvoi(null);
    }
  };

  return (
    <div className="pile">
      <MessageModule message={message} />
      <div className="barre-filtres">
        <label className="filtre-date">
          Mois à facturer
          <select value={periode} onChange={(e) => setPeriode(e.target.value)} aria-label="Mois à facturer">
            {mois.map((m) => (
              <option key={m} value={m}>
                {libelleMois(m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!apercus && !erreur && <Chargement />}
      {apercus && (
        <div className="carte carte-tableau">
          <table className="tableau">
            <caption className="legende-tableau premiere-majuscule">{libelleMois(periode)} : un relevé par EMF</caption>
            <thead>
              <tr>
                <th>EMF</th>
                <th>Convention</th>
                <th className="num">Commissions (part NTÊMO)</th>
                <th className="num">Licence</th>
                <th className="num">Total HT</th>
                <th>Relevé</th>
              </tr>
            </thead>
            <tbody>
              {apercus.map((a) => {
                const actif = a.releves.find((r) => r.statut !== 'ANNULE');
                const licence = a.apercu ? a.apercu.montant_ht - a.apercu.part_ntemo : 0;
                return (
                  <tr key={a.emf.code}>
                    <td>
                      <strong>{a.emf.sigle}</strong>
                      <div className="doux">{a.emf.raison_sociale}</div>
                    </td>
                    <td>
                      {a.convention ? (
                        <>
                          {a.convention.reference}
                          <div className="doux">part NTÊMO {a.convention.part_ntemo_pct.toLocaleString('fr-FR')} %</div>
                        </>
                      ) : (
                        <span className="texte-alerte">Aucune convention signée</span>
                      )}
                    </td>
                    {actif ? (
                      <>
                        <td className="num nowrap">{formaterFcfa(actif.part_ntemo)}</td>
                        <td className="num nowrap">{formaterFcfa(actif.montant_ht - actif.part_ntemo)}</td>
                        <td className="num nowrap">
                          <strong>{formaterFcfa(actif.montant_ht)}</strong>
                        </td>
                        <td>
                          <Link to={`${BASE}/releve/${actif.id}`}>
                            <PastilleReleve statut={actif.statut} />
                          </Link>
                        </td>
                      </>
                    ) : a.apercu ? (
                      <>
                        <td className="num nowrap">
                          {formaterFcfa(a.apercu.part_ntemo)}
                          <div className="doux">sur {formaterFcfa(a.apercu.total_commissions)} prélevés</div>
                        </td>
                        <td className="num nowrap">
                          {formaterFcfa(licence)}
                          <div className="doux">{a.apercu.clients_actifs} client(s) actif(s)</div>
                        </td>
                        <td className="num nowrap">{formaterFcfa(a.apercu.montant_ht)}</td>
                        <td>
                          {a.apercu.montant_ht > 0 ? (
                            <button type="button" className="btn btn-primaire" disabled={envoi !== null} onClick={() => void etablir(a.emf.code)}>
                              {envoi === a.emf.code ? 'Établissement…' : 'Établir le relevé'}
                            </button>
                          ) : (
                            <span className="pastille pastille-neutre">Rien à facturer</span>
                          )}
                        </td>
                      </>
                    ) : (
                      <td colSpan={4} className="doux">
                        Ajoutez une convention signée dans la fiche de l’EMF pour pouvoir le facturer.
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h2>Tous les relevés</h2>
      <BarreFiltres actif={emf !== '' || statut !== ''} onReinitialiser={() => [setEmf, setStatut].forEach((vider) => vider(''))}>
        <SelectFiltre libelle="EMF" tous="Tous les EMF" options={optionsEmf(historique, noms)} valeur={emf} onChange={setEmf} />
        <SelectFiltre libelle="Statut" tous="Tous les statuts" options={enOptions(LIBELLES_STATUT_RELEVE)} valeur={statut} onChange={setStatut} />
      </BarreFiltres>
      <TableReleves
        base={BASE}
        releves={historique.filter((r) => (!emf || r.emf_id === emf) && (!statut || r.statut === statut))}
        noms={noms}
        afficherEmf
      />
    </div>
  );
}

function OngletFactures({ noms }: { noms: Noms }) {
  const [factures, setFactures] = useState<Facture[] | null>(null);
  const [recherche, setRecherche] = useState('');
  const [emf, setEmf] = useState('');
  const [statut, setStatut] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [jour] = useState(aujourdhui);
  useEffect(() => {
    listerFactures()
      .then(setFactures)
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, []);
  if (erreur)
    return (
      <p className="alerte alerte-erreur" role="alert">
        {erreur}
      </p>
    );
  if (!factures) return <Chargement />;
  const aEncaisser = factures.filter((f) => f.statut === 'EMISE');
  const enRetard = aEncaisser.filter((f) => f.date_echeance < jour);
  const q = recherche.trim().toLowerCase();
  const affichees = factures.filter(
    (f) =>
      (!q || f.numero.toLowerCase().includes(q)) &&
      (!emf || f.emf_id === emf) &&
      (!statut || (statut === 'ECHUE' ? enRetard.includes(f) : f.statut === statut)) &&
      dansPeriode(f.date_emission.slice(0, 10), du, au),
  );
  const encaisse = factures.reduce((s, f) => s + montantEncaisse(f), 0);
  return (
    <div className="pile">
      <div className="grille-indicateurs grille-indicateurs-larges">
        <CarteIndicateur titre="À encaisser" icone="wallet" valeur={formaterFcfa(aEncaisser.reduce((s, f) => s + resteAPayer(f), 0))} meta={`à encaisser (${aEncaisser.length} facture(s))`} />
        <CarteIndicateur titre="Échus" icone="alert" valeur={formaterFcfa(enRetard.reduce((s, f) => s + resteAPayer(f), 0))} meta={`échus et impayés (${enRetard.length})`} alerte={enRetard.length > 0} />
        <CarteIndicateur titre="Encaissés" icone="shield" valeur={formaterFcfa(encaisse)} meta="versés par les EMF (avoirs et déductions retirés)" />
      </div>
      <BarreFiltres
        recherche={recherche}
        onRecherche={setRecherche}
        indice="N° de facture…"
        actif={[recherche, emf, statut, du, au].some(Boolean)}
        onReinitialiser={() => [setRecherche, setEmf, setStatut, setDu, setAu].forEach((vider) => vider(''))}
      >
        <SelectFiltre libelle="EMF" tous="Tous les EMF" options={optionsEmf(factures, noms)} valeur={emf} onChange={setEmf} />
        <SelectFiltre
          libelle="Statut"
          tous="Tous les statuts"
          options={enOptions({ ...LIBELLES_STATUT_FACTURE, ECHUE: 'Échue, impayée' })}
          valeur={statut}
          onChange={setStatut}
        />
        <PeriodeFiltre du={du} au={au} onDu={setDu} onAu={setAu} />
      </BarreFiltres>
      <TableFactures base={BASE} factures={affichees} noms={noms} afficherEmf />
      <ListeAvoirs base={BASE} noms={noms} afficherEmf />
    </div>
  );
}
