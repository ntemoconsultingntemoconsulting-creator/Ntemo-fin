import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { ROLE_LIBELLES, ROLES, type Role } from '../../auth/roles';
import { CarteIndicateur } from '../../components/CarteIndicateur';
import { Champ, ChampSelect } from '../../components/Champ';
import { CarteEdition, texteOuNull } from '../../components/Edition';
import { MessageModule } from '../../components/Onglets';
import { UiIcon } from '../../components/UiIcon';
import { formaterDateHeure } from '../../lib/format';
import { listerEmf, type Emf } from '../../services/emf';
import {
  creerMembrePersonnel,
  desactiverMembrePersonnel,
  genererLienMotDePasse,
  listerPersonnel,
  messageErreurPersonnel,
  modifierMembrePersonnel,
  reactiverMembrePersonnel,
  type MembrePersonnel,
  type OrganisationPersonnel,
} from '../../services/personnel';
import { useMessage } from './plateforme/usePlateforme';
import { Chargement, EtatVide } from '../../components/EtatVide';
import { BoutonIcone } from '../../components/BoutonIcone';
import { Pagination } from '../../components/Pagination';
import { usePagination } from '../../components/usePagination';
import { BarreFiltres, SelectFiltre } from '../../components/Filtres';
import { enOptions } from '../../components/filtresOutils';
import { Avatar } from '../../components/Avatar';

const LIBELLES_ORGANISATION: Record<OrganisationPersonnel, string> = { NTEMO: 'NTÊMO', EMF: 'EMF', EXTERNE: 'Externe (audit)' };
const CLASSES_STATUT = { ACTIF: 'pastille-ok', INVITE: 'pastille-info', DESACTIVE: 'pastille-off' } as const;
const LIBELLES_STATUT = { ACTIF: 'Actif', INVITE: 'Invité', DESACTIVE: 'Désactivé' } as const;

const ROLES_PAR_ORGANISATION: Record<OrganisationPersonnel, readonly Role[]> = {
  NTEMO: [ROLES.SUPER_ADMIN, ROLES.ADMIN_NTEMO, ROLES.SUPPORT_NTEMO, ROLES.COMMERCIAL_NTEMO],
  EMF: [ROLES.GESTIONNAIRE_EMF, ROLES.VALIDEUR_EMF, ROLES.CONFORMITE_EMF],
  EXTERNE: [ROLES.AUDITEUR],
};

type FiltreOrganisation = 'TOUS' | OrganisationPersonnel;
type EditionPersonnel =
  | { mode: 'creer' }
  | { mode: 'modifier'; membre: MembrePersonnel }
  | { mode: 'reactiver'; membre: MembrePersonnel };

