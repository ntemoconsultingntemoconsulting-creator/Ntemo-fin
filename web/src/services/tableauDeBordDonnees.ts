import { collection, getDocs, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import { listerEmf, type Emf } from './emf';
import { listerFactures, listerReleves } from './facturation';
import { paiementsTontine, type Collecte, type Tontine } from './groupes';
import { moisDe, synthetiser } from './indicateursFinanciers';
import { listerEntrees } from './listesSurveillance';
import { etatCycle, type EtatCycle } from './moteurTontine';
import { listerPlateforme } from './plateforme';
import { listerReclamations, type Reclamation } from './reclamations';
import { lireIndicateurs, lireSupervision, lireSyntheseRapprochements } from './registre';
import { decalerJour, type Periode } from './tableauDeBord';
import { listerExecutions, type ExecutionTache } from './taches';
import type { StatutValidation } from './validationsRegles';

/**
 * Données du tableau de bord NTÊMO. Chaque source est chargée séparément : une personne ne voit
 * que ce que son rôle permet de lire (un commercial ne lit pas les réclamations, par exemple).
 * Une source refusée vaut null, et la section correspondante n'est pas affichée.
 */

export interface ClientResume {
  emf_id: string;
  niveau_kyc: number;
  statut: string;
  inscrit_le: string | null;
}

export interface DonneesTableau {
  clients: ClientResume[] | null;
  emfs: Emf[] | null;
  reclamations: Reclamation[] | null;
  tontines: { tontine: Tontine; etat: EtatCycle | null }[] | null;
  validations: { emf_id: string; statut: StatutValidation; expire_le: Date }[] | null;
  executions: ExecutionTache[] | null;
}

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

const valeur = <T,>(r: PromiseSettledResult<T>): T | null => (r.status === 'fulfilled' ? r.value : null);

export async function chargerTableau(aujourdhui: string): Promise<DonneesTableau> {
  const [clients, emfs, reclamations, tontines, validations, executions] = await Promise.allSettled([
    getDocs(collection(base(), 'utilisateurs')).then((s) =>
      s.docs.map((d) => {
        const x = d.data();
        const cree = x.created_at as Timestamp | undefined;
        return { emf_id: x.emf_id, niveau_kyc: x.niveau_kyc ?? 0, statut: x.statut, inscrit_le: cree ? cree.toDate().toISOString().slice(0, 10) : null };
      }),
    ),
    listerEmf(),
    listerReclamations(),
    getDocs(collection(base(), 'tontines')).then((s) =>
      Promise.all(
        s.docs.map(async (d) => {
          const tontine = { ...(d.data() as Omit<Tontine, 'id'>), id: d.id };
          return { tontine, etat: tontine.date_debut ? etatCycle({ ...tontine, date_debut: tontine.date_debut }, await paiementsTontine(d.id), aujourdhui) : null };
        }),
      ),
    ),
    getDocs(collection(base(), 'validations')).then((s) =>
      s.docs.map((d) => {
        const x = d.data();
        return { emf_id: x.emf_id, statut: x.statut, expire_le: (x.expire_le as Timestamp).toDate() };
      }),
    ),
    listerExecutions(),
  ]);
  return {
    clients: valeur(clients),
    emfs: valeur(emfs),
    reclamations: valeur(reclamations),
    tontines: valeur(tontines),
    validations: valeur(validations),
    executions: valeur(executions),
  };
}

/** Sources réservées aux administrateurs, chargées séparément par le tableau de bord. */
export const SOURCES_ADMIN = {
  indicateurs: (emf: string | null, p: Periode) =>
    lireIndicateurs(moisDe(p.au), emf, p.nbMois, p.datee ? p.du : null, p.datee ? p.au : null).then(synthetiser),
  supervision: (jour: string, emf: string | null) => lireSupervision(decalerJour(jour, -29), jour, emf),
  factures: () => listerFactures(),
  releves: () => listerReleves(),
  rapprochements: (jour: string) => lireSyntheseRapprochements(decalerJour(jour, -29), jour),
  collectes: async () => (await getDocs(collection(base(), 'collectes'))).docs.map((d) => d.data() as Collecte),
  contenus: async () => {
    const [offres, documents, faq, annonces] = await Promise.all([
      listerPlateforme('offres'),
      listerPlateforme('documents_legaux'),
      listerPlateforme('faq'),
      listerPlateforme('annonces'),
    ]);
    return { offres, documents, faq: faq.length, annonces: annonces.length };
  },
  listes: () => listerEntrees(),
};
