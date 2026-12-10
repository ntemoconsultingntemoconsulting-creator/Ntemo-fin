import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { Avatar } from '../../../components/Avatar';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { BarreFiltres, PeriodeFiltre, SelectFiltre } from '../../../components/Filtres';
import { dansPeriode, jourLocal } from '../../../components/filtresOutils';
import { Onglets } from '../../../components/Onglets';
import { UiIcon, type NomUiIcon } from '../../../components/UiIcon';
import { useSource } from '../../../components/useSource';
import { formaterFcfa } from '../../../lib/format';
import { LIBELLES_STATUT_EMF } from '../../../services/emf';
import { resteAPayer } from '../../../services/facturation';
import { libelleMois } from '../../../services/indicateursFinanciers';
import { DOCUMENTS_INSCRIPTION, LIBELLES_TYPE_DOCUMENT, TYPES_DOCUMENT } from '../../../services/plateforme';
import { indicateurs as indicateursReclamations, formaterDuree } from '../../../services/reclamationsRegles';
import { aujourdhui } from '../../../services/referentielEmf';
import { part, RACCOURCIS, resoudrePeriode } from '../../../services/tableauDeBord';
import { chargerTableau, SOURCES_ADMIN, type DonneesTableau } from '../../../services/tableauDeBordDonnees';
import { LIBELLES_ETAT_TACHE, suiviTaches, TACHES } from '../../../services/tachesRegles';
import { ResultatsRecherche } from './RechercheTableau';
import { DernieresOperations, DernieresReclamations, MeilleursAmbassadeurs, Section } from './SectionsTableau';
import { ApercuStatistiques, StatistiquesArgent, StatistiquesClients, StatistiquesReclamations } from './StatistiquesTableau';

const jourMois = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);

type Onglet = 'ensemble' | 'statistiques' | 'partenaires' | 'activite';

/** Alertes montrées d'emblée, les urgentes d'abord ; un bouton affiche les autres. */
const ALERTES_VISIBLES = 6;

const dateLongue = (d: string) => d.split('-').reverse().join('/');

interface Alerte {
  titre: string;
  /** Précision en une ligne : qui, quoi, ou ce qui va se passer. */
  detail: string;
  icone: NomUiIcon;
  /** Page où agir ; sans page, l'action revient à l'EMF. */
  vers?: string;
  urgent?: boolean;
}

/** Résumé d'un module en une ligne compacte, qui ouvre la page du module si le rôle y a accès. */
function CarteModule({ titre, icone, valeur, meta, vers }: { titre: string; icone: NomUiIcon; valeur: ReactNode; meta: ReactNode; vers?: string }) {
  const contenu = (
    <>
      <span className="carte-module-icone">
        <UiIcon nom={icone} taille={22} />
      </span>
      <div>
        <span className="indicateur-titre">{titre}</span>
        <strong>{valeur}</strong>
        <span className="indicateur-meta">{meta}</span>
      </div>
    </>
  );
  return vers ? (
    <Link to={vers} className="carte carte-resume-module">
      {contenu}
    </Link>
  ) : (
    <div className="carte carte-resume-module">{contenu}</div>
  );
}

const compte = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/** Une alerte : icône rouge (urgente) ou orange, titre court, précision ; cliquable s'il y a une page où agir. */
function LigneAlerte({ alerte: a }: { alerte: Alerte }) {
  const contenu = (
    <>
      <span className="alerte-icone">
        <UiIcon nom={a.icone} taille={20} />
      </span>
      <span className="alerte-texte">
        <strong>
          {a.urgent && <span className="sr-only">Urgent : </span>}
          {a.titre}
        </strong>
        <span>{a.detail}</span>
      </span>
      {a.vers && <UiIcon nom="chevron-right" taille={18} />}
    </>
  );
  const classe = `ligne-alerte ${a.urgent ? 'urgente' : ''}`;
  return a.vers ? (
    <Link to={a.vers} className={classe}>
      {contenu}
    </Link>
  ) : (
    <div className={classe}>{contenu}</div>
  );
}

/** Valeur d'une source : « … » pendant l'attente, « — » si elle ne répond pas. */
function lu<T>(source: T | null | undefined, lire: (v: T) => ReactNode): ReactNode {
  return source ? lire(source) : source === null ? '—' : '…';
}

