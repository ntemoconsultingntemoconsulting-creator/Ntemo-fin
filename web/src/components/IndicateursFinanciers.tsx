import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatCompact, formaterFcfa } from '../lib/format';
import { listerFactures, type Facture } from '../services/facturation';
import { libelleMois, moisDe, synthetiser, type SyntheseFinanciere } from '../services/indicateursFinanciers';
import { lireComptes, lireIndicateurs, lireSupervision, type ComptesEmf, type Supervision } from '../services/registre';
import { Colonnes } from './Graphiques';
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

/**
 * Administration NTÊMO : indicateurs du pilote calculés sur le registre [ADM-05, § 1.3].
 * Encours, clients actifs du mois, argent déposé, revenus facturés ; détail par EMF ;
 * état de santé du mobile money sur 30 jours (échecs, attentes, intégrité).
 */
export function FinancesNtemo({ jour, noms = {} }: { jour: string; noms?: Record<string, string> }) {
  const [ind, setInd] = useState<SyntheseFinanciere | null>(null);
  const [s, setS] = useState<Supervision | null>(null);
  const [factures, setFactures] = useState<Facture[] | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    lireIndicateurs(moisDe(jour))
      .then((d) => setInd(synthetiser(d)))
      .catch(() => setErreur(true));
    lireSupervision(decalerJour(jour, -29), jour)
      .then(setS)
      .catch(() => setS(null));
    listerFactures()
      .then(setFactures)
      .catch(() => setFactures(null));
  }, [jour]);
  if (erreur) return <Indisponible titre="Indicateurs financiers" />;
  if (!ind) return null;

  const { courant, variationActifs } = ind;
  const somme = (k: 'reussies' | 'echouees') => (s ? s.parEmf.reduce((x, l) => x + l[k], 0) : 0);
  const taux = s ? part(somme('echouees'), somme('reussies') + somme('echouees')) : null;
  const aEncaisser = (factures ?? []).filter((f) => f.statut === 'EMISE').reduce((x, f) => x + f.montant_ttc, 0);
  const nomMois = libelleMois(courant.mois);

  return (
    <div className="pile">
      <div className="carte">
        <div className="entete-carte">
          <h2>Indicateurs financiers · {nomMois}</h2>
          <Link to="/admin/operations">Supervision des opérations</Link>
        </div>
        <div className="chiffres">
          <div>
            <strong>{formaterFcfa(ind.encoursTotal)}</strong>
            <span>encours dû aux clients, tous EMF (épargne, coffres, groupes)</span>
          </div>
          <div>
            <strong>{courant.clients_actifs.toLocaleString('fr-FR')}</strong>
            <span>
              clients actifs ce mois
              {ind.tauxActivite !== null && ` (${ind.tauxActivite} % des comptes)`}
              {variationActifs !== null && (
                <>
                  {' · '}
                  <span className={variationActifs < 0 ? 'texte-alerte' : ''}>
                    {variationActifs > 0 ? '+' : ''}
                    {variationActifs} % sur un mois
                  </span>
                </>
              )}
            </span>
          </div>
          <div>
            <strong>{formaterFcfa(courant.entrees)}</strong>
            <span>
              déposés ce mois (mobile money et espèces) · {formaterFcfa(courant.sorties)} retirés
            </span>
          </div>
          <div>
            <strong>{formaterFcfa(ind.revenusPeriode)}</strong>
            <span>
              revenus NTÊMO facturés HT sur 6 mois
              {factures && aEncaisser > 0 && <> · {formaterFcfa(aEncaisser)} TTC à encaisser</>}
            </span>
          </div>
        </div>
        {s && (s.attentesAnormales.length > 0 || s.integrite.length > 0 || (taux ?? 0) >= 10) && (
          <p className="texte-alerte">
            {s.integrite.length > 0 && `${s.integrite.length} écart(s) d’intégrité du registre. `}
            {s.attentesAnormales.length > 0 && `${s.attentesAnormales.length} opération(s) sans réponse de l’opérateur depuis plus de 15 minutes. `}
            {(taux ?? 0) >= 10 && `${taux} % des opérations mobile money ont échoué sur 30 jours.`}
          </p>
        )}
        {s && taux !== null && (taux ?? 0) < 10 && (
          <p className="doux">
            Mobile money sur 30 jours : {somme('reussies').toLocaleString('fr-FR')} opérations réussies, {taux} % d’échecs ·{' '}
            <Link to="/admin/facturation">Voir la facturation</Link>
          </p>
        )}
      </div>

      <div className="grille-graphiques">
        <div className="carte">
          <Colonnes
            titre="Clients actifs par mois (au moins une opération réussie)"
            entete={['Mois', 'Clients actifs']}
            labelTous={1}
            points={ind.parMois.map((m) => ({
              libelle: libelleMois(m.mois, true),
              valeur: m.clients_actifs,
              detail: `${libelleMois(m.mois)} : ${m.clients_actifs} client${m.clients_actifs > 1 ? 's' : ''} actif${m.clients_actifs > 1 ? 's' : ''}`,
            }))}
          />
        </div>
        <div className="carte">
          <Colonnes
            titre="Argent déposé par mois (mobile money et espèces)"
            entete={['Mois', 'Dépôts (FCFA)']}
            labelTous={1}
            format={formatCompact}
            points={ind.parMois.map((m) => ({
              libelle: libelleMois(m.mois, true),
              valeur: m.entrees,
              detail: `${libelleMois(m.mois)} : ${formaterFcfa(m.entrees)} déposés, ${formaterFcfa(m.cotisations)} cotisés en tontines et collectes`,
            }))}
          />
        </div>
      </div>

      {ind.parEmf.length > 0 && (
        <div className="carte carte-tableau">
          <table className="tableau">
            <caption className="sr-only">Indicateurs financiers par EMF partenaire</caption>
            <thead>
              <tr>
                <th>EMF</th>
                <th className="num">Encours clients</th>
                <th className="num">Comptes d’épargne</th>
                <th className="num">Actifs en {libelleMois(courant.mois, true)}</th>
                <th className="num">Déposé en {libelleMois(courant.mois, true)}</th>
                <th className="num">Facturé HT (6 mois)</th>
              </tr>
            </thead>
            <tbody>
              {ind.parEmf.map((e) => (
                <tr key={e.emf_id}>
                  <td>
                    <strong>{noms[e.emf_id] ?? e.emf_id}</strong>
                  </td>
                  <td className="num nowrap">{formaterFcfa(e.encours)}</td>
                  <td className="num">{e.comptes_epargne.toLocaleString('fr-FR')}</td>
                  <td className="num">{e.actifs_mois.toLocaleString('fr-FR')}</td>
                  <td className="num nowrap">{formaterFcfa(e.entrees_mois)}</td>
                  <td className="num nowrap">{formaterFcfa(e.revenus_periode)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
