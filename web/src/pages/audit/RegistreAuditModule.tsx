import { useEffect, useMemo, useState } from 'react';
import { Route, Routes, useSearchParams } from 'react-router';
import { Onglets } from '../../components/Onglets';
import { listerEmf, type Emf } from '../../services/emf';
import { listerFactures, listerReleves, type Facture, type Releve } from '../../services/facturation';
import { nomsDesGroupes } from '../../services/groupes';
import { messageErreurRegistre } from '../../services/registre';
import { VueEnsembleSupervision } from '../admin/operations/SupervisionModule';
import { ListeAvoirs, PageAvoir, PageFacture, PageReleve, TableFactures, TableReleves, type Noms } from '../commun/facturation/Facturation';
import { DetailJourneeLecture, RapprochementsEmfLecture, VueRapprochements } from '../commun/rapprochement/VueRapprochements';
import { DetailOperationPage, JournalOperations } from '../commun/registre/Operations';
import { Chargement } from '../../components/EtatVide';

const BASE = '/audit/registre';

/** Registre financier, rapprochements et facturation en lecture seule pour l'auditeur [ADM-04, ADM-06]. */
export function RegistreAuditModule() {
  const [emfs, setEmfs] = useState<Emf[]>([]);
  const [groupes, setGroupes] = useState<Noms>({});

  useEffect(() => {
    Promise.all([listerEmf(), nomsDesGroupes()])
      .then(([e, g]) => {
        setEmfs(e);
        setGroupes(g);
      })
      .catch(console.error);
  }, []);

  const noms = useMemo<Noms>(() => ({ ...groupes, ...Object.fromEntries(emfs.map((e) => [e.code, e.sigle])) }), [emfs, groupes]);

  return (
    <Routes>
      <Route index element={<Accueil emfs={emfs} noms={noms} />} />
      <Route path="operation/:id" element={<DetailOperationPage base={BASE} noms={noms} />} />
      <Route path="rapprochement/:emfId" element={<RapprochementsEmfLecture base={BASE} retour={`${BASE}?onglet=rapprochements`} noms={noms} />} />
      <Route path="rapprochement/:emfId/:jour" element={<DetailJourneeLecture base={BASE} noms={noms} />} />
      <Route path="releve/:id" element={<PageReleve base={BASE} retour={`${BASE}?onglet=facturation`} cote="audit" noms={noms} />} />
      <Route path="facture/:id" element={<PageFacture base={BASE} retour={`${BASE}?onglet=facturation`} cote="audit" />} />
      <Route path="avoir/:id" element={<PageAvoir base={BASE} />} />
    </Routes>
  );
}

type Onglet = 'ensemble' | 'operations' | 'rapprochements' | 'facturation';

function Accueil({ emfs, noms }: { emfs: Emf[]; noms: Noms }) {
  const [params, setParams] = useSearchParams();
  const param = params.get('onglet');
  const onglet: Onglet =
    param === 'operations' || param === 'rapprochements' || param === 'facturation' ? param : 'ensemble';

  return (
    <section>
      <h1>Registre financier</h1>
      <p className="sous-titre">
        Consultation en lecture seule des opérations, des rapprochements quotidiens et des factures sur l’ensemble des EMF.
      </p>
      <Onglets
        onglets={[
          { id: 'ensemble', libelle: 'Vue d’ensemble' },
          { id: 'operations', libelle: 'Opérations' },
          { id: 'rapprochements', libelle: 'Rapprochements EMF' },
          { id: 'facturation', libelle: 'Relevés et factures' },
        ]}
        actif={onglet}
        onChange={(o) => setParams(o === 'ensemble' ? {} : { onglet: o })}
      />
      {onglet === 'ensemble' && <VueEnsembleSupervision base={BASE} emfs={emfs} noms={noms} />}
      {onglet === 'operations' && <JournalOperations base={BASE} noms={noms} afficherEmf />}
      {onglet === 'rapprochements' && <VueRapprochements base={BASE} noms={noms} />}
      {onglet === 'facturation' && <OngletFacturationAudit noms={noms} />}
    </section>
  );
}

function OngletFacturationAudit({ noms }: { noms: Noms }) {
  const [releves, setReleves] = useState<Releve[] | null>(null);
  const [factures, setFactures] = useState<Facture[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([listerReleves(), listerFactures()])
      .then(([r, f]) => {
        setReleves(r);
        setFactures(f);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, []);

  if (erreur)
    return (
      <p className="alerte alerte-erreur" role="alert">
        {erreur}
      </p>
    );
  if (!releves) return <Chargement />;

  return (
    <div className="pile">
      <h2>Relevés de commissions envoyés</h2>
      <TableReleves base={BASE} releves={releves} noms={noms} afficherEmf />
      <h2>Factures émises</h2>
      <TableFactures base={BASE} factures={factures} noms={noms} afficherEmf />
      <ListeAvoirs base={BASE} noms={noms} afficherEmf />
    </div>
  );
}