/**
 * Tableau de bord NTÊMO [ADM-05, cahier § 1.3], un onglet par sujet. La vue d'ensemble tient en trois blocs :
 * chiffres clés, alertes, évolution.
 */
export function TableauDeBordNtemo() {
  const { session } = useAuth();
  const [jour] = useState(aujourdhui);
  const [maintenant] = useState(() => new Date());
  const [brut, setBrut] = useState<DonneesTableau | null>(null);
  const [erreur, setErreur] = useState(false);
  const [params, setParams] = useSearchParams();
  const [recherche, setRecherche] = useState('');
  const [toutesAlertes, setToutesAlertes] = useState(false);

  useEffect(() => {
    chargerTableau(jour)
      .then(setBrut)
      .catch(() => setErreur(true));
  }, [jour]);

  // Filtres de la page, gardés dans l'adresse : ils s'appliquent à tous les onglets.
  const emf = params.get('emf') ?? '';
  const du = params.get('du') ?? '';
  const au = params.get('au') ?? '';
  const raccourci = params.get('periode') ?? '6m';
  const periode = useMemo(() => resoudrePeriode({ du, au, raccourci }, jour), [du, au, raccourci, jour]);
  const jourPrecis = `du ${dateLongue(periode.du)} au ${dateLongue(periode.au)}`;
  const regler = (valeurs: Record<string, string>) =>
    setParams((avant) => {
      const p = new URLSearchParams(avant);
      for (const [cle, valeur] of Object.entries(valeurs)) {
        if (valeur) p.set(cle, valeur);
        else p.delete(cle);
      }
      return p;
    });
  const d = useMemo<DonneesTableau | null>(() => {
    if (!brut || !emf) return brut;
    const garder = <T extends { emf_id: string }>(l: T[] | null) => l && l.filter((x) => x.emf_id === emf);
    return {
      ...brut,
      clients: garder(brut.clients),
      emfs: brut.emfs && brut.emfs.filter((e) => e.code === emf),
      reclamations: garder(brut.reclamations),
      tontines: brut.tontines && brut.tontines.filter((t) => t.tontine.emf_id === emf),
      validations: garder(brut.validations),
    };
  }, [brut, emf]);

  const calc = useMemo(() => {
    if (!d) return null;
    const clients = d.clients ?? [];
    const il30 = new Date(`${jour}T00:00:00Z`);
    il30.setUTCDate(il30.getUTCDate() - 30);
    const depuis30 = il30.toISOString().slice(0, 10);
    const rec = d.reclamations
      ? indicateursReclamations(
          d.reclamations.map((r) => ({ statut: r.statut, creeLe: r.created_at?.toDate() ?? maintenant, resolueLe: r.resolue_le?.toDate() ?? null })),
          maintenant,
        )
      : null;
    const tontinesActives = (d.tontines ?? []).filter((t) => t.tontine.statut === 'EN_COURS');
    const echues = tontinesActives.flatMap((t) => t.etat?.cotisations.filter((c) => !['A_VENIR', 'NON_DUE', 'A_PAYER'].includes(c.statut)) ?? []);
    const defauts = echues.filter((c) => c.statut !== 'PAYEE').length;
    const parEmf = (d.emfs ?? []).map((e) => ({
      emf: e,
      clients: clients.filter((c) => c.emf_id === e.code).length,
      verifies: clients.filter((c) => c.emf_id === e.code && c.niveau_kyc >= 2).length,
      tontines: tontinesActives.filter((t) => t.tontine.emf_id === e.code).length,
      reclamations: (d.reclamations ?? []).filter((r) => r.emf_id === e.code && !['RESOLUE', 'REJETEE', 'CLOTUREE'].includes(r.statut)).length,
      validations: (d.validations ?? []).filter((v) => v.emf_id === e.code && v.statut === 'EN_ATTENTE' && v.expire_le > maintenant).length,
    }));
    return {
      clients,
      nouveaux: clients.filter((c) => c.inscrit_le && c.inscrit_le >= periode.du && c.inscrit_le <= periode.au).length,
      nouveaux30: clients.filter((c) => c.inscrit_le && c.inscrit_le >= depuis30).length,
      verifies: clients.filter((c) => c.niveau_kyc >= 2).length,
      rec,
      tontinesActives,
      aRisque: tontinesActives.filter((t) => t.etat?.membres.some((m) => m.risque_eleve)),
      tauxDefaut: part(defauts, echues.length),
      validationsEnAttente: d.validations ? d.validations.filter((v) => v.statut === 'EN_ATTENTE' && v.expire_le > maintenant).length : null,
      parEmf,
      taches: d.executions ? suiviTaches(d.executions, maintenant).filter((t) => t.anormal) : [],
    };
  }, [d, jour, maintenant, periode]);

  // Les dates choisies limitent les réclamations montrées, jamais les alertes : un retard doit toujours se voir.
  const reclamationsPeriode =
    d?.reclamations && periode.datee
      ? d.reclamations.filter((x) => x.created_at && dansPeriode(jourLocal(x.created_at.toDate()), periode.du, periode.au))
      : (d?.reclamations ?? null);

  const estAdmin = session?.roles.some((r) => r === 'SUPER_ADMIN' || r === 'ADMIN_NTEMO') ?? false;
  const estSupport = session?.roles.includes('SUPPORT_NTEMO') ?? false;
  const estCommercial = session?.roles.includes('COMMERCIAL_NTEMO') ?? false;

  // Sources réservées aux administrateurs : chacune à part, une panne n'affecte que ses chiffres.
  const chargerInd = useCallback(() => SOURCES_ADMIN.indicateurs(emf || null, periode), [emf, periode]);
  const chargerSupervision = useCallback((j: string) => SOURCES_ADMIN.supervision(j, emf || null), [emf]);
  const deLEmf = <T extends { emf_id: string }>(l: T[] | null | undefined) => (l && emf ? l.filter((x) => x.emf_id === emf) : l);
  const ind = useSource(estAdmin ? chargerInd : null, jour);
  const supervision = useSource(estAdmin ? chargerSupervision : null, jour);
  const factures = deLEmf(useSource(estAdmin ? SOURCES_ADMIN.factures : null, jour));
  const releves = deLEmf(useSource(estAdmin ? SOURCES_ADMIN.releves : null, jour));
  const rapprochements = deLEmf(useSource(estAdmin ? SOURCES_ADMIN.rapprochements : null, jour));
  const collectes = deLEmf(useSource(estAdmin ? SOURCES_ADMIN.collectes : null, jour));
  const contenus = useSource(estAdmin ? SOURCES_ADMIN.contenus : null, jour);
  const listes = useSource(estAdmin ? SOURCES_ADMIN.listes : null, jour);
  const enAttente =
    estAdmin && [ind, supervision, factures, releves, rapprochements, collectes, contenus, listes].some((x) => x === undefined);

  const noms = Object.fromEntries((brut?.emfs ?? []).map((e) => [e.code, e.sigle]));
  const emfActifs = (d?.emfs ?? []).filter((e) => e.statut === 'ACTIF').length;
  const reussies = (supervision?.parEmf ?? []).reduce((n, l) => n + l.reussies, 0);
  const echouees = (supervision?.parEmf ?? []).reduce((n, l) => n + l.echouees, 0);
  const tauxEchec = part(echouees, reussies + echouees) ?? 0;
  const aEncaisser = (factures ?? []).reduce((n, f) => n + resteAPayer(f), 0);
  const echues = (factures ?? []).filter((f) => f.statut === 'EMISE' && f.date_echeance < jour && resteAPayer(f) > 0).length;
  const contestes = (releves ?? []).filter((r) => r.statut === 'CONTESTE').length;
  const ecarts = (rapprochements ?? []).reduce((n, r) => n + r.ecarts_ouverts, 0);
  const offresActives = contenus ? contenus.offres.filter((o) => o.actif).length : 0;
  const entreesActives = listes ? listes.filter((e) => e.actif).length : 0;

  // ---------- 1. À surveiller : toutes les alertes au même endroit, les urgentes d'abord ----------
  const alertes: Alerte[] = [];
  if (d && calc) {
    if (estAdmin) {
      // Un administrateur doit tout lire : une source refusée est une anomalie à signaler, pas une section de moins.
      const refusees = [
        !d.clients && 'clients',
        !d.emfs && 'EMF',
        !d.reclamations && 'réclamations',
        !d.tontines && 'tontines',
        !d.validations && 'validations',
        !d.executions && 'traitements automatiques',
        collectes === null && 'collectes',
        contenus === null && 'offres et documents',
        listes === null && 'listes de sanctions',
      ].filter((x) => x !== false);
      if (refusees.length > 0)
        alertes.push({ urgent: true, icone: 'lock', titre: compte(refusees.length, 'source illisible', 'sources illisibles'), detail: refusees.join(', ') });
    }
    if (ind === null) alertes.push({ urgent: true, icone: 'activity', titre: 'Registre hors ligne', detail: 'Les chiffres financiers reviendront à son retour' });
    if (supervision?.integrite.length)
      alertes.push({
        urgent: true,
        icone: 'shield',
        vers: '/admin/operations',
        titre: compte(supervision.integrite.length, 'écart d’intégrité', 'écarts d’intégrité'),
        detail: 'Un solde du registre ne correspond pas à ses écritures',
      });
    if (supervision?.attentesAnormales.length)
      alertes.push({
        urgent: true,
        icone: 'clock',
        vers: '/admin/operations',
        titre: compte(supervision.attentesAnormales.length, 'opération bloquée', 'opérations bloquées'),
        detail: 'Sans réponse de l’opérateur depuis plus de 15 minutes',
      });
    if ((calc.rec?.enRetard ?? 0) > 0)
      alertes.push({
        urgent: true,
        icone: 'message',
        vers: '/admin/reclamations',
        titre: compte(calc.rec!.enRetard, 'réclamation en retard', 'réclamations en retard'),
        detail: 'Délai de 48 h dépassé',
      });
    if (tauxEchec >= 10)
      alertes.push({ icone: 'trend', vers: '/admin/operations', titre: `${tauxEchec} % d’échecs mobile money`, detail: 'Sur les 30 derniers jours' });
    for (const t of calc.taches)
      alertes.push({ icone: 'refresh', vers: '/admin/operations?onglet=taches', titre: TACHES[t.tache].libelle, detail: LIBELLES_ETAT_TACHE[t.etat] });
    if (ecarts > 0)
      alertes.push({
        icone: 'check',
        vers: '/admin/operations?onglet=rapprochements',
        titre: compte(ecarts, 'écart de rapprochement', 'écarts de rapprochement'),
        detail: 'À justifier par les EMF',
      });
    if (calc.aRisque.length > 0)
      alertes.push({
        icone: 'users',
        titre: compte(calc.aRisque.length, 'tontine à risque', 'tontines à risque'),
        detail: `Un membre déjà servi ne paie plus : ${calc.aRisque.map((t) => t.tontine.nom).join(', ')}`,
      });
    if ((calc.validationsEnAttente ?? 0) > 0)
      alertes.push({ icone: 'edit', titre: compte(calc.validationsEnAttente!, 'signature en attente', 'signatures en attente'), detail: 'À traiter par les EMF' });
    if (echues > 0)
      alertes.push({ icone: 'wallet', vers: '/admin/facturation?onglet=factures', titre: compte(echues, 'facture impayée', 'factures impayées'), detail: 'Échéance dépassée' });
    if (contestes > 0)
      alertes.push({ icone: 'clipboard', vers: '/admin/facturation', titre: compte(contestes, 'relevé contesté', 'relevés contestés'), detail: 'Par un EMF' });
    // Sans CGU ni politique de confidentialité publiées, l'application n'ouvre pas l'inscription
    // (le client accepte une version précise) : c'est bloquant, donc urgent.
    const manquants = contenus ? TYPES_DOCUMENT.filter((t) => !contenus.documents.some((x) => x.type === t && x.statut === 'PUBLIE')) : [];
    const pourInscrire = manquants.filter((t) => DOCUMENTS_INSCRIPTION.includes(t));
    const autres = manquants.filter((t) => !DOCUMENTS_INSCRIPTION.includes(t));
    if (pourInscrire.length > 0)
      alertes.push({
        urgent: true,
        icone: 'lock',
        vers: '/admin/contenus',
        titre: 'Inscriptions fermées dans l’application',
        detail: `À publier : ${pourInscrire.map((t) => LIBELLES_TYPE_DOCUMENT[t]).join(', ')}`,
      });
    if (autres.length > 0)
      alertes.push({
        icone: 'clipboard',
        vers: '/admin/contenus',
        titre: compte(autres.length, 'document légal à publier', 'documents légaux à publier'),
        detail: autres.map((t) => LIBELLES_TYPE_DOCUMENT[t]).join(', '),
      });
    // Sur toute la plateforme (pas seulement l'EMF filtré) : sans EMF ouvert, aucun compte d'épargne ne s'ouvre.
    if (brut?.emfs && !brut.emfs.some((e) => e.statut === 'ACTIF'))
      alertes.push({
        urgent: true,
        icone: 'lock',
        vers: '/admin/emf',
        titre: 'Aucun EMF ouvert',
        detail: 'Les clients ne peuvent pas ouvrir de compte d’épargne : passez un EMF au statut Actif',
      });
    if (contenus && offresActives === 0)
      alertes.push({ icone: 'layers', vers: '/admin/offres', titre: 'Aucune offre active', detail: 'Les clients ne peuvent pas s’abonner' });
    if (listes && entreesActives === 0)
      alertes.push({ icone: 'search', vers: '/admin/listes', titre: 'Aucune liste de sanctions', detail: 'Les clients ne sont pas comparés' });
    alertes.sort((a, b) => Number(b.urgent ?? false) - Number(a.urgent ?? false));
  }

  // Un onglet par sujet ; chacun n'apparaît que si le rôle a quelque chose à y lire.
  const onglets: { id: Onglet; libelle: string }[] = [
    { id: 'ensemble', libelle: 'Vue d’ensemble' },
    { id: 'statistiques', libelle: 'Statistiques' },
    { id: 'partenaires', libelle: 'Partenaires' },
  ];
  if (estAdmin || d?.reclamations) onglets.push({ id: 'activite', libelle: 'Activité' });
  const onglet = onglets.find((o) => o.id === params.get('onglet'))?.id ?? 'ensemble';

  const urgentes = alertes.filter((a) => a.urgent).length;
  const prenom = session?.fiche?.prenoms ?? '';
  const mois = libelleMois(jour.slice(0, 7), true);
  // Les EMF du plus gros encours au plus petit ; sans le registre, selon le nombre de clients.
  const encours = (code: string) => ind?.parEmf.find((e) => e.emf_id === code)?.encours ?? 0;
  const partenaires = [...(calc?.parEmf ?? [])].sort(
    (a, b) => encours(b.emf.code) - encours(a.emf.code) || b.clients - a.clients || a.emf.sigle.localeCompare(b.emf.sigle),
  );

  return (
    <section className="dashboard">
      <div className="entete-dashboard">
        <div>
          <h1>Bonjour{prenom ? ` ${prenom}` : ''}</h1>
          <p className="sous-titre">
            Tableau de bord de la plateforme · données au {jourMois(jour)}/{jour.slice(0, 4)}
          </p>
        </div>
        <div className="actions-rapides">
          {estAdmin && (
            <Link to="/admin/emf/nouveau" className="btn btn-secondaire">
              <UiIcon nom="building" taille={20} />
              <span>Nouvel EMF</span>
            </Link>
          )}
          {estCommercial && !estAdmin && (
            <Link to="/admin/commercial" className="btn btn-primaire">
              <UiIcon nom="users" taille={20} />
              <span>Ambassadeurs</span>
            </Link>
          )}
          {(estAdmin || estSupport) && (
            <Link to="/admin/reclamations/nouvelle" className="btn btn-primaire">
              <UiIcon nom="message" taille={20} />
              <span>Nouvelle réclamation</span>
            </Link>
          )}
        </div>
      </div>

      {erreur && <p className="alerte alerte-erreur">Impossible de charger le tableau de bord.</p>}
      {!calc && !erreur && <Chargement />}

      {calc && d && (
        <div className="pile">
          <BarreFiltres
            recherche={recherche}
            onRecherche={setRecherche}
            indice="Rechercher un EMF, un client, une réclamation, une facture, une page…"
            actif={recherche !== '' || emf !== '' || du !== '' || au !== '' || raccourci !== '6m'}
            onReinitialiser={() => {
              setRecherche('');
              setParams(onglet === 'ensemble' ? {} : { onglet });
            }}
          >
            <div className="segments" role="group" aria-label="Période">
              {Object.entries(RACCOURCIS).map(([id, libelle]) => {
                const choisi = !du && !au && raccourci === id;
                return (
                  <button key={id} type="button" className={choisi ? 'actif' : ''} aria-pressed={choisi} onClick={() => regler({ du: '', au: '', periode: id === '6m' ? '' : id })}>
                    {libelle}
                  </button>
                );
              })}
            </div>
            <PeriodeFiltre du={du} au={au} max={jour} onDu={(v) => regler({ du: v })} onAu={(v) => regler({ au: v })} />
            {brut?.emfs && (
              <SelectFiltre
                libelle="EMF"
                tous="Tous les EMF"
                options={brut.emfs.map((e) => ({ valeur: e.code, libelle: e.sigle }))}
                valeur={emf}
                onChange={(v) => regler({ emf: v })}
              />
            )}
            <span className="doux">Période {jourPrecis}{periode.raccourcie && ' (12 mois au plus)'} · encours et alertes : toujours à ce jour</span>
          </BarreFiltres>
          {recherche.trim().length >= 2 && (
            <ResultatsRecherche
              q={recherche.trim()}
              jour={jour}
              emf={emf}
              roles={session?.roles ?? []}
              emfs={d.emfs ?? []}
              reclamations={d.reclamations ?? []}
              factures={factures ?? []}
            />
          )}
          <Onglets onglets={onglets} actif={onglet} onChange={(o) => regler({ onglet: o === 'ensemble' ? '' : o })} />

          {onglet === 'ensemble' && (
            <>
              <div className="grille-indicateurs">
                {estAdmin && (
                  <CarteIndicateur
                    titre="Encours clients"
                    icone="wallet"
                    valeur={lu(ind, (x) => formaterFcfa(x.encoursTotal))}
                    meta={`dû aux clients${emf ? '' : ', tous EMF'} (épargne, coffres, groupes)`}
                  />
                )}
                {estAdmin && (
                  <CarteIndicateur
                    titre={periode.datee ? 'Argent déposé' : `Argent déposé · ${mois}`}
                    icone="coins"
                    valeur={lu(ind, (x) => formaterFcfa(periode.datee ? x.parMois.reduce((n, m) => n + m.entrees, 0) : x.courant.entrees))}
                    meta={lu(ind, (x) => `mobile money et espèces · ${formaterFcfa(periode.datee ? x.parMois.reduce((n, m) => n + m.sorties, 0) : x.courant.sorties)} retirés`)}
                  />
                )}
                {d.clients && (
                  <CarteIndicateur
                    titre="Clients inscrits"
                    icone="users"
                    valeur={calc.clients.length.toLocaleString('fr-FR')}
                    meta={
                      <>
                        {periode.datee ? `+${calc.nouveaux} sur la période` : `+${calc.nouveaux30} en 30 jours`}
                        {ind && !periode.datee && (
                          <>
                            {` · ${ind.courant.clients_actifs.toLocaleString('fr-FR')} clients actifs ce mois`}
                            {ind.variationActifs !== null && (
                              <span className={ind.variationActifs < 0 ? 'texte-alerte' : ''}>
                                {' '}
                                ({ind.variationActifs > 0 ? '+' : ''}
                                  {ind.variationActifs} %)
                              </span>
                            )}
                          </>
                        )}
                      </>
                    }
                  />
                )}
                {estAdmin && (
                  <CarteIndicateur
                    titre="Revenus NTÊMO"
                    icone="trend"
                    valeur={lu(ind, (x) => formaterFcfa(x.revenusPeriode))}
                    meta={`revenus NTÊMO facturés HT sur ${periode.nbMois} mois`}
                  />
                )}
                {!estAdmin && d.clients && (
                  <CarteIndicateur titre="Identité vérifiée" icone="shield" valeur={`${part(calc.verifies, calc.clients.length) ?? '—'} %`} meta={`${calc.verifies} client(s) KYC ≥ 2`} />
                )}
                {!estAdmin && d.emfs && (
                  <CarteIndicateur
                    titre="EMF partenaires"
                    icone="building"
                    valeur={emfActifs}
                    meta={`actifs · ${d.emfs.filter((e) => e.statut === 'EN_ONBOARDING').length} en intégration`}
                  />
                )}
                {!estAdmin && calc.rec && (
                  <CarteIndicateur
                    titre="Réclamations < 48 h"
                    icone="clock"
                    valeur={calc.rec.tauxDansLeDelai === null ? '—' : `${calc.rec.tauxDansLeDelai} %`}
                    meta={
                      <>
                        {calc.rec.ouvertes} en cours
                        {calc.rec.enRetard > 0 && <span className="texte-alerte"> · {calc.rec.enRetard} en retard</span>}
                        {calc.rec.delaiMoyenMinutes !== null && ` · moy. ${formaterDuree(calc.rec.delaiMoyenMinutes)}`}
                      </>
                    }
                  />
                )}
                {!estAdmin && d.tontines && (
                  <CarteIndicateur
                    titre="Taux de défaut tontines"
                    icone="alert"
                    valeur={calc.tauxDefaut === null ? '—' : `${calc.tauxDefaut} %`}
                    meta={`${calc.tontinesActives.length} tontine(s) en cours`}
                  />
                )}
              </div>
          

              {alertes.length > 0 && (
                <section className="carte carte-alertes" aria-labelledby="titre-alertes">
                  <div className="entete-alertes">
                    <h2 id="titre-alertes">À surveiller aujourd’hui</h2>
                    {urgentes > 0 && <span className="pastille pastille-erreur">{compte(urgentes, 'urgente', 'urgentes')}</span>}
                    {alertes.length > urgentes && <span className="pastille pastille-avert">{alertes.length - urgentes} à suivre</span>}
                  </div>
                  <ul className="liste-alertes">
                    {(toutesAlertes ? alertes : alertes.slice(0, ALERTES_VISIBLES)).map((a) => (
                      <li key={a.titre}>
                        <LigneAlerte alerte={a} />
                      </li>
                    ))}
                  </ul>
                  {alertes.length > ALERTES_VISIBLES && (
                    <button type="button" className="btn btn-secondaire btn-alertes" aria-expanded={toutesAlertes} onClick={() => setToutesAlertes(!toutesAlertes)}>
                      {toutesAlertes ? 'Réduire' : `Voir les ${alertes.length} alertes`}
                    </button>
                  )}
                </section>
              )}
              {alertes.length === 0 && !enAttente && (
                <p className="alerte alerte-succes" role="status">
                  Rien à signaler aujourd’hui.
                </p>
              )}

              <ApercuStatistiques ind={estAdmin ? ind : undefined} argent={estAdmin} clients={d.clients} periode={periode} />
            </>
          )}

          {onglet === 'statistiques' && (
            <>
              {estAdmin && <StatistiquesArgent ind={ind} />}
              {(d.clients || estAdmin) && <StatistiquesClients clients={d.clients} periode={periode} ind={ind} total={!estAdmin} />}
              {(d.reclamations || estAdmin) && <StatistiquesReclamations reclamations={reclamationsPeriode} periode={periode} />}
            </>
          )}

          {onglet === 'partenaires' && (
            <>
          
              {d.emfs && (
                <Section titre="Par EMF partenaire" lien={estAdmin ? { vers: '/admin/emf', texte: 'Gérer les EMF' } : undefined}>
                  <div className="defilement-x">
                    <table className="tableau tableau-nu tableau-emf">
                      <thead>
                        <tr>
                          <th>EMF</th>
                          <th>Statut</th>
                          {ind && <th className="num">Encours clients</th>}
                          {ind && <th className="num">{periode.datee ? 'Déposé (période)' : `Déposé en ${mois}`}</th>}
                          {ind && <th className="num">Facturé ({periode.nbMois} mois)</th>}
                          {d.clients && <th className="num">Clients</th>}
                          {d.tontines && <th className="num">Tontines</th>}
                          {d.reclamations && <th className="num">Réclamations</th>}
                          {d.validations && <th className="num">Signatures</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {calc.parEmf.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="vide">
                              <EtatVide
                                icone="building"
                                titre="Aucun EMF partenaire enregistré pour le moment."
                                action={
                                  estAdmin && (
                                    <Link to="/admin/emf/nouveau" className="btn btn-secondaire">
                                      Enregistrer le premier EMF
                                    </Link>
                                  )
                                }
                              >
                                Ses clients, ses tontines et ses réclamations apparaîtront ici.
                              </EtatVide>
                            </td>
                          </tr>
                        ) : (
                          partenaires.map((l) => {
                            const f = ind?.parEmf.find((e) => e.emf_id === l.emf.code);
                            return (
                              <tr key={l.emf.code}>
                                <td>
                                  <div className="cellule-personne">
                                    <Avatar nom={l.emf.sigle} />
                                    <div className="nowrap">{estAdmin ? <Link to={`/admin/emf/${l.emf.code}`}>{l.emf.sigle}</Link> : <strong>{l.emf.sigle}</strong>}</div>
                                  </div>
                                </td>
                                <td>
                                  <span className={`pastille ${l.emf.statut === 'ACTIF' ? 'pastille-ok' : 'pastille-avert'}`}>{LIBELLES_STATUT_EMF[l.emf.statut]}</span>
                                </td>
                                {ind && (
                                  <td className="num nowrap">
                                    <strong>{formaterFcfa(f?.encours ?? 0)}</strong>
                                    <div className="doux">{f?.comptes_epargne ?? 0} compte(s) d’épargne</div>
                                  </td>
                                )}
                                {ind && <td className="num nowrap">{formaterFcfa((periode.datee ? f?.entrees_periode : f?.entrees_mois) ?? 0)}</td>}
                                {ind && <td className="num nowrap">{formaterFcfa(f?.revenus_periode ?? 0)}</td>}
                                {d.clients && (
                                  <td className="num nowrap">
                                    {l.clients}
                                    <div className="doux">
                                      {l.verifies} vérifié(s){f && ` · ${f.actifs_mois} actif(s)`}
                                    </div>
                                  </td>
                                )}
                                {d.tontines && <td className="num">{l.tontines}</td>}
                                {d.reclamations && <td className="num">{l.reclamations}</td>}
                                {d.validations && <td className="num">{l.validations}</td>}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  {calc.parEmf.length > 0 && (d.reclamations || d.validations) && (
                    <p className="doux">Tontines et réclamations en cours{d.validations ? ' ; signatures : validations en attente' : ''}.</p>
                  )}
                </Section>
              )}
          
              {(estAdmin || estCommercial) && <MeilleursAmbassadeurs jour={jour} />}
            </>
          )}

          {onglet === 'activite' && (
            <>
              {estAdmin && (
                <div className="grille-suivi">
                  <CarteModule
                    titre="Mobile money"
                    icone="activity"
                    valeur={lu(supervision, () => reussies.toLocaleString('fr-FR'))}
                    meta={lu(supervision, () => `opérations réussies sur 30 jours · ${tauxEchec} % d’échecs`)}
                    vers="/admin/operations"
                  />
                  <CarteModule
                    titre="Rapprochements"
                    icone="check"
                    valeur={lu(rapprochements, (x) => `${x.reduce((n, e) => n + e.clotures, 0)} / ${x.reduce((n, e) => n + e.jours_activite, 0)}`)}
                    meta="journées clôturées sur 30 jours"
                    vers="/admin/operations?onglet=rapprochements"
                  />
                  <CarteModule
                    titre="À encaisser"
                    icone="wallet"
                    valeur={lu(factures, () => formaterFcfa(aEncaisser))}
                    meta={lu(factures, () => `TTC · ${echues} facture(s) échue(s)`)}
                    vers="/admin/facturation?onglet=factures"
                  />
                  {calc.rec && (
                    <CarteModule
                      titre="Réclamations < 48 h"
                      icone="clock"
                      valeur={calc.rec.tauxDansLeDelai === null ? '—' : `${calc.rec.tauxDansLeDelai} %`}
                      meta={
                        <>
                          {calc.rec.ouvertes} en cours
                          {calc.rec.enRetard > 0 && <span className="texte-alerte"> · {calc.rec.enRetard} en retard</span>}
                          {calc.rec.delaiMoyenMinutes !== null && ` · moy. ${formaterDuree(calc.rec.delaiMoyenMinutes)}`}
                        </>
                      }
                      vers="/admin/reclamations"
                    />
                  )}
                  {d.clients && (
                    <CarteModule titre="Identité vérifiée" icone="shield" valeur={`${part(calc.verifies, calc.clients.length) ?? '—'} %`} meta={`${calc.verifies} client(s) KYC ≥ 2`} />
                  )}
                  {d.tontines && (
                    <CarteModule
                      titre="Taux de défaut tontines"
                      icone="refresh"
                      valeur={calc.tauxDefaut === null ? '—' : `${calc.tauxDefaut} %`}
                      meta={`${calc.tontinesActives.length} tontine(s) en cours`}
                    />
                  )}
                  <CarteModule
                    titre="Collectes"
                    icone="coins"
                    valeur={lu(collectes, (x) => x.filter((c) => c.statut === 'OUVERTE').length)}
                    meta={lu(collectes, (x) => `ouvertes, sur ${x.length} au total`)}
                  />
                </div>
              )}
              {estAdmin && <DernieresOperations jour={jour} noms={noms} emf={emf} du={periode.datee ? periode.du : null} au={periode.datee ? periode.au : null} />}
              {d.reclamations && <DernieresReclamations reclamations={reclamationsPeriode ?? []} />}
            </>
          )}
        </div>
      )}
    </section>
  );
}
