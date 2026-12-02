/**
 * Détection des opérations inhabituelles (lutte contre le blanchiment) [EMF-05, SFD-08].
 * Fonctions pures, testées dans detectionLbc.test.ts. Le serveur les exécutera sur les opérations
 * du registre financier ; les alertes produites sont examinées par le responsable conformité de l'EMF,
 * qui seul décide de classer ou de déclarer. La détection aide, elle ne juge pas.
 */

export type TypeOperation = 'DEPOT' | 'RETRAIT' | 'TRANSFERT_ENTRANT' | 'TRANSFERT_SORTANT';

export interface OperationSurveillee {
  id: string;
  client_uid: string;
  /** ISO 8601 (date et heure). */
  date: string;
  type: TypeOperation;
  montant: number;
  /** Numéro mobile money ou compte de la contrepartie (source d'un dépôt, destination d'un retrait). */
  contrepartie: string | null;
}

export type CodeRegle = 'MONTANT_ELEVE' | 'FRACTIONNEMENT' | 'FREQUENCE_ANORMALE' | 'ALLER_RETOUR' | 'TIERS_MULTIPLES' | 'VOLUME_INHABITUEL';

export interface ParametresLbc {
  MONTANT_ELEVE: { actif: boolean; seuil: number };
  FRACTIONNEMENT: { actif: boolean; seuil_declaration: number; part_min: number; fenetre_heures: number; nb_min: number };
  FREQUENCE_ANORMALE: { actif: boolean; nb_max_24h: number };
  ALLER_RETOUR: { actif: boolean; fenetre_heures: number; part_min: number; montant_min: number };
  TIERS_MULTIPLES: { actif: boolean; fenetre_jours: number; nb_min: number };
  VOLUME_INHABITUEL: { actif: boolean; multiple: number; historique_jours_min: number; montant_min: number };
}

/** Valeurs de départ, à ajuster par chaque EMF avec son responsable conformité. */
export const PARAMETRES_LBC_PAR_DEFAUT: ParametresLbc = {
  MONTANT_ELEVE: { actif: true, seuil: 2_000_000 },
  FRACTIONNEMENT: { actif: true, seuil_declaration: 1_000_000, part_min: 0.5, fenetre_heures: 48, nb_min: 2 },
  FREQUENCE_ANORMALE: { actif: true, nb_max_24h: 10 },
  ALLER_RETOUR: { actif: true, fenetre_heures: 48, part_min: 0.9, montant_min: 200_000 },
  TIERS_MULTIPLES: { actif: true, fenetre_jours: 7, nb_min: 5 },
  VOLUME_INHABITUEL: { actif: true, multiple: 5, historique_jours_min: 30, montant_min: 500_000 },
};

export const LIBELLES_REGLE: Record<CodeRegle, { titre: string; explication: string }> = {
  MONTANT_ELEVE: { titre: 'Montant élevé', explication: 'Une opération dépasse le seuil de surveillance.' },
  FRACTIONNEMENT: {
    titre: 'Fractionnement',
    explication: 'Plusieurs dépôts juste sous le seuil, en peu de temps, dont le total le dépasse : un moyen classique d’éviter le contrôle.',
  },
  FREQUENCE_ANORMALE: { titre: 'Fréquence anormale', explication: 'Un nombre inhabituel d’opérations en 24 heures.' },
  ALLER_RETOUR: {
    titre: 'Aller-retour',
    explication: 'Un dépôt retiré presque en totalité peu après : le compte semble servir de lieu de passage.',
  },
  TIERS_MULTIPLES: { titre: 'Tiers multiples', explication: 'Des dépôts provenant de nombreux numéros différents en quelques jours.' },
  VOLUME_INHABITUEL: { titre: 'Volume inhabituel', explication: 'Le volume de la semaine dépasse largement les habitudes du client.' },
};

