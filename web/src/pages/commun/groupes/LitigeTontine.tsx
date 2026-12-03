import { useEffect, useState } from 'react';
import { lireTontine, paiementsTontine, type Tontine } from '../../../services/groupes';
import type { Paiement } from '../../../services/moteurTontine';
import { aujourdhui } from '../../../services/referentielEmf';
import { TableauCycle } from './TableauCycle';
import { Chargement } from '../../../components/EtatVide';

/** Litige de tontine [SUP-05] : historique complet des paiements de la tontine concernée. */
export function LitigeTontine({ tontineId }: { tontineId: string }) {
  const [d, setD] = useState<{ t: Tontine; p: Paiement[] } | null | undefined>(undefined);
  const [jour] = useState(aujourdhui);

  useEffect(() => {
    let actif = true;
    Promise.all([lireTontine(tontineId), paiementsTontine(tontineId)])
      .then(([t, p]) => actif && setD(t ? { t, p } : null))
      .catch(() => actif && setD(null));
    return () => {
      actif = false;
    };
  }, [tontineId]);

  return (
    <div className="carte">
      <h3>Tontine concernée{d ? ` : ${d.t.nom}` : ''}</h3>
      {d === undefined && <Chargement />}
      {d === null && <p className="alerte alerte-erreur">Tontine introuvable ou inaccessible.</p>}
      {d && <TableauCycle tontine={d.t} paiements={d.p} aujourdhui={jour} />}
    </div>
  );
}
