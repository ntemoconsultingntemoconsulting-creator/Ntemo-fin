import { useCallback, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../../../components/Avatar';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { useSource } from '../../../components/useSource';
import { formaterFcfa } from '../../../lib/format';
import { clientsParraines, listerAmbassadeurs } from '../../../services/ambassadeurs';
import { statistiques } from '../../../services/parrainage';
import { LIBELLES_STATUT, type Reclamation } from '../../../services/reclamations';
import {
  dateHeureRegistre,
  LIBELLES_STATUT_OPERATION,
  LIBELLES_TYPE_OPERATION,
  lireOperations,
  type StatutOperation,
} from '../../../services/registre';

/**
 * Sections du tableau de bord NTÊMO qui résument chaque module. Chacune charge sa source à part :
 * une panne ou un refus n'affecte qu'elle.
 */

type Noms = Record<string, string>;

const parrainage = async (jour: string) => {
  const [ambassadeurs, clients] = await Promise.all([listerAmbassadeurs(), clientsParraines()]);
  return ambassadeurs
    .filter((a) => a.statut === 'ACTIF')
    .map((a) => ({ a, s: statistiques(a.code, a.prime_par_client, clients, jour) }))
    .sort((x, y) => y.s.verifies - x.s.verifies || y.s.inscrits - x.s.inscrits);
};

export function Section({ titre, sousTitre, lien, children }: { titre: string; sousTitre?: string; lien?: { vers: string; texte: string }; children: ReactNode }) {
  return (
    <section className="carte section-tableau">
      <div className="entete-carte">
        <div>
          <h2>{titre}</h2>
          {sousTitre && <p className="doux">{sousTitre}</p>}
        </div>
        {lien && <Link to={lien.vers}>{lien.texte}</Link>}
      </div>
      {children}
    </section>
  );
}

/** Attente, panne ou contenu d'une source. */
function Contenu<T>({ source, children }: { source: T | null | undefined; children: (v: T) => ReactNode }) {
  if (source === undefined) return <Chargement />;
  if (source === null) return <p className="doux">Ces données ne répondent pas pour le moment.</p>;
  return children(source);
}

const CLASSES_OPERATION: Record<StatutOperation, string> = {
  INITIEE: 'pastille-avert',
  EN_ATTENTE_OPERATEUR: 'pastille-avert',
  REUSSIE: 'pastille-ok',
  ECHOUEE: 'pastille-erreur',
  ANNULEE: 'pastille-neutre',
};

export function DernieresOperations({ jour, noms, emf, du, au }: { jour: string; noms: Noms; emf: string; du: string | null; au: string | null }) {
  const operations = useCallback(() => lireOperations({ limite: 6, emfId: emf || null, du, au }).then((r) => r.operations.slice(0, 6)), [emf, du, au]);
  const source = useSource(operations, jour);
  return (
    <Section titre="Dernières opérations" sousTitre={`${emf ? (noms[emf] ?? emf) : 'Tous les EMF'}, numéros masqués`} lien={{ vers: '/admin/operations?onglet=operations', texte: 'Tout voir' }}>
      <Contenu source={source}>
        {(liste) =>
          liste.length === 0 ? (
            <EtatVide icone="activity" titre="Aucune opération." />
          ) : (
            <div className="defilement-x">
              <table className="tableau tableau-nu">
                <thead>
                  <tr>
                    <th>Opération</th>
                    <th>EMF</th>
                    <th className="num">Montant</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {liste.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link to={`/admin/operations/operation/${o.id}`}>{LIBELLES_TYPE_OPERATION[o.type] ?? o.type}</Link>
                        <div className="doux">{dateHeureRegistre(o.initiee_le)}</div>
                      </td>
                      <td>{noms[o.emf_id] ?? o.emf_id}</td>
                      <td className="num nowrap">
                        <strong>{formaterFcfa(o.montant)}</strong>
                      </td>
                      <td>
                        <span className={`pastille ${CLASSES_OPERATION[o.statut]}`}>{LIBELLES_STATUT_OPERATION[o.statut]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Contenu>
    </Section>
  );
}

export function DernieresReclamations({ reclamations }: { reclamations: Reclamation[] }) {
  const liste = [...reclamations].sort((a, b) => (b.created_at?.toMillis() ?? 0) - (a.created_at?.toMillis() ?? 0)).slice(0, 5);
  return (
    <Section titre="Dernières réclamations" lien={{ vers: '/admin/reclamations', texte: 'Tout voir' }}>
      {liste.length === 0 ? (
        <EtatVide icone="message" titre="Aucune réclamation." />
      ) : (
        <ul className="classement">
          {liste.map((r) => (
            <li key={r.id}>
              <Avatar nom={r.client_nom} />
              <div>
                <Link to={`/admin/reclamations/${r.id}`}>{r.objet}</Link>
                <div className="doux">{r.client_nom}</div>
              </div>
              <span className="pastille pastille-neutre">{LIBELLES_STATUT[r.statut]}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function MeilleursAmbassadeurs({ jour }: { jour: string }) {
  const source = useSource(parrainage, jour);
  return (
    <Section titre="Meilleurs ambassadeurs" sousTitre="Clients parrainés à l’identité vérifiée, tous EMF" lien={{ vers: '/admin/commercial', texte: 'Tout voir' }}>
      <Contenu source={source}>
        {(liste) =>
          liste.length === 0 ? (
            <EtatVide icone="users" titre="Aucun ambassadeur actif." />
          ) : (
            <ol className="classement">
              {liste.slice(0, 5).map(({ a, s }, i) => (
                <li key={a.code}>
                  <span className="classement-rang">{i + 1}</span>
                  <div>
                    <strong>
                      {a.prenoms} {a.nom}
                    </strong>
                    <div className="doux">{s.inscrits} inscrit(s)</div>
                  </div>
                  <span className="pastille pastille-compte">{s.verifies} vérifié(s)</span>
                </li>
              ))}
            </ol>
          )
        }
      </Contenu>
    </Section>
  );
}
