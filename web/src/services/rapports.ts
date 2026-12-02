import { collection, getDocs, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../firebase/config';
import { formaterDateHeure } from '../lib/format';
import { LIBELLES_STATUT_ALERTE, type AlerteLbc, type Declaration } from './conformite';
import type { Cellule } from './csv';
import { LIBELLES_REGLE } from './detectionLbc';
import { listerEmf } from './emf';
import { journalSurPeriode, LIBELLES_ACTIONS } from './journal';
import { LIBELLES_CANAL, LIBELLES_CATEGORIE, LIBELLES_STATUT, listerReclamations } from './reclamations';
import { DELAI_CIBLE_HEURES } from './reclamationsRegles';

/**
 * Rapports de l'auditeur [ADM-06, SFD-10] : chaque rapport produit un tableau (en-têtes + lignes)
 * sur une période [debut, fin[, prêt à être exporté en CSV. Les dates sont à l'heure de Brazzaville.
 */
export interface Rapport {
  entetes: string[];
  lignes: Cellule[][];
}

export type CodeRapport = 'journal' | 'alertes' | 'declarations' | 'reclamations';

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

const date = (t: Timestamp | null | undefined) => (t ? formaterDateHeure(t) : '');
const json = (v: unknown) => (v === undefined || v === null ? '' : JSON.stringify(v));

async function nomsEmf(): Promise<Record<string, string>> {
  const emfs = await listerEmf();
  return Object.fromEntries(emfs.map((e) => [e.code, e.sigle]));
}

async function surPeriode<T>(nom: string, debut: Date, fin: Date): Promise<T[]> {
  const q = query(
    collection(base(), nom),
    where('created_at', '>=', Timestamp.fromDate(debut)),
    where('created_at', '<', Timestamp.fromDate(fin)),
    orderBy('created_at', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T);
}

export async function produireRapport(code: CodeRapport, debut: Date, fin: Date): Promise<Rapport> {
  const emf = await nomsEmf();
  const nomEmf = (id: string | undefined) => (id ? (emf[id] ?? id) : 'NTÊMO');

  if (code === 'journal') {
    const entrees = await journalSurPeriode(debut, fin);
    return {
      entetes: ['Date', 'Action', 'Code action', 'Périmètre', 'Type d’acteur', 'Acteur (identifiant)', 'Objet', 'Identifiant de l’objet', 'Avant', 'Après', 'Référence'],
      lignes: entrees.map((e) => [
        date(e.horodatage),
        LIBELLES_ACTIONS[e.action] ?? e.action,
        e.action,
        nomEmf(e.emf_id),
        e.acteur_type,
        e.acteur_id,
        e.objet_type,
        e.objet_id,
        json(e.valeur_avant),
        json(e.valeur_apres),
        e.id,
      ]),
    };
  }

  if (code === 'alertes') {
    const alertes = await surPeriode<AlerteLbc>('alertes_lbc', debut, fin);
    return {
      entetes: ['Date', 'EMF', 'Règle', 'Gravité', 'Client', 'Montant total (FCFA)', 'Description', 'Statut', 'Analyste', 'Motif de classement', 'Clôturée le', 'Référence'],
      lignes: alertes.map((a) => [
        date(a.created_at),
        nomEmf(a.emf_id),
        LIBELLES_REGLE[a.regle]?.titre ?? a.regle,
        a.gravite === 'ELEVEE' ? 'Élevée' : 'Moyenne',
        a.client_nom,
        a.montant_total,
        a.description,
        LIBELLES_STATUT_ALERTE[a.statut] ?? a.statut,
        a.analyste_nom,
        a.motif_classement,
        date(a.cloturee_le),
        a.id,
      ]),
    };
  }

  if (code === 'declarations') {
    const declarations = await surPeriode<Declaration>('declarations_soupcon', debut, fin);
    return {
      entetes: ['Rédigée le', 'EMF', 'Client', 'Montant total (FCFA)', 'Rédigée par', 'Statut', 'Transmise le', 'Référence ANIF', 'Exposé des faits', 'Alerte d’origine'],
      lignes: declarations.map((d) => [
        date(d.created_at),
        nomEmf(d.emf_id),
        d.client_nom,
        d.montant_total,
        d.redigee_nom,
        d.statut === 'TRANSMISE' ? 'Transmise' : 'Rédigée, à transmettre',
        date(d.transmise_le),
        d.reference_anif,
        d.faits,
        d.alerte_id,
      ]),
    };
  }

  // Réclamations reçues sur la période, avec le délai de résolution (engagement : 48 h).
  const toutes = await listerReclamations();
  const recues = toutes
    .filter((r) => r.created_at && r.created_at.toDate() >= debut && r.created_at.toDate() < fin)
    .sort((a, b) => a.created_at!.toMillis() - b.created_at!.toMillis());
  return {
    entetes: ['Reçue le', 'EMF', 'Client', 'Canal', 'Catégorie', 'Objet', 'Statut', 'Escaladée à l’EMF le', 'Résolue le', 'Délai de résolution (h)', `Dans le délai de ${DELAI_CIBLE_HEURES} h`, 'Référence'],
    lignes: recues.map((r) => {
      const heures = r.resolue_le ? Math.round(((r.resolue_le.toMillis() - r.created_at!.toMillis()) / 3_600_000) * 10) / 10 : null;
      return [
        date(r.created_at),
        nomEmf(r.emf_id),
        r.client_nom,
        LIBELLES_CANAL[r.canal] ?? r.canal,
        LIBELLES_CATEGORIE[r.categorie] ?? r.categorie,
        r.objet,
        LIBELLES_STATUT[r.statut] ?? r.statut,
        date(r.escaladee_le),
        date(r.resolue_le),
        heures,
        heures === null ? '' : heures <= DELAI_CIBLE_HEURES ? 'Oui' : 'Non',
        r.id,
      ];
    }),
  };
}

/** Trace chaque export CSV dans le journal d'audit côté serveur (l'auditeur est en lecture seule dans Firestore). */
export async function journaliserExportRapport(rapport: CodeRapport, du: string, au: string, nbLignes: number): Promise<void> {
  if (!functions) return;
  await httpsCallable<{ rapport: CodeRapport; du: string; au: string; nbLignes: number }, { ok: true }>(
    functions,
    'auditJournaliserExport',
  )({ rapport, du, au, nbLignes });
}
