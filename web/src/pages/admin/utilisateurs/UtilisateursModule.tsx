import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../../../components/Avatar';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { BarreFiltres, SelectFiltre } from '../../../components/Filtres';
import { enOptions } from '../../../components/filtresOutils';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../components/usePagination';
import { LIBELLES_STATUT_CLIENT, type StatutClient } from '../../../services/clients';
import { listerEmf, type Emf } from '../../../services/emf';
import { listerUtilisateurs } from '../../../services/utilisateurs';
import {
  SANS_ETABLISSEMENT,
  chiffresUtilisateurs,
  filtrerUtilisateurs,
  nomAffiche,
  trierUtilisateurs,
  type LigneUtilisateur,
} from '../../../services/utilisateursFiltres';

const dateFr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

const CLASSE_STATUT: Record<string, string> = {
  ACTIF: 'pastille-ok',
  EN_INSCRIPTION: 'pastille-info',
  BLOQUE: 'pastille-erreur',
  SUSPENDU: 'pastille-avert',
  CLOTURE: 'pastille-off',
};

/** « Clôturé » côté EMF ; ici on précise que c'est le client qui a supprimé son compte. */
function libelleStatut(u: LigneUtilisateur) {
  if (u.statut === 'CLOTURE' && u.supprime_le) return 'Compte supprimé';
  return LIBELLES_STATUT_CLIENT[u.statut as StatutClient] ?? u.statut;
}

/**
 * Comptes utilisateurs : toutes les personnes inscrites à l'application, avec leur établissement.
 * Lecture seule : les décisions sur un client (identité, compte, blocage) relèvent de son EMF.
 */
export function UtilisateursModule() {
  const [lignes, setLignes] = useState<LigneUtilisateur[] | null>(null);
  const [emfs, setEmfs] = useState<Emf[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [statut, setStatut] = useState('');
  const [emf, setEmf] = useState('');
  const [niveau, setNiveau] = useState('');
  const [ouvert, setOuvert] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([listerUtilisateurs(), listerEmf()])
      .then(([u, e]) => {
        setLignes(trierUtilisateurs(u));
        setEmfs(e);
      })
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger les comptes utilisateurs.');
      });
  }, []);

  const nomsEmf = useMemo(() => Object.fromEntries(emfs.map((e) => [e.code, e.sigle || e.raison_sociale])), [emfs]);
  const chiffres = useMemo(() => chiffresUtilisateurs(lignes ?? []), [lignes]);
  const affichees = useMemo(() => filtrerUtilisateurs(lignes ?? [], { recherche, statut, emf, niveau }), [lignes, recherche, statut, emf, niveau]);
  const pagination = usePagination(affichees, 15);
  const optionsEmf = [
    ...emfs.map((e) => ({ valeur: e.code, libelle: `${e.sigle || e.raison_sociale} (${chiffres.parEmf[e.code] ?? 0})` })),
    { valeur: SANS_ETABLISSEMENT, libelle: `Sans établissement (${chiffres.sansEtablissement})` },
  ];
  const actif = recherche !== '' || statut !== '' || emf !== '' || niveau !== '';

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Comptes utilisateurs</h1>
          <p className="sous-titre">
            Toutes les personnes inscrites à l’application et l’établissement qu’elles ont choisi. Les décisions sur un client (identité,
            compte d’épargne, blocage) restent à son établissement, dans son portail « Clients et KYC ».
          </p>
        </div>
      </div>
      {erreur && <p className="alerte alerte-erreur">{erreur}</p>}

      <div className="grille-indicateurs">
        <CarteIndicateur titre="Inscrits" icone="users" valeur={chiffres.total} meta="comptes créés dans l’application" />
        <CarteIndicateur titre="Identité vérifiée" icone="shield" valeur={chiffres.verifies} meta="niveau 2 ou plus" />
        <CarteIndicateur titre="En inscription" icone="activity" valeur={chiffres.enInscription} meta="identité pas encore vérifiée" />
        <CarteIndicateur titre="Sans établissement" icone="layers" valeur={chiffres.sansEtablissement} meta="n’ont pas encore choisi d’EMF" />
        <CarteIndicateur titre="Supprimés" icone="ban" valeur={chiffres.supprimes} meta="comptes clôturés" />
      </div>

      <BarreFiltres
        recherche={recherche}
        onRecherche={setRecherche}
        indice="Nom, téléphone, e-mail, n° de compte…"
        actif={actif}
        onReinitialiser={() => {
          setRecherche('');
          setStatut('');
          setEmf('');
          setNiveau('');
        }}
      >
        <SelectFiltre libelle="Établissement" tous="Tous les établissements" options={optionsEmf} valeur={emf} onChange={setEmf} />
        <SelectFiltre libelle="Statut" tous="Tous les statuts" options={enOptions(LIBELLES_STATUT_CLIENT)} valeur={statut} onChange={setStatut} />
        <SelectFiltre libelle="Niveau d’identité" tous="Tous les niveaux" options={enOptions({ 1: 'Niveau 1', 2: 'Niveau 2', 3: 'Niveau 3' })} valeur={niveau} onChange={setNiveau} />
      </BarreFiltres>

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Utilisateur</th>
              <th>Établissement</th>
              <th>Identité</th>
              <th>Connexion</th>
              <th>Inscrit le</th>
              <th>Statut</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {pagination.visibles.map((u) => (
              <LigneCompte key={u.uid} u={u} emf={u.emf_id ? (nomsEmf[u.emf_id] ?? u.emf_id) : null} ouvert={ouvert === u.uid} onBasculer={() => setOuvert(ouvert === u.uid ? null : u.uid)} />
            ))}
            {lignes && lignes.length > 0 && affichees.length === 0 && (
              <tr>
                <td colSpan={7} className="vide">
                  <EtatVide icone="search" titre="Aucun compte ne correspond aux filtres." />
                </td>
              </tr>
            )}
            {lignes && lignes.length === 0 && (
              <tr>
                <td colSpan={7} className="vide">
                  <EtatVide icone="users" titre="Aucun utilisateur inscrit.">
                    Les comptes apparaissent ici dès qu’une personne s’inscrit dans l’application.
                  </EtatVide>
                </td>
              </tr>
            )}
            {!lignes && !erreur && (
              <tr>
                <td colSpan={7} className="vide">
                  <Chargement />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pagination} />
    </section>
  );
}

