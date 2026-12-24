/**
 * Règles des tontines vues par le client [TON-01..09, RG-05, RG-06], sans Firebase ni base :
 * validation d'une création, code d'invitation, prochaine cotisation, et ce que le cycle doit faire
 * tout seul (couvrir un retard par la garantie, verser un tour complet, clôturer le cycle).
 */
import { createHash, randomInt } from 'node:crypto';
import { ErreurCoffre } from './coffreClient.ts';
import { garantiesARestituer, type EtatCycle, type Frequence, type MembreTontine, type ParametresTontine, type TypePaiement } from './moteurTontine.ts';

export const FREQUENCES: readonly Frequence[] = ['HEBDOMADAIRE', 'QUINZAINE', 'MENSUELLE'];
export const MEMBRES_MIN = 3;
export const MEMBRES_MAX = 20;
export const COTISATION_MIN = 500;
export const COTISATION_MAX = 1_000_000;
/** Taux de commission d'un tour si aucune règle n'est publiée [RG-05]. */
export const TAUX_COMMISSION_PAR_DEFAUT = 1;
/** Une cotisation peut être payée jusqu'à 7 jours avant la date de son tour. */
export const JOURS_AVANCE_COTISATION = 7;

/** Erreur de saisie : le message est fait pour le client. */
export class ErreurTontine extends ErreurCoffre {
  constructor(message: string) {
    super(message);
    this.name = 'ErreurTontine';
  }
}

export type StatutTontine = 'RECRUTEMENT' | 'EN_COURS' | 'TERMINEE' | 'ANNULEE';

export interface MembreDoc extends MembreTontine {
  telephone: string | null;
  /** Date d'acceptation du règlement de la tontine [TON-09]. */
  accepte_le: string;
  /** Date de l'exclusion confirmée par le créateur (statut EXCLU). */
  exclu_le?: string | null;
}

/** Membre déjà servi en retards répétés : il n'est pas exclu, son cas est transmis à l'EMF. */
export interface CasEmfDoc {
  uid: string;
  nom: string;
  incidents: number;
  le: string;
}

export interface DemandeDoc {
  uid: string;
  nom: string;
  telephone: string | null;
  accepte_le: string;
}

/** Document Firestore tontines/{id} (lu par le portail EMF, web/src/services/groupes.ts). */
export interface TontineDoc {
  emf_id: string;
  nom: string;
  description: string | null;
  createur_uid: string;
  createur_nom: string;
  montant_cotisation: number;
  frequence: Frequence;
  nb_membres: number;
  date_debut: string | null;
  mode_ordre: 'FIXE' | 'TIRAGE';
  graine_tirage: string | null;
  montant_garantie: number;
  taux_commission: number;
  penalite_retard: number;
  delai_grace_jours: number;
  nb_retards_avant_exclusion: number;
  code_invitation: string;
  reference_creation: string;
  statut: StatutTontine;
  membres: MembreDoc[];
  membres_uids: string[];
  demandes: DemandeDoc[];
  demandes_uids: string[];
  /** Invitations par numéro, en attente de réponse (absentes des tontines antérieures). */
  invitations?: InvitationDoc[];
  /** Numéros invités (E.164), pour retrouver ses invitations par une seule requête. */
  invitations_tel?: string[];
  /**
   * Membres qui ont activé le prélèvement automatique de leurs cotisations, avec leur code PIN
   * (décision du 24/12/2026) : leur épargne est débitée à la date du tour, sans autre geste.
   */
  prelevement_auto_uids?: string[];
  /** Exclusions écartées par le créateur : nombre d'incidents du membre au moment où il l'a gardé. */
  exclusions_ignorees?: Record<string, number>;
  /** Membres déjà servis signalés à l'EMF pour retards répétés. */
  cas_emf?: CasEmfDoc[];
}

/** Invitation d'une personne par son numéro [TON-03] : elle la voit dans l'application et y répond. */
export interface InvitationDoc {
  /** Numéro invité, au format E.164 (« +242061234567 »). */
  telephone: string;
  invite_le: string;
}

