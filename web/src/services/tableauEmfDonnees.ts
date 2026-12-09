import { ROLES, type Role } from '../auth/roles';
import { clientsDeLEmf, dossiersATraiter, type Client, type DossierKyc } from './clients';
import { listerAlertes, type AlerteLbc } from './conformite';
import { lireEmf, type Emf } from './emf';
import { collectesDeLEmf, paiementsTontine, tontinesDeLEmf, type Collecte, type Tontine } from './groupes';
import { etatCycle, type EtatCycle } from './moteurTontine';
import { reclamationsEscaladees, type Reclamation } from './reclamations';
import { listerValidations, type Validation } from './validations';

/**
 * Données du tableau de bord d'un EMF. On ne demande que ce que le rôle de la personne permet de
 * lire (mêmes règles que le menu) : une source non demandée ou refusée vaut null et sa section
 * n'est pas affichée. Les alertes anti-blanchiment ne sont chargées que pour la conformité.
 */
export interface DonneesTableauEmf {
  emf: Emf | null;
  clients: Client[] | null;
  dossiers: DossierKyc[] | null;
  tontines: { tontine: Tontine; etat: EtatCycle | null }[] | null;
  collectes: Collecte[] | null;
  validations: Validation[] | null;
  reclamations: Reclamation[] | null;
  alertes: AlerteLbc[] | null;
}

const { GESTIONNAIRE_EMF, VALIDEUR_EMF, CONFORMITE_EMF } = ROLES;

export async function chargerTableauEmf(emfId: string, roles: readonly Role[], aujourdhui: string): Promise<DonneesTableauEmf> {
  const a = (...r: Role[]) => r.some((x) => roles.includes(x));
  const si = <T,>(autorise: boolean, f: () => Promise<T>): Promise<T | null> => (autorise ? f() : Promise.resolve(null));

  const r = await Promise.allSettled([
    lireEmf(emfId),
    si(a(GESTIONNAIRE_EMF, CONFORMITE_EMF), () => clientsDeLEmf(emfId)),
    si(a(GESTIONNAIRE_EMF, CONFORMITE_EMF), () => dossiersATraiter(emfId)),
    si(a(GESTIONNAIRE_EMF), () =>
      tontinesDeLEmf(emfId).then((ts) =>
        Promise.all(ts.map(async (t) => ({ tontine: t, etat: t.date_debut ? etatCycle({ ...t, date_debut: t.date_debut }, await paiementsTontine(t.id), aujourdhui) : null }))),
      ),
    ),
    si(a(GESTIONNAIRE_EMF), () => collectesDeLEmf(emfId)),
    si(a(GESTIONNAIRE_EMF, VALIDEUR_EMF), () => listerValidations(emfId)),
    si(a(GESTIONNAIRE_EMF, CONFORMITE_EMF), () => reclamationsEscaladees(emfId)),
    si(a(CONFORMITE_EMF), () => listerAlertes(emfId)),
  ]);
  const v = (i: number) => (r[i].status === 'fulfilled' ? r[i].value : null);
  return {
    emf: v(0) as Emf | null,
    clients: v(1) as Client[] | null,
    dossiers: v(2) as DossierKyc[] | null,
    tontines: v(3) as DonneesTableauEmf['tontines'],
    collectes: v(4) as Collecte[] | null,
    validations: v(5) as Validation[] | null,
    reclamations: v(6) as Reclamation[] | null,
    alertes: v(7) as AlerteLbc[] | null,
  };
}
