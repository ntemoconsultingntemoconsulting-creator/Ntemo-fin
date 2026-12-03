import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formaterFcfa } from '../lib/format';
import { lireComptes, type ComptesEmf } from '../services/registre';

/**
 * Indicateurs financiers du tableau de bord EMF, lus dans le registre (Cloud Functions).
 * Chargés à part : si le registre ne répond pas, le reste du tableau de bord reste utilisable.
 */

function Indisponible({ titre }: { titre: string }) {
  return (
    <div className="carte">
      <div className="entete-carte">
        <h2>{titre}</h2>
        <span className="pastille pastille-avert">Registre hors ligne</span>
      </div>
      <p className="doux">Le registre financier ne répond pas pour le moment : ces chiffres réapparaîtront à son retour.</p>
    </div>
  );
}

/** Portail EMF (gestionnaire) : encours dû aux clients, trésorerie, frais perçus. */
export function FinancesEmf({ emfId }: { emfId: string }) {
  const [d, setD] = useState<ComptesEmf | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    lireComptes(emfId)
      .then(setD)
      .catch(() => setErreur(true));
  }, [emfId]);
  if (erreur) return <Indisponible titre="Encours et opérations" />;
  if (!d) return null;
  const clients = d.comptes.filter((c) => c.type === 'EPARGNE_CLIENT').length;
  return (
    <div className="carte">
      <div className="entete-carte">
        <h2>Encours et opérations</h2>
        <Link to="/emf/comptes">Voir les comptes</Link>
      </div>
      <div className="chiffres">
        <div>
          <strong>{formaterFcfa(d.totaux.encours_clients)}</strong>
          <span>encours dû aux clients ({clients} compte{clients > 1 ? 's' : ''} d’épargne)</span>
        </div>
        <div>
          <strong>{formaterFcfa(d.totaux.tresorerie)}</strong>
          <span>trésorerie selon le registre</span>
        </div>
        <div>
          <strong>{formaterFcfa(d.totaux.produits)}</strong>
          <span>frais perçus</span>
        </div>
      </div>
    </div>
  );
}
