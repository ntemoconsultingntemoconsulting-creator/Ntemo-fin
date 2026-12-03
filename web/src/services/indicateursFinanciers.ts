/**
 * Mise en forme des indicateurs financiers du tableau de bord NTÊMO.
 * Sans dépendance (pas de Firebase) : testé seul dans indicateursFinanciers.test.ts.
 */

export interface LigneMoisEmf {
  mois: string;
  emf_id: string;
  operations: number;
  entrees: number;
  sorties: number;
  cotisations: number;
  frais: number;
  clients_actifs: number;
  revenus_ht: number;
}

export interface DonneesIndicateurs {
  mois: string[];
  parMoisEmf: LigneMoisEmf[];
  actifsParMois: { mois: string; clients_actifs: number }[];
  encours: { emf_id: string; encours: number; comptes_epargne: number }[];
}

export interface TotalMois {
  mois: string;
  clients_actifs: number;
  entrees: number;
  sorties: number;
  cotisations: number;
  frais: number;
  revenus_ht: number;
  operations: number;
}

export interface LigneEmf {
  emf_id: string;
  encours: number;
  comptes_epargne: number;
  actifs_mois: number;
  entrees_mois: number;
  entrees_periode: number;
  revenus_periode: number;
}

export interface SyntheseFinanciere {
  parMois: TotalMois[];
  courant: TotalMois;
  precedent: TotalMois | null;
  /** Variation en % des clients actifs par rapport au mois précédent (null si pas de base). */
  variationActifs: number | null;
  encoursTotal: number;
  revenusPeriode: number;
  /** Part des clients ayant un compte d'épargne qui ont été actifs ce mois-ci. */
  tauxActivite: number | null;
  parEmf: LigneEmf[];
}

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** « 2026-11 » → « nov. 2026 » ; court : « nov. ». */
export function libelleMois(mois: string, court = false): string {
  const nom = MOIS[Number(mois.slice(5, 7)) - 1] ?? mois;
  return court ? nom : `${nom} ${mois.slice(0, 4)}`;
}

/** « 2026-12-02 » → « 2026-12 ». */
export const moisDe = (jour: string) => jour.slice(0, 7);

export function synthetiser(d: DonneesIndicateurs): SyntheseFinanciere {
  const vide = (mois: string): TotalMois => ({ mois, clients_actifs: 0, entrees: 0, sorties: 0, cotisations: 0, frais: 0, revenus_ht: 0, operations: 0 });
  const parMois = d.mois.map((m) => {
    const t = vide(m);
    for (const l of d.parMoisEmf.filter((x) => x.mois === m)) {
      t.entrees += l.entrees;
      t.sorties += l.sorties;
      t.cotisations += l.cotisations;
      t.frais += l.frais;
      t.revenus_ht += l.revenus_ht;
      t.operations += l.operations;
    }
    // Les actifs tous EMF sont comptés par le serveur (un client n'est compté qu'une fois).
    t.clients_actifs = d.actifsParMois.find((a) => a.mois === m)?.clients_actifs ?? 0;
    return t;
  });
  const courant = parMois.at(-1) ?? vide('');
  const precedent = parMois.length > 1 ? parMois[parMois.length - 2] : null;
  const variationActifs =
    precedent && precedent.clients_actifs > 0 ? Math.round(((courant.clients_actifs - precedent.clients_actifs) / precedent.clients_actifs) * 100) : null;
  const comptes = d.encours.reduce((s, e) => s + e.comptes_epargne, 0);

  const emfs = [...new Set([...d.encours.map((e) => e.emf_id), ...d.parMoisEmf.map((l) => l.emf_id)])];
  const parEmf = emfs
    .map((emf_id) => {
      const e = d.encours.find((x) => x.emf_id === emf_id);
      const ce = d.parMoisEmf.find((l) => l.emf_id === emf_id && l.mois === courant.mois);
      return {
        emf_id,
        encours: e?.encours ?? 0,
        comptes_epargne: e?.comptes_epargne ?? 0,
        actifs_mois: ce?.clients_actifs ?? 0,
        entrees_mois: ce?.entrees ?? 0,
        entrees_periode: d.parMoisEmf.filter((l) => l.emf_id === emf_id).reduce((s, l) => s + l.entrees, 0),
        revenus_periode: d.parMoisEmf.filter((l) => l.emf_id === emf_id).reduce((s, l) => s + l.revenus_ht, 0),
      };
    })
    .sort((a, b) => b.encours - a.encours || a.emf_id.localeCompare(b.emf_id));

  return {
    parMois,
    courant,
    precedent,
    variationActifs,
    encoursTotal: d.encours.reduce((s, e) => s + e.encours, 0),
    revenusPeriode: parMois.reduce((s, m) => s + m.revenus_ht, 0),
    tauxActivite: comptes > 0 ? Math.round((courant.clients_actifs / comptes) * 100) : null,
    parEmf,
  };
}
