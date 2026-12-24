/**
 * Moteur des tontines [TON-01..10, RG-05, RG-06] : calendrier, ordre de passage, état des
 * cotisations, tours, garanties, risques et fiabilité. Fonctions pures, sans dépendance :
 * testé dans moteurTontine.test.ts. Le même moteur servira côté serveur pour les vraies opérations.
 *
 * Convention : à chaque tour, TOUS les membres cotisent (y compris le bénéficiaire) ;
 * la cagnotte vaut donc cotisation × nombre de membres, moins la commission.
 */

export type Frequence = 'HEBDOMADAIRE' | 'QUINZAINE' | 'MENSUELLE';

export interface MembreTontine {
  uid: string;
  nom: string;
  rang: number;
  statut: 'ACTIF' | 'EXCLU' | 'SORTI';
  /**
   * Exclusion après trop de retards (décision du 24/12/2026) : à partir de ce tour, le membre ne doit
   * plus rien et son propre tour est retiré du cycle. Seul un membre pas encore servi est exclu.
   */
  exclu_au_tour?: number | null;
}

export interface ParametresTontine {
  montant_cotisation: number;
  frequence: Frequence;
  date_debut: string;
  montant_garantie: number;
  taux_commission: number;
  penalite_retard: number;
  delai_grace_jours: number;
  membres: MembreTontine[];
}

export type TypePaiement = 'COTISATION' | 'GARANTIE_DEPOT' | 'GARANTIE_MOBILISEE' | 'PENALITE' | 'VERSEMENT_TOUR' | 'RESTITUTION_GARANTIE';

export interface Paiement {
  type: TypePaiement;
  tour: number | null;
  membre_uid: string;
  montant: number;
  /** AAAA-MM-JJ */
  date: string;
}

// ---------------------------------------------------------------- Dates

