import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { aUnRole, ROLES } from '../../../auth/roles';
import { ChampRecherche } from '../../../components/CarteIndicateur';
import { Champ, ChampCase, ChampSelect } from '../../../components/Champ';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { formaterDateHeure, formaterFcfa } from '../../../lib/format';
import {
  LIBELLES_STATUT_CLIENT,
  LIBELLES_STATUT_DOSSIER,
  MOTIFS_COMPLEMENT,
  MOTIFS_REFUS,
  TYPES_DOCUMENT_KYC,
  TYPES_PIECE,
  clientsDeLEmf,
  deciderDossier,
  dossiersATraiter,
  dossiersDuClient,
  lireClient,
  lireDossier,
  lignesVerification,
  suivreVerification,
  urlDocument,
  type Client,
  type DossierKyc,
  type EtatLigne,
  type StatutDossier,
  type VerificationKyc,
} from '../../../services/clients';
import { cribler, type Correspondance } from '../../../services/criblage';
import { aDebloquer, debloquerClient, lireBlocages, type EtatBlocages } from '../../../services/deblocage';
import { messageErreurRegistre } from '../../../services/registre';
import { DESCRIPTION_NIVEAUX, lirePlafonds, messageErreurEcriture, type NiveauKyc, type PlafondsKyc } from '../../../services/emf';
import { age, blocagesValidation, dureeAttente, etatPiece, MAJORITE } from '../../../services/kycControles';
import { listerEntrees, type EntreeSurveillance } from '../../../services/listesSurveillance';
import { aujourdhui } from '../../../services/referentielEmf';
import { useMessage } from '../../admin/plateforme/usePlateforme';
import { Chargement } from '../../../components/EtatVide';

const dateFr = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '—');
const nomComplet = (c: Pick<Client, 'prenoms' | 'nom'>) => `${c.prenoms} ${c.nom}`;

/** Peut décider d'un dossier de ce niveau : niveau 3 réservé à la conformité (firestore.rules). */
function usePeutDecider() {
  const { session } = useAuth();
  return (niveau: number) =>
    !!session &&
    (niveau >= 3 ? aUnRole(session.roles, [ROLES.CONFORMITE_EMF]) : aUnRole(session.roles, [ROLES.GESTIONNAIRE_EMF, ROLES.CONFORMITE_EMF]));
}

/** Module « Clients et KYC » du portail EMF : /emf/clients, /emf/clients/dossier/:id, /emf/clients/:uid */
export function ClientsModule() {
  return (
    <Routes>
      <Route index element={<Accueil />} />
      <Route path="dossier/:id" element={<ExamenDossier />} />
      <Route path=":uid" element={<FicheClient />} />
    </Routes>
  );
}

const CLASSES_STATUT_DOSSIER: Record<StatutDossier, string> = {
  SOUMIS: 'pastille-avert',
  VALIDE: 'pastille-ok',
  REFUSE: 'pastille-off',
  A_COMPLETER: 'pastille-info',
};

function PastilleNiveau({ niveau }: { niveau: number }) {
  return <span className={`pastille niveau-${niveau}`}>Niveau {niveau}</span>;
}

// ---------- Accueil : file d'attente et liste des clients ----------

