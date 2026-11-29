/**
 * Statistiques de parrainage [KYC-09, ADM-05]. Sans dépendance : testé dans parrainage.test.ts.
 * Un client parrainé « compte » pour la prime quand son identité est vérifiée (KYC niveau 2 ou plus) :
 * c'est le seul inscrit utile à l'EMF, et cela évite de payer des inscriptions fictives.
 */

export interface ClientParraine {
  code_parrainage: string | null;
  niveau_kyc: number;
  statut: string;
  /** AAAA-MM-JJ de l'inscription. */
  inscrit_le: string | null;
}

export interface StatsAmbassadeur {
  inscrits: number;
  verifies: number;
  actifs: number;
  /** Part des inscrits dont l'identité est vérifiée, en %. null si aucun inscrit. */
  taux_verification: number | null;
  prime_due: number;
  inscrits_30_jours: number;
}

export function statistiques(code: string, primeParClient: number, clients: readonly ClientParraine[], aujourdhui: string): StatsAmbassadeur {
  const siens = clients.filter((c) => c.code_parrainage === code);
  const verifies = siens.filter((c) => c.niveau_kyc >= 2).length;
  const limite = new Date(`${aujourdhui}T00:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() - 30);
  const depuis = limite.toISOString().slice(0, 10);
  return {
    inscrits: siens.length,
    verifies,
    actifs: siens.filter((c) => c.statut === 'ACTIF').length,
    taux_verification: siens.length ? Math.round((verifies / siens.length) * 100) : null,
    prime_due: verifies * primeParClient,
    inscrits_30_jours: siens.filter((c) => c.inscrit_le !== null && c.inscrit_le >= depuis).length,
  };
}

/** Clients inscrits sans code de parrainage (venus d'eux-mêmes). */
export function inscritsSansParrain(clients: readonly ClientParraine[]): number {
  return clients.filter((c) => !c.code_parrainage).length;
}

/** Code proposé : 4 premières lettres du prénom (sans accent) + 2 chiffres, unique parmi les existants. */
export function proposerCode(prenoms: string, existants: readonly string[]): string {
  const racine = (prenoms.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '') + 'AMBA').slice(0, 4);
  const pris = new Set(existants);
  for (let n = 10; n < 100; n++) if (!pris.has(`${racine}${n}`)) return `${racine}${n}`;
  for (let n = 100; ; n++) if (!pris.has(`${racine}${n}`)) return `${racine}${n}`;
}