function LigneCompte({ u, emf, ouvert, onBasculer }: { u: LigneUtilisateur; emf: string | null; ouvert: boolean; onBasculer: () => void }) {
  const nom = nomAffiche(u);
  return (
    <>
      <tr className={u.statut === 'CLOTURE' ? 'ligne-inactive' : ''}>
        <td>
          <div className="cellule-personne">
            <Avatar nom={nom} />
            <div>
              <strong>{nom}</strong>
              <div className="doux">{u.telephone || '—'}</div>
            </div>
          </div>
        </td>
        <td>{emf ?? <span className="doux">Pas encore choisi</span>}</td>
        <td>
          <span className={`pastille niveau-${u.niveau_kyc}`}>Niveau {u.niveau_kyc}</span>
        </td>
        <td>{u.fournisseur === 'GOOGLE' ? 'Google' : u.fournisseur === 'TELEPHONE' ? 'Téléphone' : '—'}</td>
        <td className="nowrap">{dateFr(u.inscrit_le)}</td>
        <td>
          <span className={`pastille ${CLASSE_STATUT[u.statut] ?? 'pastille-info'}`}>{libelleStatut(u)}</span>
        </td>
        <td className="actions-ligne">
          <button type="button" className="btn btn-secondaire" aria-expanded={ouvert} onClick={onBasculer}>
            {ouvert ? 'Fermer' : 'Détails'}
          </button>
        </td>
      </tr>
      {ouvert && (
        <tr className="ligne-details">
          <td colSpan={7}>
            <dl className="details">
              <dt>E-mail</dt>
              <dd>{u.email ?? '—'}</dd>
              <dt>Ville</dt>
              <dd>{u.ville ?? '—'}</dd>
              <dt>Numéro confirmé par l’EMF</dt>
              <dd>{u.telephone_confirme ? 'Oui' : 'Pas encore'}</dd>
              <dt>Compte d’épargne</dt>
              <dd>{u.compte_numero ? <code>{u.compte_numero}</code> : 'Pas encore ouvert'}</dd>
              <dt>Code de parrainage</dt>
              <dd>{u.parrainage ? <code className="code-parrainage">{u.parrainage}</code> : 'Venu sans parrain'}</dd>
              {u.supprime_le && (
                <>
                  <dt>Compte supprimé le</dt>
                  <dd>{dateFr(u.supprime_le)} (à la demande du client ; données conservées pour l’établissement)</dd>
                </>
              )}
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}