export interface AlerteDetectee {
  regle: CodeRegle;
  client_uid: string;
  gravite: 'MOYENNE' | 'ELEVEE';
  operation_ids: string[];
  montant_total: number;
  description: string;
  /** Même situation détectée deux fois = même clé : on ne crée pas d'alerte en double. */
  cle: string;
}

const H = 3_600_000;
const t = (o: OperationSurveillee) => new Date(o.date).getTime();
const somme = (ops: OperationSurveillee[]) => ops.reduce((s, o) => s + o.montant, 0);
const entrant = (o: OperationSurveillee) => o.type === 'DEPOT' || o.type === 'TRANSFERT_ENTRANT';
const sortant = (o: OperationSurveillee) => o.type === 'RETRAIT' || o.type === 'TRANSFERT_SORTANT';
const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/ /g, ' ')} FCFA`;

/** Plus grand groupe d'opérations contenues dans une fenêtre glissante de `duree` ms. */
function meilleureFenetre(ops: OperationSurveillee[], duree: number, critere: (g: OperationSurveillee[]) => boolean): OperationSurveillee[] | null {
  let meilleur: OperationSurveillee[] | null = null;
  for (let i = 0; i < ops.length; i++) {
    const groupe = ops.filter((o) => t(o) >= t(ops[i]) && t(o) < t(ops[i]) + duree);
    if (critere(groupe) && (!meilleur || groupe.length > meilleur.length)) meilleur = groupe;
  }
  return meilleur;
}

/** Analyse les opérations d'un ou plusieurs clients et renvoie les alertes. */
export function detecter(operations: readonly OperationSurveillee[], p: ParametresLbc, maintenant: Date): AlerteDetectee[] {
  const alertes: AlerteDetectee[] = [];
  const parClient = new Map<string, OperationSurveillee[]>();
  for (const o of operations) parClient.set(o.client_uid, [...(parClient.get(o.client_uid) ?? []), o]);

  for (const [client, brut] of parClient) {
    const ops = [...brut].sort((a, b) => t(a) - t(b));

    if (p.MONTANT_ELEVE.actif) {
      for (const o of ops.filter((x) => x.montant >= p.MONTANT_ELEVE.seuil)) {
        alertes.push({
          regle: 'MONTANT_ELEVE',
          client_uid: client,
          gravite: o.montant >= 2 * p.MONTANT_ELEVE.seuil ? 'ELEVEE' : 'MOYENNE',
          operation_ids: [o.id],
          montant_total: o.montant,
          description: `${o.type === 'DEPOT' ? 'Dépôt' : o.type === 'RETRAIT' ? 'Retrait' : 'Transfert'} de ${fcfa(o.montant)} (seuil ${fcfa(p.MONTANT_ELEVE.seuil)}).`,
          cle: `MONTANT_ELEVE|${o.id}`,
        });
      }
    }

    if (p.FRACTIONNEMENT.actif) {
      const f = p.FRACTIONNEMENT;
      const juste = ops.filter((o) => entrant(o) && o.montant < f.seuil_declaration && o.montant >= f.part_min * f.seuil_declaration);
      const g = meilleureFenetre(juste, f.fenetre_heures * H, (x) => x.length >= f.nb_min && somme(x) >= f.seuil_declaration);
      if (g) {
        alertes.push({
          regle: 'FRACTIONNEMENT',
          client_uid: client,
          gravite: 'ELEVEE',
          operation_ids: g.map((o) => o.id),
          montant_total: somme(g),
          description: `${g.length} dépôts entre ${fcfa(Math.min(...g.map((o) => o.montant)))} et ${fcfa(Math.max(...g.map((o) => o.montant)))} en moins de ${f.fenetre_heures} h, soit ${fcfa(somme(g))} : chacun reste sous le seuil de ${fcfa(f.seuil_declaration)}.`,
          cle: `FRACTIONNEMENT|${client}|${g[0].id}`,
        });
      }
    }

    if (p.FREQUENCE_ANORMALE.actif) {
      const g = meilleureFenetre(ops, 24 * H, (x) => x.length > p.FREQUENCE_ANORMALE.nb_max_24h);
      if (g) {
        alertes.push({
          regle: 'FREQUENCE_ANORMALE',
          client_uid: client,
          gravite: 'MOYENNE',
          operation_ids: g.map((o) => o.id),
          montant_total: somme(g),
          description: `${g.length} opérations en 24 h (au-delà de ${p.FREQUENCE_ANORMALE.nb_max_24h}).`,
          cle: `FREQUENCE_ANORMALE|${client}|${g[0].id}`,
        });
      }
    }

    if (p.ALLER_RETOUR.actif) {
      const a = p.ALLER_RETOUR;
      for (const depot of ops.filter((o) => entrant(o) && o.montant >= a.montant_min)) {
        const sorties = ops.filter((o) => sortant(o) && t(o) > t(depot) && t(o) <= t(depot) + a.fenetre_heures * H);
        if (sorties.length && somme(sorties) >= a.part_min * depot.montant) {
          alertes.push({
            regle: 'ALLER_RETOUR',
            client_uid: client,
            gravite: 'ELEVEE',
            operation_ids: [depot.id, ...sorties.map((o) => o.id)],
            montant_total: depot.montant,
            description: `Dépôt de ${fcfa(depot.montant)} suivi de ${fcfa(somme(sorties))} de sorties en moins de ${a.fenetre_heures} h (${Math.round((somme(sorties) / depot.montant) * 100)} %).`,
            cle: `ALLER_RETOUR|${depot.id}`,
          });
          break;
        }
      }
    }

    if (p.TIERS_MULTIPLES.actif) {
      const tm = p.TIERS_MULTIPLES;
      const g = meilleureFenetre(
        ops.filter((o) => entrant(o) && o.contrepartie),
        tm.fenetre_jours * 24 * H,
        (x) => new Set(x.map((o) => o.contrepartie)).size >= tm.nb_min,
      );
      if (g) {
        const n = new Set(g.map((o) => o.contrepartie)).size;
        alertes.push({
          regle: 'TIERS_MULTIPLES',
          client_uid: client,
          gravite: 'MOYENNE',
          operation_ids: g.map((o) => o.id),
          montant_total: somme(g),
          description: `Dépôts depuis ${n} numéros différents en ${tm.fenetre_jours} jours, pour ${fcfa(somme(g))}.`,
          cle: `TIERS_MULTIPLES|${client}|${g[0].id}`,
        });
      }
    }

    if (p.VOLUME_INHABITUEL.actif && ops.length) {
      const v = p.VOLUME_INHABITUEL;
      const fin = maintenant.getTime();
      const debutSemaine = fin - 7 * 24 * H;
      const premiere = t(ops[0]);
      const historiqueJours = (debutSemaine - premiere) / (24 * H);
      if (historiqueJours >= v.historique_jours_min) {
        const semaine = ops.filter((o) => t(o) >= debutSemaine && t(o) <= fin);
        const avant = ops.filter((o) => t(o) < debutSemaine && t(o) >= debutSemaine - 90 * 24 * H);
        const semainesHistorique = Math.max(1, Math.min(90, historiqueJours) / 7);
        const moyenne = somme(avant) / semainesHistorique;
        const volume = somme(semaine);
        if (moyenne > 0 && volume >= v.montant_min && volume >= v.multiple * moyenne) {
          alertes.push({
            regle: 'VOLUME_INHABITUEL',
            client_uid: client,
            gravite: volume >= 2 * v.multiple * moyenne ? 'ELEVEE' : 'MOYENNE',
            operation_ids: semaine.map((o) => o.id),
            montant_total: volume,
            description: `${fcfa(volume)} cette semaine, contre ${fcfa(Math.round(moyenne))} par semaine en moyenne (× ${Math.round((volume / moyenne) * 10) / 10}).`,
            cle: `VOLUME_INHABITUEL|${client}|${new Date(debutSemaine).toISOString().slice(0, 10)}`,
          });
        }
      }
    }
  }
  return alertes;
}
