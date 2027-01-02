import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Onglets } from '../../../components/Onglets';
import { formaterFcfa } from '../../../lib/format';
import { clientsDeLEmf, type Client } from '../../../services/clients';
import { lireEmf } from '../../../services/emf';
import { dateHeureRegistre, LIBELLES_TYPE_COMPTE, lireComptes, messageErreurRegistre, type CompteRegistre, type ComptesEmf } from '../../../services/registre';
import { DepotGuichet } from './DepotGuichet';
import { DetailOperationPage, JournalOperations, type Noms } from '../../commun/registre/Operations';
import { Chargement } from '../../../components/EtatVide';

const BASE = '/emf/comptes';

/** Comptes et opérations de l'EMF [EMF-02, CPT-01] : lecture du registre et dépôts en espèces au guichet. */
export function ComptesModule() {
  const { session } = useAuth();
  const emfId = session?.emfId ?? '';
  const [clients, setClients] = useState<Client[]>([]);
  const [sigle, setSigle] = useState<string | null>(null);

  useEffect(() => {
    if (!emfId) return;
    clientsDeLEmf(emfId).then(setClients).catch(console.error);
    lireEmf(emfId)
      .then((e) => setSigle(e?.sigle ?? null))
      .catch(console.error);
  }, [emfId]);

  const noms = useMemo<Noms>(
    () => ({ ...Object.fromEntries(clients.map((c) => [c.uid, `${c.prenoms} ${c.nom}`])), ...(sigle ? { [emfId]: sigle } : {}) }),
    [clients, sigle, emfId],
  );

  return (
    <Routes>
      <Route index element={<Accueil emfId={emfId} noms={noms} />} />
      <Route path="operation/:id" element={<DetailOperationPage base={BASE} noms={noms} />} />
    </Routes>
  );
}

type Onglet = 'comptes' | 'operations';

function Accueil({ emfId, noms }: { emfId: string; noms: Noms }) {
  const [params, setParams] = useSearchParams();
  const onglet: Onglet = params.get('onglet') === 'operations' ? 'operations' : 'comptes';
  const client = params.get('client');

  return (
    <section>
      <h1>Comptes et opérations</h1>
      <p className="sous-titre">
        Soldes et opérations tenus par le registre financier de NTÊMO pour votre EMF. Un dépôt mobile money n’est crédité qu’après la confirmation
        signée de l’opérateur.
      </p>
      <Onglets
        onglets={[
          { id: 'comptes', libelle: 'Comptes' },
          { id: 'operations', libelle: 'Opérations' },
        ]}
        actif={onglet}
        onChange={(o) => setParams(o === 'comptes' ? {} : { onglet: o })}
      />
      {onglet === 'comptes' ? (
        <OngletComptes emfId={emfId} noms={noms} voirOperations={(uid) => setParams({ onglet: 'operations', client: uid })} />
      ) : (
        <div className="pile">
          {client && (
            <p className="alerte alerte-info">
              Opérations de <strong>{noms[client] ?? client}</strong> ·{' '}
              <button type="button" className="btn-lien" onClick={() => setParams({ onglet: 'operations' })}>
                voir toutes les opérations
              </button>
            </p>
          )}
          <JournalOperations key={client ?? 'tous'} base={BASE} emfId={emfId} noms={noms} titulaireId={client} />
        </div>
      )}
    </section>
  );
}

const TYPES_TRESORERIE = ['MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT', 'PRODUITS_EMF', 'CHARGES_EMF', 'ATTENTE_RETRAIT'];

