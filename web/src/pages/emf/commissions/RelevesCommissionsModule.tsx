import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { UiIcon } from '../../../components/UiIcon';
import { formaterFcfa } from '../../../lib/format';
import { lireEmf } from '../../../services/emf';
import { nomsDesGroupes } from '../../../services/groupes';
import { libelleMois, listerFactures, listerReleves, resteAPayer, type Facture, type Releve } from '../../../services/facturation';
import { aujourdhui } from '../../../services/referentielEmf';
import { messageErreurRegistre } from '../../../services/registre';
import { ListeAvoirs, PageAvoir, PageFacture, PageReleve, TableFactures, TableReleves, type Noms } from '../../commun/facturation/Facturation';

const BASE = '/emf/commissions';

/** Relevés de commissions et factures de NTÊMO, côté EMF [EMF-13, FAC-04]. */
export function RelevesCommissionsModule() {
  const { session } = useAuth();
  const emfId = session?.emfId ?? '';
  const [sigle, setSigle] = useState<string | null>(null);
  const [groupes, setGroupes] = useState<Noms>({});
  useEffect(() => {
    if (!emfId) return;
    lireEmf(emfId)
      .then((e) => setSigle(e?.sigle ?? null))
      .catch(console.error);
    nomsDesGroupes(emfId).then(setGroupes);
  }, [emfId]);
  const noms = useMemo<Noms>(() => ({ ...groupes, ...(sigle ? { [emfId]: sigle } : {}) }), [groupes, sigle, emfId]);
  return (
    <Routes>
      <Route index element={<Accueil noms={noms} />} />
      <Route path="releve/:id" element={<PageReleve base={BASE} cote="emf" noms={noms} />} />
      <Route path="facture/:id" element={<PageFacture base={BASE} cote="emf" />} />
      <Route path="avoir/:id" element={<PageAvoir base={BASE} />} />
    </Routes>
  );
}

function Accueil({ noms }: { noms: Noms }) {
  const [releves, setReleves] = useState<Releve[] | null>(null);
  const [factures, setFactures] = useState<Facture[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [jour] = useState(aujourdhui);
  useEffect(() => {
    Promise.all([listerReleves(), listerFactures()])
      .then(([r, f]) => {
        setReleves(r);
        setFactures(f);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, []);

  const aDecider = (releves ?? []).filter((r) => r.statut === 'ENVOYE');
  const aPayer = factures.filter((f) => f.statut === 'EMISE');
  return (
    <section>
      <h1>Relevés de commissions</h1>
      <p className="sous-titre">
        Chaque mois, NTÊMO vous adresse le relevé de sa part des commissions prélevées sur les tontines et les collectes, et de la licence prévue
        par votre convention. Validez-le pour recevoir la facture, ou contestez-le en expliquant pourquoi.
      </p>
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!releves && !erreur && <p className="doux">Chargement…</p>}
      {releves && (
        <div className="pile">
          {aDecider.length > 0 && (
            <div className="carte carte-attention">
              <h2 className="titre-avec-icone">
                <UiIcon nom="alert" taille={18} />
                <span>À valider</span>
              </h2>
              <ul className="liste-simple">
                {aDecider.map((r) => (
                  <li key={r.id}>
                    <Link to={`${BASE}/releve/${r.id}`} className="premiere-majuscule">
                      Relevé de {libelleMois(r.periode)}
                    </Link>{' '}
                    : {formaterFcfa(r.montant_ht)} HT
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="grille-indicateurs grille-indicateurs-larges">
            <CarteIndicateur
              titre="À régler"
              icone="wallet"
              valeur={formaterFcfa(aPayer.reduce((s, f) => s + resteAPayer(f), 0))}
              meta={`à régler à NTÊMO (${aPayer.length} facture(s))`}
              principal={!aPayer.some((f) => f.date_echeance < jour)}
              alerte={aPayer.some((f) => f.date_echeance < jour)}
            />
            <CarteIndicateur
              titre="Commissions validées"
              icone="activity"
              valeur={formaterFcfa(releves.filter((r) => r.statut === 'VALIDE').reduce((s, r) => s + r.total_commissions, 0))}
              meta="commissions prélevées sur les relevés validés"
              iconeVerte
            />
          </div>
          <h2>Relevés</h2>
          <TableReleves base={BASE} releves={releves} noms={noms} afficherEmf={false} />
          <h2>Factures</h2>
          <TableFactures base={BASE} factures={factures} noms={noms} afficherEmf={false} />
          <ListeAvoirs base={BASE} noms={noms} afficherEmf={false} />
        </div>
      )}
    </section>
  );
}