export interface NouvelleTontine {
  reference: string;
  nom: string;
  description: string | null;
  montant_cotisation: number;
  frequence: Frequence;
  nb_membres: number;
  mode_ordre: 'FIXE' | 'TIRAGE';
}

const REFERENCE = /^[A-Za-z0-9_-]{8,64}$/;

export function validerNouvelleTontine(d: Record<string, unknown>): NouvelleTontine {
  if (typeof d.reference !== 'string' || !REFERENCE.test(d.reference)) throw new ErreurTontine('Référence de la demande invalide.');
  const nom = typeof d.nom === 'string' ? d.nom.trim().replace(/\s+/g, ' ') : '';
  if (nom.length < 3 || nom.length > 60) throw new ErreurTontine('Le nom de la tontine compte de 3 à 60 caractères.');
  const description = typeof d.description === 'string' && d.description.trim() ? d.description.trim() : null;
  if (description && description.length > 200) throw new ErreurTontine('La description compte 200 caractères au plus.');
  const c = d.montant_cotisation;
  if (typeof c !== 'number' || !Number.isSafeInteger(c) || c < COTISATION_MIN || c > COTISATION_MAX) {
    throw new ErreurTontine(`La cotisation est un montant entier entre ${COTISATION_MIN} et ${COTISATION_MAX.toLocaleString('fr-FR')} FCFA.`);
  }
  if (!FREQUENCES.includes(d.frequence as Frequence)) throw new ErreurTontine('Fréquence inconnue.');
  const n = d.nb_membres;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < MEMBRES_MIN || n > MEMBRES_MAX) {
    throw new ErreurTontine(`Une tontine compte de ${MEMBRES_MIN} à ${MEMBRES_MAX} membres.`);
  }
  if (d.mode_ordre !== 'FIXE' && d.mode_ordre !== 'TIRAGE') throw new ErreurTontine('Ordre de passage inconnu.');
  return { reference: d.reference, nom, description, montant_cotisation: c, frequence: d.frequence as Frequence, nb_membres: n, mode_ordre: d.mode_ordre };
}

/** Identifiant de la tontine, tiré de son créateur et de la référence : un double appui ne crée rien de plus. */
export function idTontine(uid: string, reference: string): string {
  return `ton-${createHash('sha256').update(`${uid}|${reference}`).digest('hex').slice(0, 16)}`;
}

const ALPHABET_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Code d'invitation à partager [TON-03] : 8 caractères sans 0/O ni 1/I, faciles à dicter. */
export function nouveauCode(): string {
  return Array.from({ length: 8 }, () => ALPHABET_CODE[randomInt(ALPHABET_CODE.length)]).join('');
}
export function normaliserCode(v: unknown): string {
  const s = typeof v === 'string' ? v.toUpperCase().replace(/[\s-]/g, '') : '';
  if (!/^[A-Z2-9]{8}$/.test(s)) throw new ErreurTontine('Code d’invitation invalide : 8 lettres et chiffres.');
  return s;
}

/** Pénalité de retard en FCFA, d'après le pourcentage des règles de la plateforme. */
export function penaliteFcfa(cotisation: number, pct: number): number {
  return Math.round((cotisation * pct) / 100);
}

export interface RegleCommission {
  emf_id: string | null;
  type: string;
  taux: number;
  date_effet: string;
  date_fin: string | null;
  actif: boolean;
}

/**
 * Taux de commission (tour de tontine ou retrait de collecte) : la règle active de l'EMF, sinon la
 * règle générale, sinon 1 %.
 */