function OngletComptes({ emfId, noms, voirOperations }: { emfId: string; noms: Noms; voirOperations: (uid: string) => void }) {
  const [d, setD] = useState<ComptesEmf | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [depot, setDepot] = useState<CompteRegistre | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!emfId) return;
    lireComptes(emfId)
      .then(setD)
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [emfId, version]);

  if (erreur)
    return (
      <p className="alerte alerte-erreur" role="alert">
        {erreur}
      </p>
    );
  if (!d) return <Chargement />;

  const epargnes = d.comptes.filter((c) => c.type === 'EPARGNE_CLIENT');
  const coffres = d.comptes.filter((c) => c.type === 'COFFRE');
  const groupes = d.comptes.filter((c) => ['GROUPE_TONTINE', 'GARANTIE_TONTINE', 'GROUPE_COLLECTE', 'GROUPE_COMMUNAUTE'].includes(c.type));
  const techniques = d.comptes.filter((c) => TYPES_TRESORERIE.includes(c.type)).sort((a, b) => TYPES_TRESORERIE.indexOf(a.type) - TYPES_TRESORERIE.indexOf(b.type));
  const lignes = epargnes
    .map((e) => {
      const sesCoffres = coffres.filter((c) => c.compte_parent_id === e.id);
      const enCoffre = sesCoffres.reduce((s, c) => s + c.solde, 0);
      const dates = [e.derniere_ecriture, ...sesCoffres.map((c) => c.derniere_ecriture)].filter((x): x is string => !!x).sort();
      return { e, nbCoffres: sesCoffres.length, enCoffre, total: e.solde + enCoffre, derniere: dates.at(-1) ?? null };
    })
    .sort((a, b) => b.total - a.total);

  return (
    <div className="pile">
      {depot && (
        <DepotGuichet
          compte={depot}
          nomClient={noms[depot.titulaire_id] ?? depot.titulaire_id}
          onFermer={() => setDepot(null)}
          onDepose={() => setVersion((v) => v + 1)}
        />
      )}
      <div className="grille-indicateurs grille-indicateurs-larges">
        <CarteIndicateur titre="Encours clients" icone="wallet" valeur={formaterFcfa(d.totaux.encours_clients)} meta="encours dû aux clients (épargne, coffres, groupes, retraits en cours)" />
        <CarteIndicateur titre="Comptes" icone="users" valeur={epargnes.length} meta={`comptes d’épargne ouverts · ${coffres.length} coffre(s)`} />
        <CarteIndicateur titre="Trésorerie" icone="building" valeur={formaterFcfa(d.totaux.tresorerie)} meta="trésorerie selon le registre (comptes marchands, banque, caisses)" />
        <CarteIndicateur titre="Frais perçus" icone="layers" valeur={formaterFcfa(d.totaux.produits)} meta="frais perçus" />
        {(d.totaux.charges ?? 0) > 0 && (
          <CarteIndicateur titre="Intérêts versés" icone="layers" valeur={formaterFcfa(d.totaux.charges ?? 0)} meta="intérêts des coffres bloqués, payés par l’EMF" />
        )}
      </div>

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Client</th>
              <th>N° de compte</th>
              <th className="num">Épargne disponible</th>
              <th className="num">En coffres</th>
              <th className="num">Total</th>
              <th>Dernier mouvement</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {lignes.map(({ e, nbCoffres, enCoffre, total, derniere }) => (
              <tr key={e.id}>
                <td>
                  <Link to={`/emf/clients/${e.titulaire_id}`}>
                    <strong>{noms[e.titulaire_id] ?? e.titulaire_id}</strong>
                  </Link>
                  {e.statut !== 'OUVERT' && <span className="pastille pastille-off">{e.statut === 'GELE' ? 'Gelé' : 'Clôturé'}</span>}
                </td>
                <td>
                  <code>{e.ref_core_banking ?? '—'}</code>
                </td>
                <td className="num nowrap">{formaterFcfa(e.solde)}</td>
                <td className="num nowrap">
                  {nbCoffres ? (
                    <>
                      {formaterFcfa(enCoffre)}
                      <div className="doux">{nbCoffres} coffre(s)</div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="num nowrap">
                  <strong>{formaterFcfa(total)}</strong>
                </td>
                <td className="nowrap">{dateHeureRegistre(derniere)}</td>
                <td className="actions-ligne">
                  {e.statut === 'OUVERT' && (
                    <button type="button" className="btn-lien" onClick={() => setDepot(e)}>
                      Dépôt en espèces
                    </button>
                  )}
                  <button type="button" className="btn-lien" onClick={() => voirOperations(e.titulaire_id)}>
                    Opérations
                  </button>
                </td>
              </tr>
            ))}
            {lignes.length === 0 && (
              <tr>
                <td colSpan={7} className="vide">
                  Aucun compte d’épargne ouvert pour le moment.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {groupes.length > 0 && (
        <div className="carte carte-tableau">
          <table className="tableau">
            <thead>
              <tr>
                <th>Compte de groupe</th>
                <th>Type</th>
                <th className="num">Solde</th>
                <th>Dernier mouvement</th>
              </tr>
            </thead>
            <tbody>
              {groupes.map((g) => (
                <tr key={g.id}>
                  <td>{noms[g.titulaire_id] ?? g.titulaire_id}</td>
                  <td>{LIBELLES_TYPE_COMPTE[g.type]}</td>
                  <td className="num nowrap">{formaterFcfa(g.solde)}</td>
                  <td className="nowrap">{dateHeureRegistre(g.derniere_ecriture)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="carte">
        <h2>Comptes de l’EMF</h2>
        <p className="doux">
          Vue du registre. Le solde réel des comptes marchands chez MTN et Airtel est comparé chaque jour à ces montants lors du rapprochement.
        </p>
        <div className="defilement-x">
          <table className="tableau tableau-compact">
            <thead>
              <tr>
                <th>Compte</th>
                <th className="num">Solde</th>
                <th>Dernier mouvement</th>
              </tr>
            </thead>
            <tbody>
              {techniques.map((t) => (
                <tr key={t.id}>
                  <td>{LIBELLES_TYPE_COMPTE[t.type]}</td>
                  <td className="num nowrap">{formaterFcfa(t.solde)}</td>
                  <td className="nowrap">{dateHeureRegistre(t.derniere_ecriture)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