function ajouterJours(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Même jour du mois suivant, ramené au dernier jour si le mois est plus court (31 janv. → 28/29 févr.). */
function ajouterMois(jour: string, n: number): string {
  const [a, m, j] = jour.split('-').map(Number);
  const cible = new Date(Date.UTC(a, m - 1 + n, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(j, dernier));
  return cible.toISOString().slice(0, 10);
}

/** Date de chaque tour : le tour 1 a lieu à la date de début. */
export function calendrier(dateDebut: string, frequence: Frequence, nbTours: number): string[] {
  return Array.from({ length: nbTours }, (_, i) =>
    frequence === 'MENSUELLE' ? ajouterMois(dateDebut, i) : ajouterJours(dateDebut, i * (frequence === 'HEBDOMADAIRE' ? 7 : 14)),
  );
}

// ---------------------------------------------------------------- Tirage au sort vérifiable

/** Empreinte FNV-1a 32 bits d'un texte. */
function empreinte(texte: string): number {
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(texte)) {
    h ^= c;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function generateur(graine: number) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Ordre de passage tiré au sort [TON-02]. Déterministe : la même graine et les mêmes membres donnent
 * toujours le même ordre. La graine est publiée aux membres, qui peuvent refaire le tirage.
 * Les membres sont d'abord triés par identifiant, pour que l'ordre d'arrivée n'influence pas le tirage.
 */
export function tirageAuSort(uids: readonly string[], graine: string): string[] {
  const liste = [...uids].sort();
  const aleatoire = generateur(empreinte(`${graine}|${liste.join(',')}`));
  for (let i = liste.length - 1; i > 0; i--) {
    const j = Math.floor(aleatoire() * (i + 1));
    [liste[i], liste[j]] = [liste[j], liste[i]];
  }
  return liste;
}

// ---------------------------------------------------------------- État du cycle

export type StatutCotisation = 'PAYEE' | 'PAYEE_EN_RETARD' | 'COUVERTE_GARANTIE' | 'A_PAYER' | 'EN_RETARD' | 'A_VENIR' | 'NON_DUE';

export interface EtatCotisation {
  tour: number;
  membre_uid: string;
  statut: StatutCotisation;
  date_limite: string;
  paye_le: string | null;
}

export type StatutTour = 'A_VENIR' | 'EN_COLLECTE' | 'EN_DEFAUT' | 'COMPLET' | 'VERSE';

export interface EtatTour {
  numero: number;
  date: string;
  beneficiaire_uid: string | null;
  cagnotte: number;
  collecte: number;
  commission: number;
  net: number;
  statut: StatutTour;
  verse_le: string | null;
}

export interface EtatGarantie {
  membre_uid: string;
  deposee: number;
  mobilisee: number;
  restituee: number;
  /** Ce qui reste bloqué : déposé, moins mobilisé, restitué et retenu en pénalités. */
  solde: number;
}

export interface EtatMembre {
  membre: MembreTontine;
  a_recu_son_tour: boolean;
  retards: number;
  /** Retards de tout le cycle : payés en retard, couverts par la garantie ou encore dus. */
  incidents: number;
  /** Membre déjà servi qui ne paie plus : la perte retombe sur le groupe (risque n° 1 de la présentation). */
  risque_eleve: boolean;
  /** Part des cotisations échues payées à temps, en %. null si aucune échéance passée. */
  fiabilite: number | null;
  penalites_dues: number;
  garantie: EtatGarantie;
}

export interface EtatCycle {
  tours: EtatTour[];
  cotisations: EtatCotisation[];
  membres: EtatMembre[];
  /** Tour en cours : le premier qui n'est pas encore versé. null si le cycle est terminé. */
  tour_courant: number | null;
  termine: boolean;
  /** Part des cotisations échues non payées à temps (indicateur « taux de défaut », § 1.3). */
  taux_defaut: number | null;
}

const cle = (tour: number, uid: string) => `${tour}|${uid}`;

/** Commission d'un tour (RG-05), arrondie au franc. */
export function commissionTour(cagnotte: number, tauxPct: number): number {
  return Math.round((cagnotte * tauxPct) / 100);
}

export function etatCycle(t: ParametresTontine, paiements: readonly Paiement[], aujourdhui: string): EtatCycle {
  const membres = [...t.membres].sort((a, b) => a.rang - b.rang);
  // Ordre de passage : les membres qui restent. Un exclu n'avait pas encore été servi : retirer son
  // tour ne change ni les tours déjà versés ni leur bénéficiaire.
  const rotation = membres.filter((m) => m.statut !== 'EXCLU');
  const nbTours = rotation.length;
  const dates = calendrier(t.date_debut, t.frequence, nbTours);

  const cotisationsPayees = new Map<string, Paiement>();
  const couvertes = new Map<string, Paiement>();
  const versements = new Map<number, Paiement>();
  for (const p of paiements) {
    if (p.tour === null) continue;
    if (p.type === 'COTISATION') cotisationsPayees.set(cle(p.tour, p.membre_uid), p);
    if (p.type === 'GARANTIE_MOBILISEE') couvertes.set(cle(p.tour, p.membre_uid), p);
    if (p.type === 'VERSEMENT_TOUR') versements.set(p.tour, p);
  }

  const cotisations: EtatCotisation[] = [];
  const tours: EtatTour[] = [];
  for (let i = 0; i < nbTours; i++) {
    const numero = i + 1;
    const date = dates[i];
    const limiteGrace = ajouterJours(date, t.delai_grace_jours);
    let collecte = 0;
    let enRetard = false;
    let tousPayes = true;
    let dues = 0;
    for (const m of membres) {
      const payee = cotisationsPayees.get(cle(numero, m.uid));
      const couverte = couvertes.get(cle(numero, m.uid));
      let statut: StatutCotisation;
      // Un membre exclu ne doit plus rien à partir du tour de son exclusion ; un membre sorti, plus
      // rien après son départ.
      const exclu = m.statut === 'EXCLU' && typeof m.exclu_au_tour === 'number' ? numero >= m.exclu_au_tour : m.statut !== 'ACTIF' && date > aujourdhui;
      if (exclu && !payee && !couverte) statut = 'NON_DUE';
      else if (payee) statut = payee.date > limiteGrace ? 'PAYEE_EN_RETARD' : 'PAYEE';
      else if (couverte) statut = 'COUVERTE_GARANTIE';
      else if (date > aujourdhui) statut = 'A_VENIR';
      else if (aujourdhui <= limiteGrace) statut = 'A_PAYER';
      else statut = 'EN_RETARD';
      if (payee || couverte) collecte += t.montant_cotisation;
      if (statut === 'EN_RETARD') enRetard = true;
      if (!(payee || couverte || statut === 'NON_DUE')) tousPayes = false;
      if (statut !== 'NON_DUE') dues++;
      cotisations.push({ tour: numero, membre_uid: m.uid, statut, date_limite: limiteGrace, paye_le: payee?.date ?? couverte?.date ?? null });
    }
    // La cagnotte réunit les cotisations dues à ce tour : après une exclusion, une de moins.
    const cagnotte = t.montant_cotisation * dues;
    const commission = commissionTour(cagnotte, t.taux_commission);
    const versement = versements.get(numero);
    const statut: StatutTour = versement
      ? 'VERSE'
      : tousPayes
        ? 'COMPLET'
        : enRetard
          ? 'EN_DEFAUT'
          : date <= aujourdhui || collecte > 0
            ? 'EN_COLLECTE'
            : 'A_VENIR';
    tours.push({
      numero,
      date,
      beneficiaire_uid: rotation[i]?.uid ?? null,
      cagnotte,
      collecte,
      commission,
      net: cagnotte - commission,
      statut,
      verse_le: versement?.date ?? null,
    });
  }

  const etatsMembres: EtatMembre[] = membres.map((m) => {
    const siennes = cotisations.filter((c) => c.membre_uid === m.uid);
    const echues = siennes.filter((c) => c.statut !== 'A_VENIR' && c.statut !== 'NON_DUE' && c.statut !== 'A_PAYER');
    const aTemps = echues.filter((c) => c.statut === 'PAYEE').length;
    const retards = siennes.filter((c) => c.statut === 'EN_RETARD').length;
    // Tout retard compte pour l'exclusion : payé en retard, couvert par la garantie ou encore dû.
    const incidents = siennes.filter((c) => c.statut === 'EN_RETARD' || c.statut === 'PAYEE_EN_RETARD' || c.statut === 'COUVERTE_GARANTIE').length;
    const recu = tours.some((tr) => tr.beneficiaire_uid === m.uid && tr.statut === 'VERSE');
    const somme = (type: TypePaiement) => paiements.filter((p) => p.membre_uid === m.uid && p.type === type).reduce((s, p) => s + p.montant, 0);
    const deposee = somme('GARANTIE_DEPOT');
    const mobilisee = somme('GARANTIE_MOBILISEE');
    const restituee = somme('RESTITUTION_GARANTIE');
    const penalitesPayees = somme('PENALITE');
    const penalitesDues = Math.max(0, (retards + siennes.filter((c) => c.statut === 'PAYEE_EN_RETARD' || c.statut === 'COUVERTE_GARANTIE').length) * t.penalite_retard - penalitesPayees);
    return {
      membre: m,
      a_recu_son_tour: recu,
      retards,
      incidents,
      risque_eleve: recu && retards > 0,
      fiabilite: echues.length ? Math.round((aTemps / echues.length) * 100) : null,
      penalites_dues: penalitesDues,
      // Les pénalités sont retenues sur la garantie (décision du 09/12/2026) : elles en diminuent le solde.
      garantie: { membre_uid: m.uid, deposee, mobilisee, restituee, solde: deposee - mobilisee - restituee - penalitesPayees },
    };
  });

  const echues = cotisations.filter((c) => c.statut !== 'A_VENIR' && c.statut !== 'NON_DUE' && c.statut !== 'A_PAYER');
  const defauts = echues.filter((c) => c.statut !== 'PAYEE').length;
  const premierNonVerse = tours.find((tr) => tr.statut !== 'VERSE');
  return {
    tours,
    cotisations,
    membres: etatsMembres,
    tour_courant: premierNonVerse?.numero ?? null,
    termine: !premierNonVerse,
    taux_defaut: echues.length ? Math.round((defauts / echues.length) * 100) : null,
  };
}

/**
 * Restitution des garanties en fin de cycle [TON-04, RG-06] : ce qui n'a pas servi à couvrir des
 * retards est rendu ; les pénalités dues sont retenues. Avant la fin du cycle, rien n'est restituable.
 */
export function garantiesARestituer(etat: EtatCycle): { membre_uid: string; montant: number }[] {
  if (!etat.termine) return [];
  return etat.membres
    .map((m) => ({ membre_uid: m.membre.uid, montant: Math.max(0, m.garantie.solde - m.penalites_dues) }))
    .filter((r) => r.montant > 0);
}

// ---------------------------------------------------------------- Collectes

export interface EtatCollecte {
  total_contributions: number;
  total_retraits: number;
  total_commissions: number;
  solde: number;
  progression: number | null;
  nb_contributeurs: number;
}

/** Collecte [COT-01..05] : la commission est prélevée sur chaque retrait (RG-05). */
export function etatCollecte(
  objectif: number | null,
  contributions: readonly { montant: number; contributeur: string }[],
  retraitsExecutes: readonly { montant: number; commission: number }[],
): EtatCollecte {
  const totalC = contributions.reduce((s, c) => s + c.montant, 0);
  const totalR = retraitsExecutes.reduce((s, r) => s + r.montant, 0);
  const totalCom = retraitsExecutes.reduce((s, r) => s + r.commission, 0);
  return {
    total_contributions: totalC,
    total_retraits: totalR,
    total_commissions: totalCom,
    solde: totalC - totalR - totalCom,
    progression: objectif ? Math.min(100, Math.round((totalC / objectif) * 100)) : null,
    nb_contributeurs: new Set(contributions.map((c) => c.contributeur)).size,
  };
}