export function tauxCommission(
  regles: readonly RegleCommission[],
  emfId: string,
  aujourdhui: string,
  type: 'TOUR_TONTINE' | 'RETRAIT_COLLECTE' = 'TOUR_TONTINE',
): number {
  const actives = regles.filter(
    (r) => r.type === type && r.actif && r.date_effet <= aujourdhui && (r.date_fin === null || r.date_fin > aujourdhui),
  );
  const recente = (l: RegleCommission[]) => [...l].sort((a, b) => b.date_effet.localeCompare(a.date_effet))[0];
  return (recente(actives.filter((r) => r.emf_id === emfId)) ?? recente(actives.filter((r) => r.emf_id === null)))?.taux ?? TAUX_COMMISSION_PAR_DEFAUT;
}

export function parametresMoteur(t: TontineDoc): ParametresTontine {
  if (!t.date_debut) throw new ErreurTontine('La tontine n’a pas encore commencé.');
  return {
    montant_cotisation: t.montant_cotisation,
    frequence: t.frequence,
    date_debut: t.date_debut,
    montant_garantie: t.montant_garantie,
    taux_commission: t.taux_commission,
    penalite_retard: t.penalite_retard,
    delai_grace_jours: t.delai_grace_jours,
    membres: t.membres.map((m) => ({ uid: m.uid, nom: m.nom, rang: m.rang, statut: m.statut, exclu_au_tour: m.exclu_au_tour ?? null })),
  };
}