export function PersonnelPage() {
  const { session } = useAuth();
  const monUid = session?.utilisateur.uid ?? '';
  const { message, signaler, effacer } = useMessage();

  const [membres, setMembres] = useState<MembrePersonnel[]>([]);
  const [emfs, setEmfs] = useState<Emf[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [recherche, setRecherche] = useState(params.get('recherche') ?? '');
  const [organisation, setOrganisation] = useState<FiltreOrganisation>('TOUS');
  const [role, setRole] = useState('');
  const [voirDesactives, setVoirDesactives] = useState(false);

  const [edition, setEdition] = useState<EditionPersonnel | null>(null);
  const [lienGenere, setLienGenere] = useState<{ email: string; lien: string } | null>(null);
  const [aDesactiver, setADesactiver] = useState<MembrePersonnel | null>(null);
  const [actionEnCours, setActionEnCours] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const recharger = useCallback(() => {
    setChargement(true);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    let actif = true;
    Promise.all([listerPersonnel(), listerEmf()])
      .then(([liste, listeEmf]) => {
        if (!actif) return;
        setMembres(liste);
        setEmfs(listeEmf.filter((e) => e.statut !== 'RESILIE'));
        setErreur(null);
      })
      .catch((e) => {
        console.error(e);
        if (actif) setErreur('Impossible de charger le personnel. Vérifiez vos droits ou votre connexion.');
      })
      .finally(() => {
        if (actif) setChargement(false);
      });
    return () => {
      actif = false;
    };
  }, [version]);

  const nomsEmf = useMemo(() => Object.fromEntries(emfs.map((e) => [e.code, e.sigle])), [emfs]);

  const filtres = useMemo(() => {
    const r = recherche.trim().toLowerCase();
    return membres.filter(
      (m) =>
        (voirDesactives || m.statut !== 'DESACTIVE') &&
        (organisation === 'TOUS' || m.organisation === organisation) &&
        (!role || m.roles.some((x) => x === role)) &&
        (!r || [m.nom, m.prenoms, m.email, m.emf_id, m.emf_id ? nomsEmf[m.emf_id] : undefined].some((v) => v?.toLowerCase().includes(r))),
    );
  }, [membres, recherche, organisation, role, voirDesactives, nomsEmf]);
  const pagination = usePagination(filtres);

  const actifs = membres.filter((m) => m.statut === 'ACTIF').length;
  const invites = membres.filter((m) => m.statut === 'INVITE').length;
  const ntemo = membres.filter((m) => m.organisation === 'NTEMO' && m.statut !== 'DESACTIVE').length;

  async function demanderLien(m: MembrePersonnel) {
    effacer();
    setActionEnCours(m.uid);
    try {
      const { lienMotDePasse } = await genererLienMotDePasse(m.uid);
      setLienGenere({ email: m.email, lien: lienMotDePasse });
      signaler('ok', `Lien de mot de passe généré pour ${m.email}.`);
    } catch (e) {
      signaler('erreur', messageErreurPersonnel(e));
    } finally {
      setActionEnCours(null);
    }
  }

  async function confirmerDesactivation() {
    if (!aDesactiver) return;
    setActionEnCours(aDesactiver.uid);
    try {
      await desactiverMembrePersonnel(aDesactiver.uid);
      signaler('ok', `Le compte de ${aDesactiver.email} a été désactivé et ses sessions ont été révoquées.`);
      setADesactiver(null);
      recharger();
    } catch (e) {
      signaler('erreur', messageErreurPersonnel(e));
    } finally {
      setActionEnCours(null);
    }
  }

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Personnel et rôles</h1>
          <p className="sous-titre">
            Comptes d’accès aux interfaces web : NTÊMO, EMF partenaires et auditeurs.
          </p>
        </div>
        {!edition && (
          <button
            type="button"
            className="btn btn-primaire"
            onClick={() => {
              effacer();
              setLienGenere(null);
              setEdition({ mode: 'creer' });
            }}
          >
            + Nouveau membre
          </button>
        )}
      </div>

      <MessageModule message={message} />

      {lienGenere && (
        <div className="carte carte-info" role="status">
          <div className="entete-carte">
            <p className="titre-avec-icone" style={{ margin: 0 }}>
              <UiIcon nom="info" taille={22} />
              <span>
                Lien pour que <strong>{lienGenere.email}</strong> définisse son mot de passe (à transmettre de façon sûre) :
              </span>
            </p>
            <button type="button" className="btn-lien" onClick={() => setLienGenere(null)}>
              Fermer
            </button>
          </div>
          <pre style={{ wordBreak: 'break-all', whiteSpace: 'pre-wrap' }}>{lienGenere.lien}</pre>
          <button
            type="button"
            className="btn btn-secondaire"
            onClick={() => void navigator.clipboard?.writeText(lienGenere.lien)}
          >
            Copier le lien
          </button>
        </div>
      )}

      <div className="grille-indicateurs grille-indicateurs-larges">
        <CarteIndicateur titre="Comptes actifs" icone="users" valeur={actifs} meta={`sur ${membres.length} compte(s) enregistré(s)`} />
        <CarteIndicateur titre="Équipe NTÊMO" icone="shield" valeur={ntemo} meta="administrateurs et support" />
        <CarteIndicateur titre="Invitations en attente" icone="clock" valeur={invites} meta="première connexion attendue" />
      </div>

      {edition && (
        <FormulairePersonnel
          edition={edition}
          emfs={emfs}
          monUid={monUid}
          onAnnuler={() => setEdition(null)}
          onReussite={(msg, lien) => {
            signaler('ok', msg);
            if (lien) setLienGenere(lien);
            recharger();
          }}
          onErreur={(msg) => signaler('erreur', msg)}
        />
      )}

      <BarreFiltres
        recherche={recherche}
        onRecherche={setRecherche}
        indice="Rechercher un nom, un e-mail, un EMF…"
        actif={recherche !== '' || organisation !== 'TOUS' || role !== '' || voirDesactives}
        onReinitialiser={() => {
          setRecherche('');
          setOrganisation('TOUS');
          setRole('');
          setVoirDesactives(false);
        }}
      >
        <select
          aria-label="Organisation"
          value={organisation}
          onChange={(e) => setOrganisation(e.target.value as FiltreOrganisation)}
        >
          <option value="TOUS">Toutes les organisations</option>
          <option value="NTEMO">NTÊMO</option>
          <option value="EMF">EMF</option>
          <option value="EXTERNE">Externe (audit)</option>
        </select>
        <SelectFiltre libelle="Rôle" tous="Tous les rôles" options={enOptions(ROLE_LIBELLES)} valeur={role} onChange={setRole} />
        <label className="case">
          <input type="checkbox" checked={voirDesactives} onChange={(e) => setVoirDesactives(e.target.checked)} />
          Afficher les désactivés
        </label>
      </BarreFiltres>

      {erreur && <p className="alerte alerte-erreur" role="alert">{erreur}</p>}

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Organisation</th>
              <th>Rôles</th>
              <th>Statut</th>
              <th>Dernière modification</th>
              <th className="actions-ligne">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pagination.visibles.map((m) => {
              const estMoi = m.uid === monUid;
              const enCours = actionEnCours === m.uid;
              return (
                <tr key={m.uid} className={m.statut === 'DESACTIVE' ? 'ligne-inactive' : ''}>
                  <td>
                  <div className="cellule-personne">
                    <Avatar nom={[m.prenoms, m.nom].filter(Boolean).join(' ') || m.email} />
                    <div>
                    <strong>{[m.prenoms, m.nom].filter(Boolean).join(' ') || '—'}</strong>
                    {estMoi && <span className="doux"> (vous)</span>}
                    <div className="doux">{m.email}</div>
                    {m.fonction && <div className="doux">{m.fonction}</div>}
                    </div>
                  </div>
                </td>
                  <td>
                    {LIBELLES_ORGANISATION[m.organisation] ?? m.organisation}
                    {m.emf_id && <div className="doux">{nomsEmf[m.emf_id] ? `${nomsEmf[m.emf_id]} (${m.emf_id})` : m.emf_id}</div>}
                  </td>
                  <td>
                    <div className="pastilles">
                      {m.roles.map((r) => (
                        <span key={r} className="pastille">{ROLE_LIBELLES[r]}</span>
                      ))}
                      {m.roles.length === 0 && <span className="doux">Aucun</span>}
                    </div>
                  </td>
                  <td>
                    <span className={`pastille ${CLASSES_STATUT[m.statut] ?? ''}`}>
                      {LIBELLES_STATUT[m.statut] ?? m.statut}
                    </span>
                  </td>
                  <td className="nowrap">{formaterDateHeure(m.updated_at)}</td>
                  <td className="actions-ligne">
                    <div className="entete-actions" style={{ justifyContent: 'flex-end' }}>
                      {m.statut !== 'DESACTIVE' ? (
                        <>
                          <BoutonIcone icone="edit" libelle="Modifier"
                            disabled={enCours}
                            onClick={() => {
                              effacer();
                              setEdition({ mode: 'modifier', membre: m });
                            }} />
                          <BoutonIcone icone="key" libelle="Lien mot de passe"
                            disabled={enCours}
                            onClick={() => void demanderLien(m)} />
                          {!estMoi && (
                            <BoutonIcone icone="ban" libelle="Désactiver" ton="danger"
                              disabled={enCours}
                              onClick={() => {
                                effacer();
                                setADesactiver(m);
                              }} />
                          )}
                        </>
                      ) : (
                        <BoutonIcone icone="check" libelle="Réactiver" ton="succes"
                          disabled={enCours}
                          onClick={() => {
                            effacer();
                            setEdition({ mode: 'reactiver', membre: m });
                          }} />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!chargement && filtres.length === 0 && !erreur && (
              <tr>
                <td colSpan={6} className="vide">
                  <EtatVide icone="search" titre="Aucun membre ne correspond." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pagination} />
      {chargement && <Chargement />}

      {aDesactiver && (
        <div className="modale-voile" role="presentation" onClick={() => !actionEnCours && setADesactiver(null)}>
          <div
            className="modale carte"
            role="dialog"
            aria-modal="true"
            aria-labelledby="titre-desactiver-personnel"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="titre-desactiver-personnel">Désactiver ce compte ?</h2>
            <p className="doux">
              <strong>{[aDesactiver.prenoms, aDesactiver.nom].filter(Boolean).join(' ') || aDesactiver.email}</strong> ({aDesactiver.email}) ne
              pourra plus se connecter et ses sessions en cours seront immédiatement révoquées.
            </p>
            <div className="modale-actions">
              <button type="button" className="btn btn-secondaire" disabled={!!actionEnCours} onClick={() => setADesactiver(null)}>
                Annuler
              </button>
              <button type="button" className="btn btn-danger" disabled={!!actionEnCours} onClick={() => void confirmerDesactivation()}>
                {actionEnCours ? 'Désactivation…' : 'Désactiver le compte'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const EMAIL_VALIDE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function FormulairePersonnel({
  edition,
  emfs,
  monUid,
  onAnnuler,
  onReussite,
  onErreur,
}: {
  edition: EditionPersonnel;
  emfs: Emf[];
  monUid: string;
  onAnnuler: () => void;
  onReussite: (message: string, lien?: { email: string; lien: string }) => void;
  onErreur: (message: string) => void;
}) {
  const initial = edition.mode === 'creer' ? null : edition.membre;
  const estMoi = initial?.uid === monUid;

  const orgInitiale: OrganisationPersonnel = initial?.organisation ?? 'NTEMO';
  const [email, setEmail] = useState(initial?.email ?? '');
  const [prenoms, setPrenoms] = useState(initial?.prenoms ?? '');
  const [nom, setNom] = useState(initial?.nom ?? '');
  const [fonction, setFonction] = useState(initial?.fonction ?? '');
  const [org, setOrg] = useState<OrganisationPersonnel>(orgInitiale);
  const [emfId, setEmfId] = useState(initial?.emf_id ?? emfs[0]?.code ?? '');
  const [roles, setRoles] = useState<Role[]>(initial?.roles.length ? initial.roles : [ROLES_PAR_ORGANISATION[orgInitiale][0]]);
  const [tentative, setTentative] = useState(false);

  const rolesDisponibles = ROLES_PAR_ORGANISATION[org];
  const libellesEmf = useMemo(() => Object.fromEntries(emfs.map((e) => [e.code, `${e.sigle} (${e.code})`])), [emfs]);
  const codesEmf = useMemo(() => emfs.map((e) => e.code), [emfs]);

  function changerOrganisation(nouvelle: OrganisationPersonnel) {
    setOrg(nouvelle);
    if (nouvelle === 'EXTERNE') setRoles([ROLES.AUDITEUR]);
    else if (nouvelle === 'EMF') {
      setRoles([ROLES.GESTIONNAIRE_EMF]);
      if (!emfId && emfs[0]) setEmfId(emfs[0].code);
    } else {
      setRoles(estMoi ? [ROLES.SUPER_ADMIN] : [ROLES.ADMIN_NTEMO]);
    }
  }

  function basculerRole(r: Role) {
    if (estMoi && r === ROLES.SUPER_ADMIN && roles.includes(r)) return;
    setRoles((courant) => (courant.includes(r) ? courant.filter((x) => x !== r) : [...courant, r]));
  }

  const errEmail = edition.mode === 'creer' && !EMAIL_VALIDE.test(email.trim()) ? 'Adresse e-mail invalide.' : undefined;
  const errPrenoms = edition.mode !== 'reactiver' && !prenoms.trim() ? 'Prénoms obligatoires.' : undefined;
  const errNom = edition.mode !== 'reactiver' && !nom.trim() ? 'Nom obligatoire.' : undefined;
  const errEmf = org === 'EMF' && !emfId ? 'Sélectionnez un EMF partenaire.' : undefined;
  const errRoles = roles.length === 0 ? 'Sélectionnez au moins un rôle.' : undefined;

  const titre =
    edition.mode === 'creer'
      ? 'Nouveau membre du personnel'
      : edition.mode === 'reactiver'
        ? `Réactiver ${initial?.email}`
        : `Modifier ${[initial?.prenoms, initial?.nom].filter(Boolean).join(' ') || initial?.email}`;

  async function valider(): Promise<boolean> {
    setTentative(true);
    if (errEmail || errPrenoms || errNom || errEmf || errRoles) return false;
    try {
      if (edition.mode === 'creer') {
        const res = await creerMembrePersonnel({
          email: email.trim().toLowerCase(),
          prenoms: prenoms.trim(),
          nom: nom.trim(),
          fonction: texteOuNull(fonction),
          roles,
          emf_id: org === 'EMF' ? emfId : null,
        });
        onReussite(
          `Compte créé pour ${email.trim().toLowerCase()}.`,
          res.lienMotDePasse ? { email: email.trim().toLowerCase(), lien: res.lienMotDePasse } : undefined,
        );
      } else if (edition.mode === 'modifier') {
        await modifierMembrePersonnel({
          uid: edition.membre.uid,
          prenoms: prenoms.trim(),
          nom: nom.trim(),
          fonction: texteOuNull(fonction),
          roles,
          emf_id: org === 'EMF' ? emfId : null,
        });
        onReussite(`Fiche et rôles mis à jour pour ${edition.membre.email}.`);
      } else {
        await reactiverMembrePersonnel({
          uid: edition.membre.uid,
          roles,
          emf_id: org === 'EMF' ? emfId : null,
        });
        onReussite(`Le compte de ${edition.membre.email} a été réactivé.`);
      }
      return true;
    } catch (e) {
      onErreur(messageErreurPersonnel(e));
      return false;
    }
  }

  return (
    <CarteEdition titre={titre} onAnnuler={onAnnuler} onValider={valider}>
      {edition.mode !== 'reactiver' && (
        <div className="grille-champs">
          {edition.mode === 'creer' && (
            <Champ
              libelle="Adresse e-mail"
              type="email"
              valeur={email}
              onChange={setEmail}
              required
              erreur={tentative ? errEmail : undefined}
            />
          )}
          <Champ
            libelle="Prénoms"
            valeur={prenoms}
            onChange={setPrenoms}
            required
            erreur={tentative ? errPrenoms : undefined}
          />
          <Champ
            libelle="Nom"
            valeur={nom}
            onChange={setNom}
            required
            erreur={tentative ? errNom : undefined}
          />
          <Champ libelle="Fonction" valeur={fonction} onChange={setFonction} aide="Optionnel (ex. Responsable support)." />
        </div>
      )}

      <div className="grille-champs" style={{ marginTop: '0.5rem' }}>
        <ChampSelect
          libelle="Organisation"
          valeur={org}
          options={['NTEMO', 'EMF', 'EXTERNE'] as const}
          libelles={LIBELLES_ORGANISATION}
          onChange={changerOrganisation}
          disabled={estMoi}
          aide={estMoi ? 'Vous ne pouvez pas changer votre propre organisation.' : 'Cloisonnement strict entre NTÊMO, EMF et Auditeur.'}
        />
        {org === 'EMF' && (
          codesEmf.length > 0 ? (
            <ChampSelect
              libelle="EMF partenaire"
              valeur={emfId}
              options={codesEmf}
              libelles={libellesEmf}
              onChange={setEmfId}
            />
          ) : (
            <p className="alerte alerte-erreur">Aucun EMF actif ou en intégration disponible.</p>
          )
        )}
      </div>

      <div className="champ" style={{ marginTop: '0.5rem' }}>
        <label>Rôles attribués *</label>
        <div className="entete-actions" style={{ marginTop: '0.25rem' }}>
          {rolesDisponibles.map((r) => {
            const coche = roles.includes(r);
            const verrouille = estMoi && r === ROLES.SUPER_ADMIN;
            return (
              <label key={r} className="case">
                <input
                  type="checkbox"
                  checked={coche}
                  disabled={verrouille}
                  onChange={() => basculerRole(r)}
                />
                <span>
                  {ROLE_LIBELLES[r]}
                  {verrouille && ' (obligatoire sur votre compte)'}
                </span>
              </label>
            );
          })}
        </div>
        {tentative && (errRoles || errEmf) && <span className="champ-message erreur">{errRoles ?? errEmf}</span>}
      </div>
    </CarteEdition>
  );
}