function Accueil() {
  const { session } = useAuth();
  const location = useLocation();
  const messageRetour = (location.state as { message?: string } | null)?.message;
  const emfId = session?.emfId ?? '';
  const [onglet, setOnglet] = useState<'file' | 'clients'>('file');
  const [file, setFile] = useState<DossierKyc[] | null>(null);
  const [clients, setClients] = useState<Client[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [filtreNiveau, setFiltreNiveau] = useState<'TOUS' | '0' | '1' | '2' | '3'>('TOUS');
  // Heure de référence pour « soumis il y a … », fixée à l'ouverture de l'écran.
  const [maintenant] = useState(() => new Date());

  useEffect(() => {
    Promise.all([dossiersATraiter(emfId), clientsDeLEmf(emfId)])
      .then(([f, c]) => {
        setFile(f);
        setClients(c);
      })
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger les clients.');
      });
  }, [emfId]);

  const parUid = useMemo(() => new Map((clients ?? []).map((c) => [c.uid, c])), [clients]);
  const clientsFiltres = useMemo(() => {
    const r = recherche.trim().toLowerCase();
    return (clients ?? []).filter(
      (c) =>
        (filtreNiveau === 'TOUS' || String(c.niveau_kyc) === filtreNiveau) &&
        (!r || [c.nom, c.prenoms, c.telephone, c.compte_epargne?.numero].some((v) => v?.toLowerCase().includes(r))),
    );
  }, [clients, recherche, filtreNiveau]);

  return (
    <section>
      <h1>Clients et KYC</h1>
      <p className="sous-titre">
        Vérification de l’identité des clients et ouverture de leur compte d’épargne (KYC-05, EMF-02). Vous ne voyez que les
        clients de votre établissement.
      </p>
      {messageRetour && (
        <p className="alerte alerte-succes" role="status">
          {messageRetour}
        </p>
      )}
      {erreur && <p className="alerte alerte-erreur">{erreur}</p>}
      <Onglets
        onglets={[
          { id: 'file', libelle: `Dossiers à traiter${file ? ` (${file.length})` : ''}` },
          { id: 'clients', libelle: `Tous les clients${clients ? ` (${clients.length})` : ''}` },
        ]}
        actif={onglet}
        onChange={setOnglet}
      />

      {onglet === 'file' && (
        <div className="carte carte-tableau">
          <table className="tableau">
            <thead>
              <tr>
                <th>Client</th>
                <th>Demande</th>
                <th>Pièce</th>
                <th>Soumis</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {(file ?? []).map((d) => {
                const c = parUid.get(d.utilisateur_id);
                return (
                  <tr key={d.id}>
                    <td>
                      <strong>{c ? nomComplet(c) : d.utilisateur_id}</strong>
                      <div className="doux">{c?.telephone}</div>
                    </td>
                    <td>
                      <PastilleNiveau niveau={d.niveau_demande} />
                      {d.niveau_demande === 3 && <div className="doux">Conformité</div>}
                    </td>
                    <td>{TYPES_PIECE[d.type_piece] ?? d.type_piece}</td>
                    <td className="nowrap">
                      {d.soumis_le ? `il y a ${dureeAttente(d.soumis_le.toDate(), maintenant)}` : '—'}
                    </td>
                    <td className="actions-ligne">
                      <Link to={`dossier/${d.id}`} className="btn btn-secondaire">
                        Examiner
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {file && file.length === 0 && (
                <tr>
                  <td colSpan={5} className="vide">Aucun dossier en attente. 👍</td>
                </tr>
              )}
              {!file && !erreur && (
                <tr>
                  <td colSpan={5} className="vide"><Chargement /></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {onglet === 'clients' && (
        <>
          <div className="barre-filtres">
            <ChampRecherche
              placeholder="Nom, téléphone, n° de compte…"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
            />
            <select aria-label="Niveau KYC" value={filtreNiveau} onChange={(e) => setFiltreNiveau(e.target.value as typeof filtreNiveau)}>
              <option value="TOUS">Tous les niveaux</option>
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={String(n)}>
                  Niveau {n}
                </option>
              ))}
            </select>
          </div>
          <div className="carte carte-tableau">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Téléphone</th>
                  <th>Niveau</th>
                  <th>Compte d’épargne</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {clientsFiltres.map((c) => (
                  <tr key={c.uid}>
                    <td>
                      <Link to={c.uid}>
                        <strong>{nomComplet(c)}</strong>
                      </Link>
                      <div className="doux">{c.ville ?? ''}</div>
                    </td>
                    <td className="nowrap">{c.telephone}</td>
                    <td>
                      <PastilleNiveau niveau={c.niveau_kyc} />
                    </td>
                    <td>{c.compte_epargne ? <code>{c.compte_epargne.numero}</code> : <span className="doux">Non ouvert</span>}</td>
                    <td>{LIBELLES_STATUT_CLIENT[c.statut] ?? c.statut}</td>
                  </tr>
                ))}
                {clients && clientsFiltres.length === 0 && (
                  <tr>
                    <td colSpan={5} className="vide">Aucun client ne correspond.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

// ---------- Documents du dossier ----------

function Documents({ dossier }: { dossier: DossierKyc }) {
  const [urls, setUrls] = useState<Record<string, string | 'ERREUR'>>({});

  useEffect(() => {
    let actif = true;
    for (const d of dossier.documents) {
      urlDocument(d.chemin)
        .then((u) => actif && setUrls((x) => ({ ...x, [d.chemin]: u })))
        .catch(() => actif && setUrls((x) => ({ ...x, [d.chemin]: 'ERREUR' })));
    }
    return () => {
      actif = false;
    };
  }, [dossier]);

  if (dossier.documents.length === 0) return <p className="alerte alerte-erreur">Aucun document joint au dossier.</p>;
  return (
    <div className="grille-documents">
      {dossier.documents.map((d) => {
        const u = urls[d.chemin];
        return (
          <figure key={d.chemin} className="document-kyc">
            {u === 'ERREUR' ? (
              <div className="document-absent">Document inaccessible</div>
            ) : u ? (
              <a href={u} target="_blank" rel="noreferrer" title="Ouvrir en grand">
                <img src={u} alt={TYPES_DOCUMENT_KYC[d.type]} />
              </a>
            ) : (
              <div className="document-absent">Chargement…</div>
            )}
            <figcaption>{TYPES_DOCUMENT_KYC[d.type] ?? d.type}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

// ---------- Examen d'un dossier ----------

const VERIFICATIONS = [
  'La pièce est lisible, complète et ne semble pas modifiée',
  'Le nom, les prénoms et la date de naissance correspondent à ceux déclarés',
  'Le selfie correspond à la photo de la pièce',
] as const;

/**
 * Contrôle des listes de sanctions et PPE [KYC-06] pendant l'examen du dossier. Le serveur refait ce
 * contrôle à la validation et chaque nuit, et transmet les correspondances au responsable conformité.
 */
const MARQUES_LIGNE: Record<EtatLigne, { classe: string; texte: string }> = {
  ok: { classe: 'pastille-ok', texte: 'Oui' },
  non: { classe: 'pastille-avert', texte: 'Non' },
  sans: { classe: 'pastille-off', texte: 'Sans objet' },
};

/**
 * Lecture automatique des photos : par le téléphone du client au moment de la prise, puis par
 * Cloud Vision sur le serveur. Une aide à l'examen : elle ne remplace pas le regard de l'agent.
 */
function ControlesAutomatiques({ dossierId }: { dossierId: string }) {
  const [v, setV] = useState<VerificationKyc | null | undefined | 'erreur'>(undefined);
  useEffect(() => suivreVerification(dossierId, setV, () => setV('erreur')), [dossierId]);
  const alertes = v && v !== 'erreur' ? v.alertes : [];
  return (
    <div className={`carte ${alertes.length ? 'carte-attention' : ''}`}>
      <h3>Contrôles automatiques</h3>
      {v === undefined && <p className="doux">Chargement…</p>}
      {v === 'erreur' && <p className="texte-erreur">Les contrôles automatiques n’ont pas pu être lus.</p>}
      {v === null && <p className="doux">Dossier envoyé avant la lecture automatique des pièces : aucun contrôle à afficher.</p>}
      {v && v !== 'erreur' && (
        <>
          {v.statut === 'EN_COURS' && <p className="doux">Lecture des photos en cours…</p>}
          {(v.statut === 'INDISPONIBLE' || v.statut === 'ERREUR') && (
            <p className="alerte alerte-avertissement">{v.message ?? 'Lecture automatique indisponible.'} Examinez les photos vous-même.</p>
          )}
          {alertes.length > 0 && (
            <ul className="pile">
              {alertes.map((a) => (
                <li key={a}>
                  <span className="pastille pastille-avert">À vérifier</span> {a}
                </li>
              ))}
            </ul>
          )}
          {v.statut === 'FAIT' && alertes.length === 0 && (
            <p>
              <span className="pastille pastille-ok">Rien à signaler</span>{' '}
              <span className="doux">La pièce a été lue et concorde avec les informations déclarées.</span>
            </p>
          )}
          <table className="tableau tableau-compact">
            <tbody>
              {lignesVerification(v).map((l) => (
                <tr key={l.libelle}>
                  <th scope="row">{l.libelle}</th>
                  <td>
                    <span className={`pastille ${MARQUES_LIGNE[l.etat].classe}`}>{MARQUES_LIGNE[l.etat].texte}</span>
                    {l.detail && <span className="doux"> · {l.detail}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="doux">
            Ces contrôles repèrent les photos qui ne sont pas une pièce d’identité ou qui ne correspondent pas aux informations
            saisies. Ils ne prouvent pas qu’une pièce est authentique et ne comparent pas le selfie à la photo de la pièce :
            c’est à vous de le faire.
          </p>
        </>
      )}
    </div>
  );
}

function ControleListes({ client }: { client: Client }) {
  const [etat, setEtat] = useState<{ total: number; trouvees: (Correspondance & { entree: EntreeSurveillance })[] } | null | 'erreur'>(null);
  useEffect(() => {
    let actif = true;
    listerEntrees()
      .then((entrees) => {
        if (!actif) return;
        const actives = entrees.filter((e) => e.actif);
        const parId = new Map(actives.map((e) => [e.id, e]));
        const trouvees = cribler({ nom: client.nom, prenoms: client.prenoms, date_naissance: client.date_naissance ?? null }, actives).map((c) => ({
          ...c,
          entree: parId.get(c.entree_id)!,
        }));
        setEtat({ total: actives.length, trouvees });
      })
      .catch(() => actif && setEtat('erreur'));
    return () => {
      actif = false;
    };
  }, [client]);

  return (
    <div className={`carte ${etat && etat !== 'erreur' && etat.trouvees.length > 0 ? 'carte-attention' : ''}`}>
      <h3>Listes de sanctions et PPE</h3>
      {etat === null && <p className="doux">Contrôle en cours…</p>}
      {etat === 'erreur' && <p className="texte-erreur">Les listes n’ont pas pu être consultées. Réessayez avant de décider.</p>}
      {etat && etat !== 'erreur' && etat.total === 0 && (
        <p className="alerte alerte-avertissement">Aucune liste n’est encore chargée par NTÊMO : ce contrôle ne peut pas être fait pour le moment.</p>
      )}
      {etat && etat !== 'erreur' && etat.total > 0 && etat.trouvees.length === 0 && (
        <p>
          <span className="pastille pastille-ok">Aucune correspondance</span> <span className="doux">parmi {etat.total} personnes listées.</span>
        </p>
      )}
      {etat && etat !== 'erreur' && etat.trouvees.length > 0 && (
        <>
          <ul className="pile">
            {etat.trouvees.map((c) => (
              <li key={c.entree_id}>
                <span className={`pastille ${c.liste === 'SANCTIONS' ? 'pastille-erreur' : 'pastille-avert'}`}>
                  {c.liste === 'SANCTIONS' ? 'Sanctions' : 'PPE'} · correspondance {c.niveau === 'FORTE' ? 'forte' : 'possible'}
                </span>{' '}
                <strong>{c.nom_liste}</strong>
                <div className="doux">
                  {[
                    c.entree.date_naissance && `né(e) le ${dateFr(c.entree.date_naissance)}`,
                    c.entree.fonction,
                    c.entree.nationalite,
                    `source ${c.entree.source}${c.entree.reference ? `, réf. ${c.entree.reference}` : ''}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </li>
            ))}
          </ul>
          <p className="texte-erreur">
            Comparez avec la pièce présentée. S’il peut s’agir de la même personne, prévenez le responsable conformité de votre établissement avant
            toute décision ; ne dites rien au client. Une alerte lui est de toute façon transmise par le contrôle automatique.
          </p>
        </>
      )}
    </div>
  );
}

function ExamenDossier() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const peutDecider = usePeutDecider();
  const { message, signaler } = useMessage();
  const [dossier, setDossier] = useState<DossierKyc | null | undefined>(undefined);
  const [client, setClient] = useState<Client | null>(null);
  const [plafonds, setPlafonds] = useState<Partial<Record<NiveauKyc, PlafondsKyc>>>({});

  useEffect(() => {
    let actif = true;
    lireDossier(id)
      .then(async (d) => {
        if (!actif) return;
        setDossier(d);
        if (d) {
          const [c, p] = await Promise.all([lireClient(d.utilisateur_id), lirePlafonds(d.emf_id)]);
          if (actif) {
            setClient(c);
            setPlafonds(p);
          }
        }
      })
      .catch((e) => {
        console.error(e);
        if (actif) setDossier(null);
      });
    return () => {
      actif = false;
    };
  }, [id]);

  if (dossier === undefined) return <Chargement />;
  if (!dossier || dossier.emf_id !== session?.emfId) {
    return (
      <section>
        <Link to="../.." relative="path" className="retour">← Clients et KYC</Link>
        <p className="alerte alerte-erreur">Dossier introuvable ou inaccessible.</p>
      </section>
    );
  }

  const jour = aujourdhui();
  const ageClient = age(client?.date_naissance, jour);
  const piece = etatPiece(dossier.date_expiration, jour);
  const blocages = client
    ? blocagesValidation({
        dateNaissance: client.date_naissance,
        dateExpiration: dossier.date_expiration,
        typesDocuments: dossier.documents.map((d) => d.type),
        jour,
      })
    : [];
  const plafondsCible = plafonds[dossier.niveau_demande as NiveauKyc];

  return (
    <section>
      <Link to="../.." relative="path" className="retour">← Clients et KYC</Link>
      <div className="entete-page">
        <div>
          <h1>
            Dossier KYC {client ? `de ${nomComplet(client)}` : ''}{' '}
            <span className={`pastille ${CLASSES_STATUT_DOSSIER[dossier.statut]}`}>{LIBELLES_STATUT_DOSSIER[dossier.statut]}</span>
          </h1>
          <p className="sous-titre">
            Demande de <strong>niveau {dossier.niveau_demande}</strong> ({DESCRIPTION_NIVEAUX[dossier.niveau_demande as NiveauKyc]}) · soumis le{' '}
            {formaterDateHeure(dossier.soumis_le)}
          </p>
        </div>
      </div>
      <MessageModule message={message} />

      <div className="examen">
        <div className="carte">
          <h3>Documents</h3>
          <Documents dossier={dossier} />
          <p className="doux">Cliquez sur une image pour l’ouvrir en grand.</p>
        </div>

        <div className="pile">
          <div className="carte">
            <h3>Comparaison</h3>
            <table className="tableau tableau-compact comparaison">
              <thead>
                <tr>
                  <th />
                  <th>Déclaré par le client</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Nom</th>
                  <td>{client?.nom ?? '—'}</td>
                </tr>
                <tr>
                  <th scope="row">Prénoms</th>
                  <td>{client?.prenoms ?? '—'}</td>
                </tr>
                <tr>
                  <th scope="row">Date de naissance</th>
                  <td>
                    {dateFr(client?.date_naissance)}
                    {ageClient !== null && (
                      <span className={ageClient < MAJORITE ? 'texte-erreur' : 'doux'}> · {ageClient} ans</span>
                    )}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Adresse</th>
                  <td>{[client?.adresse, client?.quartier, client?.ville].filter(Boolean).join(', ') || '—'}</td>
                </tr>
                <tr>
                  <th scope="row">Profession</th>
                  <td>{client?.profession ?? '—'}</td>
                </tr>
                <tr>
                  <th scope="row">Téléphone</th>
                  <td>{client?.telephone ?? '—'}</td>
                </tr>
              </tbody>
            </table>
            <h4>Pièce présentée</h4>
            <dl className="details">
              <dt>Type</dt>
              <dd>{TYPES_PIECE[dossier.type_piece] ?? dossier.type_piece}</dd>
              <dt>Numéro</dt>
              <dd>
                <code>{dossier.numero_piece}</code>
              </dd>
              <dt>Délivrée le</dt>
              <dd>{dateFr(dossier.date_delivrance)}</dd>
              <dt>Expire le</dt>
              <dd>
                {dateFr(dossier.date_expiration)}{' '}
                {piece === 'EXPIREE' && <span className="pastille pastille-off">Expirée</span>}
                {piece === 'EXPIRE_BIENTOT' && <span className="pastille pastille-avert">Expire dans moins de 30 jours</span>}
                {piece === 'VALIDE' && <span className="pastille pastille-ok">Valide</span>}
              </dd>
            </dl>
          </div>

          <ControlesAutomatiques dossierId={dossier.id} />

          {client && <ControleListes client={client} />}

          {plafondsCible && (
            <div className="carte">
              <h3>Ce que le niveau {dossier.niveau_demande} autorisera</h3>
              <dl className="details">
                <dt>Solde maximum</dt>
                <dd>{formaterFcfa(plafondsCible.solde_max)}</dd>
                <dt>Par opération</dt>
                <dd>
                  dépôt {formaterFcfa(plafondsCible.depot_max_operation)}, retrait {formaterFcfa(plafondsCible.retrait_max_operation)}
                </dd>
                <dt>Cumul</dt>
                <dd>
                  {formaterFcfa(plafondsCible.cumul_max_jour)} / jour, {formaterFcfa(plafondsCible.cumul_max_mois)} / mois
                </dd>
              </dl>
            </div>
          )}

          {dossier.statut === 'SOUMIS' && client ? (
            peutDecider(dossier.niveau_demande) ? (
              <Decision
                dossier={dossier}
                client={client}
                blocages={blocages}
                onDecide={async (decision, succes) => {
                  try {
                    await deciderDossier(dossier, client, decision);
                    navigate('../..', { relative: 'path', state: { message: succes } });
                  } catch (e) {
                    signaler('erreur', messageErreurEcriture(e));
                  }
                }}
              />
            ) : (
              <p className="alerte alerte-info">
                {dossier.niveau_demande >= 3
                  ? 'La vérification renforcée (niveau 3) est réservée au responsable conformité.'
                  : 'Vous n’avez pas le droit de décider de ce dossier.'}
              </p>
            )
          ) : (
            <div className="carte">
              <h3>Décision</h3>
              <p>
                <span className={`pastille ${CLASSES_STATUT_DOSSIER[dossier.statut]}`}>{LIBELLES_STATUT_DOSSIER[dossier.statut]}</span> le{' '}
                {formaterDateHeure(dossier.revu_le)}
              </p>
              {dossier.motif && <p>Motif : {dossier.motif}</p>}
              <p className="doux">Une décision est définitive. Le client doit soumettre un nouveau dossier.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Decision({
  dossier,
  client,
  blocages,
  onDecide,
}: {
  dossier: DossierKyc;
  client: Client;
  blocages: { code: string; message: string }[];
  onDecide: (decision: Parameters<typeof deciderDossier>[2], succes: string) => Promise<void>;
}) {
  const [choix, setChoix] = useState<'VALIDE' | 'A_COMPLETER' | 'REFUSE'>(blocages.length ? 'REFUSE' : 'VALIDE');
  const [coches, setCoches] = useState<boolean[]>(VERIFICATIONS.map(() => false));
  // Le numéro n'est plus vérifié par SMS à l'inscription : l'agent le confirme avec le client.
  const [telephoneConfirme, setTelephoneConfirme] = useState(false);
  const [numeroCompte, setNumeroCompte] = useState('');
  const [motif, setMotif] = useState('');
  const [precision, setPrecision] = useState('');
  const [tentative, setTentative] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const ouvrirCompte = !client.compte_epargne;
  const motifs = choix === 'REFUSE' ? MOTIFS_REFUS : MOTIFS_COMPLEMENT;
  const motifFinal = [motif, precision.trim()].filter(Boolean).join(' : ');
  const erreurs: string[] = [];
  if (choix === 'VALIDE') {
    if (blocages.length) erreurs.push('Validation impossible : ' + blocages.map((b) => b.message).join(' '));
    if (!coches.every(Boolean)) erreurs.push('Cochez chacune des vérifications.');
    if (!telephoneConfirme) erreurs.push('Confirmez le numéro de téléphone avec le client avant de valider.');
    if (ouvrirCompte && numeroCompte.trim().length < 3) erreurs.push('Saisissez le numéro du compte d’épargne ouvert pour ce client.');
  } else if (motifFinal.length < 5) {
    erreurs.push('Choisissez un motif : il sera montré au client.');
  }

  async function soumettre() {
    setTentative(true);
    if (erreurs.length) return;
    setEnvoi(true);
    try {
      if (choix === 'VALIDE') {
        await onDecide(
          { type: 'VALIDE', numeroCompte: ouvrirCompte ? numeroCompte : null, telephoneConfirme: true },
          `Dossier validé : ${nomComplet(client)} passe au niveau ${dossier.niveau_demande}${ouvrirCompte ? ` et son compte ${numeroCompte.trim()} est enregistré` : ''}.`,
        );
      } else {
        await onDecide(
          { type: choix, motif: motifFinal },
          choix === 'REFUSE' ? `Dossier de ${nomComplet(client)} refusé.` : `Complément demandé à ${nomComplet(client)}.`,
        );
      }
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="carte carte-decision">
      <h3>Décision</h3>
      {blocages.length > 0 && (
        <div className="alerte alerte-erreur">
          <strong>Ce dossier ne peut pas être validé :</strong>
          <ul>
            {blocages.map((b) => (
              <li key={b.code}>{b.message}</li>
            ))}
          </ul>
        </div>
      )}
      <fieldset disabled={envoi}>
        <div className="choix-statut" role="radiogroup" aria-label="Décision">
          {(
            [
              ['VALIDE', 'Valider'],
              ['A_COMPLETER', 'Demander un complément'],
              ['REFUSE', 'Refuser'],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className={`option-statut ${choix === v ? 'choisie' : ''}`}>
              <input
                type="radio"
                name="decision"
                value={v}
                checked={choix === v}
                onChange={() => {
                  setChoix(v);
                  setMotif('');
                  setTentative(false);
                }}
              />
              {l}
            </label>
          ))}
        </div>

        {choix === 'VALIDE' ? (
          <div className="pile decision-corps">
            <div className="liste-verifications">
              {VERIFICATIONS.map((v, i) => (
                <label key={v} className="case">
                  <input type="checkbox" checked={coches[i]} onChange={(e) => setCoches((c) => c.map((x, j) => (j === i ? e.target.checked : x)))} />
                  {v}
                </label>
              ))}
              <label className="case">
                <input type="checkbox" checked={telephoneConfirme} onChange={(e) => setTelephoneConfirme(e.target.checked)} />
                Le numéro <strong>{client.telephone}</strong> est bien celui du client (confirmé par un appel ou en agence)
              </label>
            </div>
            {ouvrirCompte ? (
              <Champ
                libelle="N° du compte d’épargne ouvert chez l’EMF"
                required
                valeur={numeroCompte}
                onChange={setNumeroCompte}
                aide="Ouvrez le compte dans votre système comptable, puis saisissez son numéro. Il ne pourra plus être modifié (KYC-07)."
                autoComplete="off"
              />
            ) : (
              <p className="doux">
                Compte d’épargne déjà ouvert : <code>{client.compte_epargne?.numero}</code>
              </p>
            )}
          </div>
        ) : (
          <div className="pile decision-corps">
            <ChampSelect
              libelle="Motif (montré au client)"
              valeur={motif}
              options={['', ...motifs]}
              libelles={{ '': '— Choisir —', ...Object.fromEntries(motifs.map((m) => [m, m])) }}
              onChange={setMotif}
            />
            <Champ libelle="Précisions (facultatif)" valeur={precision} onChange={setPrecision} maxLength={300} />
          </div>
        )}

        {tentative && erreurs.length > 0 && (
          <div className="alerte alerte-erreur" role="alert">
            <ul>
              {erreurs.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="actions-formulaire">
          <button type="button" className={`btn ${choix === 'VALIDE' ? 'btn-primaire' : 'btn-danger'}`} onClick={soumettre}>
            {envoi
              ? 'Enregistrement…'
              : choix === 'VALIDE'
                ? 'Valider le dossier'
                : choix === 'REFUSE'
                  ? 'Refuser le dossier'
                  : 'Demander le complément'}
          </button>
        </div>
      </fieldset>
    </div>
  );
}

// ---------- Accès à l'application : blocages et déblocage à l'agence [SEC-04] ----------

const MOTIF_DATE_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const heure = (ms: number) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function AccesApplication({ uid }: { uid: string }) {
  const [etat, setEtat] = useState<EtatBlocages | null | undefined>(undefined);
  const [erreurLecture, setErreurLecture] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [piece, setPiece] = useState('');
  const [naissance, setNaissance] = useState('');
  const [note, setNote] = useState('');
  const [verifie, setVerifie] = useState(false);
  const [tentative, setTentative] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const { message, signaler, effacer } = useMessage();

  useEffect(() => {
    let actif = true;
    lireBlocages(uid)
      .then((e) => actif && setEtat(e))
      .catch((e) => {
        console.error(e);
        if (!actif) return;
        setEtat(null);
        setErreurLecture(messageErreurRegistre(e));
      });
    return () => {
      actif = false;
    };
  }, [uid]);

  const erreurs = {
    piece: piece.replace(/[\s-]/g, '').length < 4 ? 'Numéro de la pièce obligatoire.' : undefined,
    naissance: MOTIF_DATE_ISO.test(naissance) ? undefined : 'Date obligatoire.',
    verifie: verifie ? undefined : 'Confirmation obligatoire.',
  };

  async function debloquer(e: React.FormEvent) {
    e.preventDefault();
    setTentative(true);
    effacer();
    if (erreurs.piece || erreurs.naissance || erreurs.verifie) return;
    setEnvoi(true);
    try {
      setEtat(await debloquerClient({ uid, numero_piece: piece, date_naissance: naissance, note: note.trim() || null }));
      setOuvert(false);
      setPiece('');
      setNaissance('');
      setNote('');
      setVerifie(false);
      setTentative(false);
      signaler('ok', 'Accès débloqué. Le client peut maintenant utiliser « Mot de passe oublié » ou « Code PIN oublié » dans l’application.');
    } catch (err) {
      signaler('erreur', messageErreurRegistre(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="carte acces-application">
      <h3>Accès à l’application</h3>
      <MessageModule message={message} />
      {etat === undefined && <p className="doux">Lecture des blocages…</p>}
      {etat === null && <p className="alerte alerte-erreur">{erreurLecture ?? 'Impossible de lire l’état du compte.'}</p>}
      {etat && (
        <>
          {etat.identite_bloquee ? (
            <p className="alerte alerte-erreur">
              <strong>Accès bloqué.</strong> {etat.maximum} vérifications d’identité ont échoué : le client ne peut plus réinitialiser seul son mot de
              passe ni son code PIN. Débloquez-le ci-dessous, pièce d’identité originale en main.
            </p>
          ) : etat.echecs_identite > 0 ? (
            <p className="alerte alerte-avertissement">
              {etat.echecs_identite} vérification{etat.echecs_identite > 1 ? 's' : ''} d’identité échouée{etat.echecs_identite > 1 ? 's' : ''} sur{' '}
              {etat.maximum} : au {etat.maximum}ᵉ échec, seule l’agence pourra débloquer le client.
            </p>
          ) : null}
          {etat.mot_de_passe_suspendu_jusqu !== null && (
            <p className="alerte alerte-avertissement">
              Connexion suspendue jusqu’à {heure(etat.mot_de_passe_suspendu_jusqu)} après plusieurs mots de passe erronés.
            </p>
          )}
          {etat.pin_bloque && (
            <p className="alerte alerte-info">
              Code PIN bloqué après plusieurs erreurs. Le client le réinitialise lui-même dans l’application (« Code PIN oublié »)
              {etat.identite_bloquee ? ', une fois son accès débloqué.' : '.'}
            </p>
          )}
          {!aDebloquer(etat) && !etat.pin_bloque && <p className="doux">Aucun blocage : le client accède normalement à l’application.</p>}

          {aDebloquer(etat) && !ouvert && (
            <button type="button" className="btn btn-primaire" onClick={() => setOuvert(true)}>
              Débloquer l’accès
            </button>
          )}
          {aDebloquer(etat) && ouvert && (
            <form className="formulaire" onSubmit={debloquer} noValidate>
              <ol className="etapes-deblocage">
                <li>Demandez la pièce d’identité originale du client (pas une copie ni une photo).</li>
                <li>Vérifiez que la photo de la pièce correspond à la personne présente.</li>
                <li>Recopiez le numéro et la date de naissance lus sur la pièce : ils sont comparés au dossier du client.</li>
              </ol>
              <fieldset disabled={envoi}>
                <div className="grille-champs">
                  <Champ
                    libelle="Numéro de la pièce présentée"
                    required
                    valeur={piece}
                    onChange={setPiece}
                    autoComplete="off"
                    erreur={tentative ? erreurs.piece : undefined}
                  />
                  <Champ
                    libelle="Date de naissance (sur la pièce)"
                    required
                    type="date"
                    valeur={naissance}
                    onChange={setNaissance}
                    erreur={tentative ? erreurs.naissance : undefined}
                  />
                  <Champ libelle="Note (facultatif)" valeur={note} onChange={setNote} maxLength={200} placeholder="Ex. : carte d’identité, agence centrale" />
                </div>
                <ChampCase
                  libelle="J’ai vérifié en personne la pièce originale et le visage du client"
                  coche={verifie}
                  onChange={setVerifie}
                  aide={tentative ? erreurs.verifie : undefined}
                />
              </fieldset>
              <p className="doux">
                Le client choisira ensuite lui-même un nouveau mot de passe ou code PIN dans l’application : vous ne les connaîtrez jamais. Ce
                déblocage est inscrit au journal d’audit.
              </p>
              <div className="actions-formulaire">
                <button type="button" className="btn btn-secondaire" disabled={envoi} onClick={() => setOuvert(false)}>
                  Annuler
                </button>
                <button type="submit" className="btn btn-primaire" disabled={envoi}>
                  {envoi ? 'Déblocage…' : 'Débloquer l’accès'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

// ---------- Fiche client ----------

function FicheClient() {
  const { uid = '' } = useParams();
  const { session } = useAuth();
  const [client, setClient] = useState<Client | null | undefined>(undefined);
  const [dossiers, setDossiers] = useState<DossierKyc[]>([]);

  useEffect(() => {
    let actif = true;
    Promise.all([lireClient(uid), dossiersDuClient(session?.emfId ?? '', uid)])
      .then(([c, d]) => {
        if (!actif) return;
        setClient(c);
        setDossiers(d);
      })
      .catch((e) => {
        console.error(e);
        if (actif) setClient(null);
      });
    return () => {
      actif = false;
    };
  }, [uid, session?.emfId]);

  if (client === undefined) return <Chargement />;
  if (!client || client.emf_id !== session?.emfId) {
    return (
      <section>
        <Link to=".." relative="path" className="retour">← Clients et KYC</Link>
        <p className="alerte alerte-erreur">Client introuvable ou inaccessible.</p>
      </section>
    );
  }

  return (
    <section>
      <Link to=".." relative="path" className="retour">← Clients et KYC</Link>
      <div className="entete-page">
        <div>
          <h1>
            {nomComplet(client)} <PastilleNiveau niveau={client.niveau_kyc} />
          </h1>
          <p className="sous-titre">
            {client.telephone} · {LIBELLES_STATUT_CLIENT[client.statut] ?? client.statut}
            {client.created_at && ` · inscrit le ${formaterDateHeure(client.created_at)}`}
          </p>
        </div>
      </div>
      <div className="grille-cartes">
        <div className="carte">
          <h3>Identité</h3>
          <dl className="details">
            <dt>Date de naissance</dt>
            <dd>{dateFr(client.date_naissance)}</dd>
            <dt>Adresse</dt>
            <dd>{[client.adresse, client.quartier, client.ville].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Profession</dt>
            <dd>{client.profession ?? '—'}</dd>
            <dt>E-mail</dt>
            <dd>{client.email ?? '—'}</dd>
          </dl>
        </div>
        <div className="carte">
          <h3>Compte d’épargne</h3>
          {client.compte_epargne ? (
            <dl className="details">
              <dt>N° chez l’EMF</dt>
              <dd>
                <code>{client.compte_epargne.numero}</code>
              </dd>
              <dt>Ouvert le</dt>
              <dd>{formaterDateHeure(client.compte_epargne.ouvert_le)}</dd>
            </dl>
          ) : (
            <p className="doux">Pas encore ouvert : il le sera à la validation du premier dossier KYC.</p>
          )}
        </div>
      </div>
      <AccesApplication uid={client.uid} />
      <h3>Historique des dossiers KYC</h3>
      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Soumis le</th>
              <th>Niveau demandé</th>
              <th>Pièce</th>
              <th>Décision</th>
              <th>Motif</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {dossiers.map((d) => (
              <tr key={d.id}>
                <td className="nowrap">{formaterDateHeure(d.soumis_le)}</td>
                <td>
                  <PastilleNiveau niveau={d.niveau_demande} />
                </td>
                <td>{TYPES_PIECE[d.type_piece] ?? d.type_piece}</td>
                <td>
                  <span className={`pastille ${CLASSES_STATUT_DOSSIER[d.statut]}`}>{LIBELLES_STATUT_DOSSIER[d.statut]}</span>
                </td>
                <td>{d.motif ?? '—'}</td>
                <td className="actions-ligne">
                  <Link to={`../dossier/${d.id}`} relative="path" className="btn-lien">
                    Voir
                  </Link>
                </td>
              </tr>
            ))}
            {dossiers.length === 0 && (
              <tr>
                <td colSpan={6} className="vide">Aucun dossier.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