function ajouterJours(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface CotisationAPayer {
  tour: number;
  date: string;
  date_limite: string;
  statut: 'A_PAYER' | 'EN_RETARD' | 'A_VENIR';
  /** Payable maintenant (au plus 7 jours avant la date du tour). */
  payable: boolean;
}

/** Plus ancienne cotisation que le membre doit encore. null s'il est à jour pour tout le cycle. */
export function prochaineCotisation(etat: EtatCycle, uid: string, aujourdhui: string): CotisationAPayer | null {
  const c = etat.cotisations.find((x) => x.membre_uid === uid && (x.statut === 'A_PAYER' || x.statut === 'EN_RETARD' || x.statut === 'A_VENIR'));
  if (!c) return null;
  const date = etat.tours[c.tour - 1].date;
  return {
    tour: c.tour,
    date,
    date_limite: c.date_limite,
    statut: c.statut as CotisationAPayer['statut'],
    payable: date <= ajouterJours(aujourdhui, JOURS_AVANCE_COTISATION),
  };
}

export interface ActionTontine {
  type: TypePaiement;
  tour: number | null;
  membre_uid: string;
  montant: number;
  frais: number;
}

/**
 * Ce que le cycle doit faire tout seul, par ordre de priorité (une seule catégorie à la fois : il faut
 * recalculer l'état après chaque groupe d'actions) :
 * 1. un retard au-delà du délai de grâce est couvert par la garantie du membre, si elle suffit [TON-04] ;
 * 2. un tour complet dont la date est arrivée est versé au bénéficiaire, commission déduite [RG-05] ;
 *    les tours sont versés dans l'ordre ;
 * 3. cycle terminé : les pénalités dues sont retenues sur les garanties, le reste est restitué [RG-06].
 */
export function actionsAutomatiques(t: TontineDoc, etat: EtatCycle, aujourdhui: string): ActionTontine[] {
  const mobilisations: ActionTontine[] = [];
  const reste = new Map(etat.membres.map((m) => [m.membre.uid, m.garantie.solde]));
  for (const c of etat.cotisations) {
    if (c.statut !== 'EN_RETARD') continue;
    const solde = reste.get(c.membre_uid) ?? 0;
    if (solde < t.montant_cotisation) continue;
    reste.set(c.membre_uid, solde - t.montant_cotisation);
    mobilisations.push({ type: 'GARANTIE_MOBILISEE', tour: c.tour, membre_uid: c.membre_uid, montant: t.montant_cotisation, frais: 0 });
  }
  if (mobilisations.length) return mobilisations;

  const versements: ActionTontine[] = [];
  for (const tour of etat.tours) {
    if (tour.statut === 'VERSE') continue;
    if (tour.statut !== 'COMPLET' || tour.date > aujourdhui || !tour.beneficiaire_uid) break;
    versements.push({ type: 'VERSEMENT_TOUR', tour: tour.numero, membre_uid: tour.beneficiaire_uid, montant: tour.cagnotte, frais: tour.commission });
    break;
  }
  if (versements.length) return versements;

  if (!etat.termine) return [];
  const penalites: ActionTontine[] = etat.membres
    .map((m) => ({ uid: m.membre.uid, montant: Math.min(m.penalites_dues, m.garantie.solde) }))
    .filter((p) => p.montant > 0)
    .map((p) => ({ type: 'PENALITE', tour: null, membre_uid: p.uid, montant: p.montant, frais: 0 }));
  if (penalites.length) return penalites;
  return garantiesARestituer(etat).map((r) => ({ type: 'RESTITUTION_GARANTIE', tour: null, membre_uid: r.membre_uid, montant: r.montant, frais: 0 }));
}

/** Référence déterministe d'un mouvement automatique : il ne peut pas être fait deux fois. */
export function referenceAction(tontineId: string, a: ActionTontine): string {
  switch (a.type) {
    case 'GARANTIE_MOBILISEE':
      return `${tontineId}-mob-${a.tour}-${a.membre_uid}`;
    case 'VERSEMENT_TOUR':
      return `${tontineId}-tour-${a.tour}`;
    case 'PENALITE':
      return `${tontineId}-pen-${a.membre_uid}`;
    case 'RESTITUTION_GARANTIE':
      return `${tontineId}-fin-${a.membre_uid}`;
    default:
      throw new Error(`Action non automatique : ${a.type}`);
  }
}

// ---------------------------------------------------------------- Invitations par numéro [TON-03]

/** Invitations en attente au plus, par tontine : deux fois le nombre de places. */
export const invitationsMax = (t: Pick<TontineDoc, 'nb_membres'>) => 2 * t.nb_membres;

const e164Lisible = (e164: string) => {
  const m = /^\+242(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(e164);
  return m ? `+242 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164;
};

/**
 * Ajoute une invitation (le numéro est déjà validé, en E.164). Ne dit jamais si le numéro a un compte
 * NTÊMO : la même réponse vaut pour tous les numéros. Inviter deux fois le même numéro ne change rien.
 */
export function ajouterInvitation(t: TontineDoc, telephone: string, telephoneCreateur: string, jour: string): Pick<TontineDoc, 'invitations' | 'invitations_tel'> {
  if (t.statut !== 'RECRUTEMENT') throw new ErreurTontine('La tontine a déjà commencé : on ne peut plus inviter.');
  if (telephone === telephoneCreateur) throw new ErreurTontine('C’est votre propre numéro.');
  if (t.membres.some((m) => m.telephone === e164Lisible(telephone))) throw new ErreurTontine('Cette personne fait déjà partie de la tontine.');
  if (t.membres.length >= t.nb_membres) throw new ErreurTontine('La tontine est complète.');
  const invitations = t.invitations ?? [];
  if (invitations.some((i) => i.telephone === telephone)) return { invitations, invitations_tel: invitations.map((i) => i.telephone) };
  if (invitations.length >= invitationsMax(t)) {
    throw new ErreurTontine(`Déjà ${invitations.length} invitations en attente : attendez des réponses ou annulez-en.`);
  }
  const suite = [...invitations, { telephone, invite_le: jour }];
  return { invitations: suite, invitations_tel: suite.map((i) => i.telephone) };
}

/** Retire l'invitation d'un numéro (annulée par le créateur, ou refusée par la personne). */
export function retirerInvitation(t: TontineDoc, telephone: string): Pick<TontineDoc, 'invitations' | 'invitations_tel'> {
  const suite = (t.invitations ?? []).filter((i) => i.telephone !== telephone);
  return { invitations: suite, invitations_tel: suite.map((i) => i.telephone) };
}

/**
 * La personne invitée accepte : elle devient membre tout de suite (le créateur l'a choisie, pas
 * de seconde validation). Son invitation et une éventuelle demande par code sont retirées.
 */
export function accepterInvitation(
  t: TontineDoc,
  client: { uid: string; nom: string; telephone: string },
  jour: string,
): Pick<TontineDoc, 'membres' | 'membres_uids' | 'demandes' | 'demandes_uids' | 'invitations' | 'invitations_tel'> {
  if (!(t.invitations ?? []).some((i) => i.telephone === client.telephone)) throw new ErreurTontine('Cette invitation n’existe plus.');
  if (t.statut !== 'RECRUTEMENT') throw new ErreurTontine('Cette tontine a déjà commencé : l’invitation n’est plus valable.');
  if (t.membres_uids.includes(client.uid)) throw new ErreurTontine('Vous faites déjà partie de cette tontine.');
  if (t.membres.length >= t.nb_membres) throw new ErreurTontine('La tontine est complète.');
  const m: MembreDoc = { uid: client.uid, nom: client.nom, telephone: e164Lisible(client.telephone), rang: t.membres.length + 1, statut: 'ACTIF', accepte_le: jour };
  const demandes = t.demandes.filter((d) => d.uid !== client.uid);
  return {
    membres: [...t.membres, m],
    membres_uids: [...t.membres_uids, client.uid],
    demandes,
    demandes_uids: demandes.map((d) => d.uid),
    ...retirerInvitation(t, client.telephone),
  };
}


// ---------------------------------------------------------------- Retards répétés et exclusion
// Décision du 24/12/2026 : au N-ième incident (retard, même rattrapé, ou cotisation payée par la
// garantie), le créateur est prévenu et décide d'exclure le membre ou de le garder. Le membre exclu ne
// doit plus rien, son tour est retiré du cycle, ses cotisations déjà versées restent au groupe et sa
// garantie lui revient en fin de cycle, pénalités retenues. Un membre déjà servi n'est jamais exclu :
// son cas est transmis à l'EMF, qui peut agir (il a reçu la cagnotte et doit encore cotiser).

/** Membre déjà servi : il a reçu la cagnotte de son tour. */
export const dejaServi = (etat: EtatCycle, uid: string) => etat.tours.some((x) => x.beneficiaire_uid === uid && x.statut === 'VERSE');

export interface SignalementRetards {
  uid: string;
  nom: string;
  incidents: number;
  /** EXCLUSION : le créateur décide ; EMF : membre servi ou créateur, cas transmis à l'établissement. */
  suite: 'EXCLUSION' | 'EMF';
}

/**
 * Membres qui ont atteint le nombre de retards de la tontine et dont le cas n'est pas encore réglé :
 * pas déjà exclus, pas gardés par le créateur depuis leur dernier incident, pas déjà signalés à l'EMF.
 * Le créateur ne s'exclut pas lui-même : son cas va à l'EMF.
 */
export function signalementsRetards(t: TontineDoc, etat: EtatCycle): SignalementRetards[] {
  if (t.statut !== 'EN_COURS' || etat.termine || t.nb_retards_avant_exclusion < 1) return [];
  const signales = new Set((t.cas_emf ?? []).map((c) => c.uid));
  const r: SignalementRetards[] = [];
  for (const e of etat.membres) {
    const m = t.membres.find((x) => x.uid === e.membre.uid);
    if (!m || m.statut !== 'ACTIF' || e.incidents < t.nb_retards_avant_exclusion) continue;
    const emf = m.uid === t.createur_uid || dejaServi(etat, m.uid);
    if (emf ? signales.has(m.uid) : e.incidents <= (t.exclusions_ignorees?.[m.uid] ?? 0)) continue;
    r.push({ uid: m.uid, nom: m.nom, incidents: e.incidents, suite: emf ? 'EMF' : 'EXCLUSION' });
  }
  return r;
}

/** Membres à un incident du seuil : ils sont prévenus de ce qui les attend. */
export function avertissementsRetards(t: TontineDoc, etat: EtatCycle): { uid: string; incidents: number }[] {
  const seuil = t.nb_retards_avant_exclusion;
  if (t.statut !== 'EN_COURS' || seuil < 2) return [];
  return etat.membres
    .filter((e) => e.incidents === seuil - 1 && t.membres.find((m) => m.uid === e.membre.uid)?.statut === 'ACTIF' && !dejaServi(etat, e.membre.uid))
    .map((e) => ({ uid: e.membre.uid, incidents: e.incidents }));
}

/**
 * Exclusion confirmée par le créateur. Le membre ne doit plus rien à partir du tour en cours (le
 * premier pas encore versé) ; les tours déjà versés ne changent pas, car il n'a pas encore été servi.
 */
export function exclureMembre(t: TontineDoc, uid: string, etat: EtatCycle, jour: string): Pick<TontineDoc, 'membres' | 'prelevement_auto_uids'> {
  const m = t.membres.find((x) => x.uid === uid);
  if (!m || m.statut !== 'ACTIF') throw new ErreurTontine('Ce membre ne fait plus partie de la rotation.');
  if (uid === t.createur_uid) throw new ErreurTontine('Le créateur ne peut pas s’exclure lui-même.');
  if (!signalementsRetards(t, etat).some((s) => s.uid === uid && s.suite === 'EXCLUSION')) {
    throw new ErreurTontine(`On n’exclut qu’un membre pas encore servi, après ${t.nb_retards_avant_exclusion} retards.`);
  }
  if (etat.tour_courant === null) throw new ErreurTontine('Le cycle est terminé.');
  if (t.membres.filter((x) => x.statut === 'ACTIF').length <= 2) throw new ErreurTontine('Il faut au moins deux membres pour poursuivre la tontine : parlez-en à votre établissement.');
  return {
    membres: t.membres.map((x) => (x.uid === uid ? { ...x, statut: 'EXCLU' as const, exclu_au_tour: etat.tour_courant, exclu_le: jour } : x)),
    prelevement_auto_uids: (t.prelevement_auto_uids ?? []).filter((u) => u !== uid),
  };
}

/** Le créateur garde le membre : on ne le lui propose plus avant un nouvel incident. */
export function garderMembre(t: TontineDoc, uid: string, etat: EtatCycle): Pick<TontineDoc, 'exclusions_ignorees'> {
  const s = signalementsRetards(t, etat).find((x) => x.uid === uid && x.suite === 'EXCLUSION');
  if (!s) throw new ErreurTontine('Aucune exclusion n’est proposée pour ce membre.');
  return { exclusions_ignorees: { ...(t.exclusions_ignorees ?? {}), [uid]: s.incidents } };
}

// ---------------------------------------------------------------- Prélèvement automatique

/**
 * Cotisations à prélever aujourd'hui : membres qui ont activé le prélèvement, toujours dans la
 * rotation, dont la plus ancienne cotisation est due (date du tour arrivée, délai de grâce en cours).
 * En cas d'épargne insuffisante, le prélèvement est retenté chaque jour du délai de grâce ; ensuite la
 * garantie paie, comme pour tout membre.
 */
export function cotisationsAPrelever(t: TontineDoc, etat: EtatCycle, aujourdhui: string): { uid: string; cotisation: CotisationAPayer }[] {
  if (t.statut !== 'EN_COURS') return [];
  const r: { uid: string; cotisation: CotisationAPayer }[] = [];
  for (const uid of t.prelevement_auto_uids ?? []) {
    if (t.membres.find((m) => m.uid === uid)?.statut !== 'ACTIF') continue;
    const c = prochaineCotisation(etat, uid, aujourdhui);
    if (c?.statut === 'A_PAYER') r.push({ uid, cotisation: c });
  }
  return r;
}

/** Référence d'une cotisation : la même, qu'elle soit payée à la main ou prélevée (jamais deux fois). */
export const referenceCotisation = (tontineId: string, tour: number, uid: string) => `${tontineId}-cot-${tour}-${uid}`;
