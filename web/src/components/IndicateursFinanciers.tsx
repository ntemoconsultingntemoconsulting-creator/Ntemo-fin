import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formaterFcfa } from '../lib/format';
import { listerFactures, type Facture } from '../services/facturation';
import { lireComptes, lireSupervision, type ComptesEmf, type Supervision } from '../services/registre';
import { decalerJour, part } from '../services/tableauDeBord';

/**
 * Indicateurs financiers des tableaux de bord, lus dans le registre (Cloud Functions).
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

/** Administration NTÊMO : activité mobile money des 30 derniers jours, tous EMF. */
export function FinancesNtemo({ jour }: { jour: string }) {
  const [s, setS] = useState<Supervision | null>(null);
  const [factures, setFactures] = useState<Facture[] | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    lireSupervision(decalerJour(jour, -29), jour)
      .then(setS)
      .catch(() => setErreur(true));
    listerFactures()
      .then(setFactures)
      .catch(() => setFactures(null));
  }, [jour]);
  if (erreur) return <Indisponible titre="Indicateurs financiers" />;
  if (!s) return null;
  const somme = (k: 'volume_depots' | 'volume_retraits' | 'frais' | 'reussies' | 'echouees') => s.parEmf.reduce((x, l) => x + l[k], 0);
  const taux = part(somme('echouees'), somme('reussies') + somme('echouees'));
  const encaisse = (factures ?? []).filter((f) => f.statut === 'PAYEE').reduce((x, f) => x + f.montant_ttc, 0);
  const aEncaisser = (factures ?? []).filter((f) => f.statut === 'EMISE').reduce((x, f) => x + f.montant_ttc, 0);
  return (
    <div className="carte">
      <div className="entete-carte">
        <h2>Indicateurs financiers · 30 derniers jours</h2>
        <Link to="/admin/operations">Supervision des opérations</Link>
      </div>
      <div className="chiffres">
        <div>
          <strong>{formaterFcfa(somme('volume_depots'))}</strong>
          <span>déposés par mobile money</span>
        </div>
        <div>
          <strong>{formaterFcfa(somme('volume_retraits'))}</strong>
          <span>retirés par mobile money</span>
        </div>
        <div>
          <strong>{formaterFcfa(somme('frais'))}</strong>
          <span>frais perçus par les EMF</span>
        </div>
        <div>
          <strong className={(taux ?? 0) >= 10 ? 'texte-alerte' : ''}>{taux === null ? '—' : `${taux} %`}</strong>
          <span>d’opérations échouées</span>
        </div>
      </div>
      {(s.attentesAnormales.length > 0 || s.integrite.length > 0) && (
        <p className="texte-alerte">
          {s.integrite.length > 0 && `${s.integrite.length} écart(s) d’intégrité du registre. `}
          {s.attentesAnormales.length > 0 && `${s.attentesAnormales.length} opération(s) sans réponse de l’opérateur depuis plus de 15 minutes.`}
        </p>
      )}
      {factures && (
        <p className="doux">
          Facturation EMF : <strong>{formaterFcfa(encaisse)}</strong> encaissés, <strong>{formaterFcfa(aEncaisser)}</strong> à encaisser ·{' '}
          <Link to="/admin/facturation">Voir la facturation</Link>
        </p>
      )}
    </div>
  );
}
