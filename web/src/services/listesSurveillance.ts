import { collection, doc, getDocs, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ecrireAvecAudit } from './audit';
import type { EntreeListe, TypeListe } from './criblage';
import { identifiantEntree, type EntreeImportee } from './listesImport';

/**
 * Listes de sanctions et de personnes politiquement exposées [KYC-06], tenues par l'administration
 * NTÊMO. Le serveur compare chaque nuit les clients de chaque EMF à ces listes et crée des alertes
 * dans l'espace conformité de l'EMF. Rien ne se supprime : une entrée retirée est désactivée.
 */

export interface EntreeSurveillance extends EntreeListe {
  nationalite: string | null;
  fonction: string | null;
  source: string;
  reference: string | null;
  created_at: Timestamp | null;
}

export const LIBELLES_LISTE: Record<TypeListe, string> = { SANCTIONS: 'Sanctions', PPE: 'Personne politiquement exposée' };

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

export async function listerEntrees(): Promise<EntreeSurveillance[]> {
  const snap = await getDocs(collection(base(), 'listes_surveillance'));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<EntreeSurveillance, 'id'>), id: d.id })).sort((a, b) => a.nom_complet.localeCompare(b.nom_complet, 'fr'));
}

type Saisie = Omit<EntreeSurveillance, 'id' | 'created_at'>;

const donnees = (e: Saisie) => ({
  liste: e.liste,
  nom_complet: e.nom_complet.trim(),
  alias: e.alias.map((a) => a.trim()).filter((a) => a.length >= 2),
  date_naissance: e.date_naissance || null,
  nationalite: e.nationalite?.trim() || null,
  fonction: e.fonction?.trim() || null,
  source: e.source.trim(),
  reference: e.reference?.trim() || null,
  actif: e.actif,
});

/** Ajoute ou modifie une entrée (identifiant stable : nom, liste et date de naissance). */
export async function enregistrerEntree(e: Saisie, avant: EntreeSurveillance | null): Promise<string> {
  const id = avant?.id ?? identifiantEntree(e.liste, e.nom_complet, e.date_naissance || null);
  const d = donnees(e);
  await ecrireAvecAudit({
    action: avant ? 'LISTE_ENTREE_MODIFIEE' : 'LISTE_ENTREE_AJOUTEE',
    objetType: 'LISTE_SURVEILLANCE',
    objetId: id,
    avant: avant ? { ...avant, created_at: undefined } : undefined,
    apres: d,
    ecritures: [{ ref: doc(base(), 'listes_surveillance', id), donnees: { ...d, created_at: avant?.created_at ?? serverTimestamp() } }],
  });
  return id;
}

/**
 * Importe des entrées lues dans un CSV : chacune est créée ou mise à jour (et réactivée), avec son
 * entrée de journal. Par lots de 200, sous la limite de 500 écritures d'un lot Firestore.
 */
export async function importerEntrees(entrees: readonly EntreeImportee[], existantes: readonly EntreeSurveillance[], progression?: (fait: number) => void) {
  const parId = new Map(existantes.map((e) => [e.id, e]));
  let fait = 0;
  for (let i = 0; i < entrees.length; i += 200) {
    // ecrireAvecAudit écrit un document et son journal : un appel par entrée, regroupés par lot de promesses.
    await Promise.all(
      entrees.slice(i, i + 200).map((e) => {
        const avant = parId.get(e.id);
        const d = donnees({ ...e, actif: true });
        return ecrireAvecAudit({
          action: 'LISTE_ENTREE_IMPORTEE',
          objetType: 'LISTE_SURVEILLANCE',
          objetId: e.id,
          avant: avant ? { ...avant, created_at: undefined } : undefined,
          apres: d,
          ecritures: [{ ref: doc(base(), 'listes_surveillance', e.id), donnees: { ...d, created_at: avant?.created_at ?? serverTimestamp() } }],
        });
      }),
    );
    fait = Math.min(entrees.length, i + 200);
    progression?.(fait);
  }
  return fait;
}
