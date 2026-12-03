import { useEffect, useState } from 'react';
import { formaterDateHeure } from '../../../lib/format';
import { listerExecutions, type ExecutionTache } from '../../../services/taches';
import { etatTache, LIBELLES_ETAT_TACHE, suiviTaches, TACHES, type EtatTache, type Tache } from '../../../services/tachesRegles';
import type { Noms } from '../../commun/registre/Operations';
import { Chargement, EtatVide } from '../../../components/EtatVide';

const classe = (e: EtatTache) => (e === 'REUSSIE' ? 'pastille-ok' : e === 'EN_COURS' ? 'pastille-neutre' : 'pastille-avert');

function Pastille({ etat }: { etat: EtatTache }) {
  return <span className={`pastille ${classe(etat)}`}>{LIBELLES_ETAT_TACHE[etat]}</span>;
}

/** Traitements planifiés du serveur : ont-ils tourné, et pour tous les EMF ? */
export function TachesOnglet({ noms }: { noms: Noms }) {
  const [executions, setExecutions] = useState<ExecutionTache[] | null>(null);
  const [erreur, setErreur] = useState(false);
  const [maintenant] = useState(() => new Date());
  useEffect(() => {
    listerExecutions()
      .then(setExecutions)
      .catch((e) => {
        console.error(e);
        setErreur(true);
      });
  }, []);

  if (erreur) {
    return (
      <p className="alerte alerte-erreur" role="alert">
        Impossible de lire le suivi des traitements.
      </p>
    );
  }
  if (!executions) return <Chargement />;

  const liste = (ids: string[]) => ids.map((i) => noms[i] ?? i).join(', ');
  const derniere = (tache: Tache) => {
    const e = executions.find((x) => x.tache === tache);
    return e ? formaterDateHeure(e.debut) : 'aucune';
  };
  const etatLigne = (e: ExecutionTache) => etatTache({ debut: e.debut.toDate(), statut: e.statut }, Infinity, maintenant);

  return (
    <div className="pile">
      {suiviTaches(executions, maintenant).map((s) => (
        <div key={s.tache} className={`carte ${s.anormal ? 'carte-attention' : ''}`}>
          <h2>{TACHES[s.tache].libelle}</h2>
          <p>
            <Pastille etat={s.etat} /> Prévu {TACHES[s.tache].rythme}. Dernière exécution : {derniere(s.tache)}.
          </p>
        </div>
      ))}
      <p className="doux">
        Ce suivi est technique : il n’indique ni les alertes anti-blanchiment ni les clients concernés, réservés au responsable conformité de chaque
        EMF. Le détail d’une erreur se trouve dans les journaux du serveur.
      </p>
      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Traitement</th>
              <th>Début</th>
              <th>Fin</th>
              <th>Résultat</th>
              <th className="num">EMF</th>
              <th>À examiner</th>
            </tr>
          </thead>
          <tbody>
            {executions.map((e) => (
              <tr key={e.id}>
                <td>{TACHES[e.tache as Tache]?.libelle ?? e.tache}</td>
                <td className="nowrap">{formaterDateHeure(e.debut)}</td>
                <td className="nowrap">{formaterDateHeure(e.fin)}</td>
                <td>
                  <Pastille etat={etatLigne(e)} />
                </td>
                <td className="num">{e.emfs_total}</td>
                <td>
                  {e.emfs_en_echec.length > 0 && <div>Échec : {liste(e.emfs_en_echec)}</div>}
                  {e.emfs_partiels.length > 0 && <div>Listes seulement, registre non connecté : {liste(e.emfs_partiels)}</div>}
                  {e.emfs_en_echec.length + e.emfs_partiels.length === 0 && '—'}
                </td>
              </tr>
            ))}
            {executions.length === 0 && (
              <tr>
                <td colSpan={6} className="vide">
                  <EtatVide icone="clock" titre="Aucune exécution enregistrée.">
                    Chaque passage des traitements automatiques sera inscrit ici.
                  </EtatVide>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
