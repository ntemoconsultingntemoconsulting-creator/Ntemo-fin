import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Champ, ChampSelect } from '../../../components/Champ';
import { CarteEdition } from '../../../components/Edition';
import { MessageModule } from '../../../components/Onglets';
import { formaterDateHeure } from '../../../lib/format';
import { listerEmf, messageErreurEcriture } from '../../../services/emf';
import {
  CANAUX,
  CATEGORIES_RECLAMATION,
  LIBELLES_CANAL,
  LIBELLES_CATEGORIE,
  LIBELLES_PRIORITE,
  LIBELLES_STATUT,
  PRIORITES,
  appliquerAction,
  chiffres,
  clientsPourRecherche,
  creerReclamation,
  envoyerMessage,
  lireReclamation,
  listerReclamations,
  messages as lireMessages,
  type Canal,
  type CategorieReclamation,
  type ClientRecherche,
  type MessageReclamation,
  type Priorite,
  type Reclamation,
} from '../../../services/reclamations';
import { actionsPossibles, formaterDuree, indicateurs, STATUTS_TERMINES, type Action } from '../../../services/reclamationsRegles';
import { useMessage } from '../plateforme/usePlateforme';
import { Delai, Fil, PastilleStatutReclamation, Redaction } from '../../commun/reclamations/Fil';
import { LitigeTontine } from '../../commun/groupes/LitigeTontine';
import { tontinesDuClient, type Tontine } from '../../../services/groupes';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../components/usePagination';
import { BarreFiltres, PeriodeFiltre, SelectFiltre, type OptionFiltre } from '../../../components/Filtres';
import { dansPeriode, enOptions, jourLocal } from '../../../components/filtresOutils';
import { Avatar } from '../../../components/Avatar';

/** Nom affiché dans le fil pour la personne connectée. */
function useNomAuteur() {
  const { session } = useAuth();
  return session?.fiche ? `${session.fiche.prenoms} ${session.fiche.nom}` : (session?.utilisateur.email ?? 'Support');
}

/** Module « Réclamations » du support NTÊMO : /admin/reclamations, /nouvelle, /:id */
export function ReclamationsModule() {
  return (
    <Routes>
      <Route index element={<Liste />} />
      <Route path="nouvelle" element={<Nouvelle />} />
      <Route path=":id" element={<Detail />} />
    </Routes>
  );
}

// ---------- Liste et indicateurs ----------

type Filtre = 'A_TRAITER' | 'MES' | 'EN_RETARD' | 'ESCALADEES' | 'TERMINEES' | 'TOUTES';
const PRIORITE_TRI: Record<Priorite, number> = { URGENTE: 0, HAUTE: 1, NORMALE: 2 };

function Liste() {
  const { session } = useAuth();
  const location = useLocation();
  const messageRetour = (location.state as { message?: string } | null)?.message;
  const [reclamations, setReclamations] = useState<Reclamation[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<Filtre>('A_TRAITER');
  const [recherche, setRecherche] = useState('');
  const [emf, setEmf] = useState('');
  const [categorie, setCategorie] = useState('');
  const [priorite, setPriorite] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [emfs, setEmfs] = useState<OptionFiltre[]>([]);
  const [maintenant] = useState(() => new Date());

  useEffect(() => {
    listerEmf()
      .then((l) => setEmfs(l.map((e) => ({ valeur: e.code, libelle: e.sigle }))))
      .catch(console.error);
  }, []);
  useEffect(() => {
    listerReclamations()
      .then(setReclamations)
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger les réclamations.');
      });
  }, []);

  const avecDates = useMemo(
    () => (reclamations ?? []).map((r) => ({ r, creeLe: r.created_at?.toDate() ?? maintenant, resolueLe: r.resolue_le?.toDate() ?? null })),
    [reclamations, maintenant],
  );
  const ind = useMemo(() => indicateurs(avecDates.map(({ r, creeLe, resolueLe }) => ({ statut: r.statut, creeLe, resolueLe })), maintenant), [avecDates, maintenant]);

  const affichees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    const qChiffres = chiffres(q);
    return avecDates
      .filter(({ r, creeLe }) => {
        const termine = STATUTS_TERMINES.includes(r.statut);
        const enRetard = !termine && creeLe.getTime() + 48 * 3_600_000 < maintenant.getTime();
        const passe =
          filtre === 'TOUTES' ||
          (filtre === 'A_TRAITER' && !termine) ||
          (filtre === 'MES' && !termine && r.assigne_a === session?.utilisateur.uid) ||
          (filtre === 'EN_RETARD' && enRetard) ||
          (filtre === 'ESCALADEES' && r.statut === 'ESCALADEE_EMF') ||
          (filtre === 'TERMINEES' && termine);
        const correspond =
          !q ||
          [r.numero, r.client_nom, r.objet].some((v) => v.toLowerCase().includes(q)) ||
          (qChiffres.length >= 4 && chiffres(r.client_telephone ?? '').includes(qChiffres));
        const jour = jourLocal(creeLe);
        return (
          passe &&
          correspond &&
          (!emf || r.emf_id === emf) &&
          (!categorie || r.categorie === categorie) &&
          (!priorite || r.priorite === priorite) &&
          dansPeriode(jour, du, au)
        );
      })
      // Les plus urgentes et les plus anciennes d'abord.
      .sort((a, b) => PRIORITE_TRI[a.r.priorite] - PRIORITE_TRI[b.r.priorite] || a.creeLe.getTime() - b.creeLe.getTime())
      .map(({ r }) => r);
  }, [avecDates, filtre, recherche, emf, categorie, priorite, du, au, maintenant, session]);
  const pagination = usePagination(affichees);

  const FILTRES: { id: Filtre; libelle: string }[] = [
    { id: 'A_TRAITER', libelle: `À traiter (${ind.ouvertes})` },
    { id: 'MES', libelle: 'Mes réclamations' },
    { id: 'EN_RETARD', libelle: `En retard (${ind.enRetard})` },
    { id: 'ESCALADEES', libelle: `Escaladées (${ind.escaladees})` },
    { id: 'TERMINEES', libelle: 'Terminées' },
    { id: 'TOUTES', libelle: 'Toutes' },
  ];

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Réclamations</h1>
          <p className="sous-titre">Objectif : traiter chaque réclamation en moins de 48 h (cahier des charges, § 1.3).</p>
        </div>
        <Link to="nouvelle" className="btn btn-primaire">
          + Nouvelle réclamation
        </Link>
      </div>
      {messageRetour && (
        <p className="alerte alerte-succes" role="status">
          {messageRetour}
        </p>
      )}
      {erreur && <p className="alerte alerte-erreur">{erreur}</p>}

      <div className="grille-indicateurs">
        <CarteIndicateur titre="En cours" icone="clock" valeur={ind.ouvertes} meta="en cours" />
        <CarteIndicateur titre="En retard" icone="alert" valeur={ind.enRetard} meta="en retard (> 48 h)" alerte={ind.enRetard > 0} />
        <CarteIndicateur titre="Escaladées" icone="building" valeur={ind.escaladees} meta="escaladées aux EMF" />
        <CarteIndicateur titre="Délai 48 h" icone="shield" valeur={ind.tauxDansLeDelai === null ? '—' : `${ind.tauxDansLeDelai} %`} meta="traitées sous 48 h" />
        <CarteIndicateur titre="Délai moyen" icone="activity" valeur={ind.delaiMoyenMinutes === null ? '—' : formaterDuree(ind.delaiMoyenMinutes)} meta="délai moyen de traitement" />
      </div>

      <BarreFiltres
        recherche={recherche}
        onRecherche={setRecherche}
        indice="N°, client, téléphone, objet…"
        actif={[recherche, emf, categorie, priorite, du, au].some(Boolean)}
        onReinitialiser={() => [setRecherche, setEmf, setCategorie, setPriorite, setDu, setAu].forEach((vider) => vider(''))}
      >
        <div className="filtres-pastilles" role="radiogroup" aria-label="Filtre">
          {FILTRES.map((f) => (
            <label key={f.id} className={`option-statut ${filtre === f.id ? 'choisie' : ''}`}>
              <input type="radio" name="filtre" checked={filtre === f.id} onChange={() => setFiltre(f.id)} />
              {f.libelle}
            </label>
          ))}
        </div>
        <SelectFiltre libelle="EMF" tous="Tous les EMF" options={emfs} valeur={emf} onChange={setEmf} />
        <SelectFiltre libelle="Filtrer par catégorie" tous="Toutes les catégories" options={enOptions(LIBELLES_CATEGORIE)} valeur={categorie} onChange={setCategorie} />
        <SelectFiltre libelle="Filtrer par priorité" tous="Toutes les priorités" options={enOptions(LIBELLES_PRIORITE)} valeur={priorite} onChange={setPriorite} />
        <PeriodeFiltre du={du} au={au} onDu={setDu} onAu={setAu} />
      </BarreFiltres>

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Réclamation</th>
              <th>Client</th>
              <th>Catégorie</th>
              <th>Statut</th>
              <th>Délai</th>
              <th>Suivie par</th>
            </tr>
          </thead>
          <tbody>
            {pagination.visibles.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={r.id}>
                    <strong>{r.objet}</strong>
                  </Link>
                  <div className="doux">
                    {r.numero}
                    {r.priorite !== 'NORMALE' && (
                      <>
                        {' '}
                        · <span className={r.priorite === 'URGENTE' ? 'texte-erreur' : ''}>{LIBELLES_PRIORITE[r.priorite]}</span>
                      </>
                    )}
                  </div>
                </td>
                <td>
                  <div className="cellule-personne">
                    <Avatar nom={r.client_nom} />
                    <div>
                      {r.client_nom}
                      <div className="doux">{r.client_telephone}</div>
                    </div>
                  </div>
                </td>
                <td>{LIBELLES_CATEGORIE[r.categorie]}</td>
                <td>
                  <PastilleStatutReclamation statut={r.statut} libelle={LIBELLES_STATUT[r.statut]} />
                </td>
                <td className="nowrap">
                  <Delai creeLe={r.created_at} resolueLe={r.resolue_le} statut={r.statut} maintenant={maintenant} />
                </td>
                <td>{r.assigne_nom ?? <span className="doux">Personne</span>}</td>
              </tr>
            ))}
            {reclamations && affichees.length === 0 && (
              <tr>
                <td colSpan={6} className="vide">
                  <EtatVide icone="shield" titre="Aucune réclamation.">
                    {reclamations.length > 0 && 'Aucune ne correspond à ce filtre ou à cette recherche.'}
                  </EtatVide>
                </td>
              </tr>
            )}
            {!reclamations && !erreur && (
              <tr>
                <td colSpan={6} className="vide"><Chargement /></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pagination} />
    </section>
  );
}

// ---------- Nouvelle réclamation (reçue par téléphone, WhatsApp, agence, e-mail) ----------

function Nouvelle() {
  const navigate = useNavigate();
  const auteur = useNomAuteur();
  const { message, signaler } = useMessage();
  const [clients, setClients] = useState<ClientRecherche[] | null>(null);
  const [recherche, setRecherche] = useState('');
  const [client, setClient] = useState<ClientRecherche | null>(null);
  const [canal, setCanal] = useState<Exclude<Canal, 'APP'>>('TELEPHONE');
  const [categorie, setCategorie] = useState<CategorieReclamation>('OPERATION');
  const [priorite, setPriorite] = useState<Priorite>('NORMALE');
  const [objet, setObjet] = useState('');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [tontineId, setTontineId] = useState('');
  const [tontinesClient, setTontinesClient] = useState<Tontine[]>([]);
  const [tentative, setTentative] = useState(false);

  // Litige de tontine : proposer les tontines dont le client est membre.
  useEffect(() => {
    if (!client || categorie !== 'TONTINE_LITIGE') return;
    let actif = true;
    tontinesDuClient(client.uid)
      .then((t) => actif && setTontinesClient(t))
      .catch(() => actif && setTontinesClient([]));
    return () => {
      actif = false;
    };
  }, [client, categorie]);

  useEffect(() => {
    clientsPourRecherche()
      .then(setClients)
      .catch(() => signaler('erreur', 'Impossible de charger les clients.'));
  }, [signaler]);

  const resultats = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    const qc = chiffres(q);
    if (q.length < 2) return [];
    return (clients ?? [])
      .filter((c) => `${c.prenoms} ${c.nom}`.toLowerCase().includes(q) || (qc.length >= 4 && chiffres(c.telephone ?? '').includes(qc)))
      .slice(0, 8);
  }, [clients, recherche]);

  const erreurs: Record<string, string> = {};
  if (!client) erreurs.client = 'Choisissez le client.';
  if (objet.trim().length < 3) erreurs.objet = 'Résumez la réclamation en quelques mots.';
  if (description.trim().length < 5) erreurs.description = 'Décrivez la réclamation telle que le client l’explique.';
  const visibles = tentative ? erreurs : {};

  return (
    <section>
      <Link to=".." relative="path" className="retour">← Réclamations</Link>
      <h1>Nouvelle réclamation</h1>
      <p className="sous-titre">Réclamation reçue par téléphone, WhatsApp, en agence ou par e-mail. Les clients pourront aussi en déposer depuis l’application.</p>
      <MessageModule message={message} />
      <div className="carte">
        <CarteEdition
          titre="Réclamation"
          onAnnuler={() => navigate('..', { relative: 'path' })}
          onValider={async () => {
            setTentative(true);
            if (Object.keys(erreurs).length || !client) return false;
            try {
              const id = await creerReclamation(
                client,
                { canal, categorie, priorite, objet, description, reference_operation: reference || null, tontine_id: tontineId || null },
                auteur,
              );
              navigate(`../${id}`, { relative: 'path', state: { message: 'Réclamation enregistrée.' } });
              return false;
            } catch (e) {
              signaler('erreur', messageErreurEcriture(e));
              return false;
            }
          }}
        >
          <fieldset className="groupe-client">
            <legend>Client</legend>
            {client ? (
              <div className="client-choisi">
                <strong>
                  {client.prenoms} {client.nom}
                </strong>{' '}
                <span className="doux">
                  {client.telephone} · {client.emf_id}
                </span>
                <button type="button" className="btn-lien" onClick={() => setClient(null)}>
                  Changer
                </button>
              </div>
            ) : (
              <>
                <Champ
                  libelle="Rechercher le client (nom ou téléphone)"
                  valeur={recherche}
                  onChange={setRecherche}
                  erreur={visibles.client}
                  autoComplete="off"
                  placeholder="ex. Moukala ou 06 123 45 67"
                />
                {resultats.length > 0 && (
                  <ul className="resultats-recherche">
                    {resultats.map((c) => (
                      <li key={c.uid}>
                        <button type="button" onClick={() => setClient(c)}>
                          <strong>
                            {c.prenoms} {c.nom}
                          </strong>
                          <span className="doux">
                            {c.telephone} · {c.emf_id}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {recherche.trim().length >= 2 && clients && resultats.length === 0 && <p className="doux">Aucun client trouvé.</p>}
              </>
            )}
          </fieldset>
          <div className="grille-champs">
            <ChampSelect
              libelle="Reçue par"
              valeur={canal}
              options={CANAUX.filter((c): c is Exclude<Canal, 'APP'> => c !== 'APP')}
              libelles={LIBELLES_CANAL}
              onChange={setCanal}
            />
            <ChampSelect libelle="Catégorie" valeur={categorie} options={CATEGORIES_RECLAMATION} libelles={LIBELLES_CATEGORIE} onChange={setCategorie} />
            <ChampSelect libelle="Priorité" valeur={priorite} options={PRIORITES} libelles={LIBELLES_PRIORITE} onChange={setPriorite} />
            <Champ libelle="Référence de l’opération" valeur={reference} onChange={setReference} aide="Facultatif : n° de reçu ou référence mobile money." />
            {categorie === 'TONTINE_LITIGE' && client && (
              <ChampSelect
                libelle="Tontine concernée"
                valeur={tontineId}
                options={['', ...tontinesClient.map((t) => t.id)]}
                libelles={{ '': tontinesClient.length ? '— Choisir —' : 'Aucune tontine pour ce client', ...Object.fromEntries(tontinesClient.map((t) => [t.id, t.nom])) }}
                onChange={setTontineId}
                aide="L’historique de ses paiements sera joint à la réclamation (SUP-05)."
              />
            )}
          </div>
          <Champ libelle="Objet" required valeur={objet} onChange={setObjet} erreur={visibles.objet} maxLength={150} placeholder="ex. Dépôt de 10 000 FCFA non crédité" />
          <div className="champ">
            <label htmlFor="description-reclamation">Description *</label>
            <textarea id="description-reclamation" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
            <span className={`champ-message ${visibles.description ? 'erreur' : ''}`}>
              {visibles.description ?? 'Les mots du client. Cette description ne pourra plus être modifiée.'}
            </span>
          </div>
        </CarteEdition>
      </div>
    </section>
  );
}

// ---------- Détail ----------

const LIBELLES_ACTION: Record<Action, string> = {
  PRENDRE_EN_CHARGE: 'Prendre en charge',
  ATTENTE_CLIENT: 'Mettre en attente du client',
  REPRENDRE: 'Reprendre le traitement',
  ESCALADER: 'Escalader à l’EMF',
  RESOUDRE: 'Résoudre',
  REJETER: 'Rejeter',
  CLOTURER: 'Clôturer',
  ROUVRIR: 'Rouvrir',
};
/** Actions qui exigent un texte (motif, résolution). */
const TEXTE_OBLIGATOIRE: Partial<Record<Action, string>> = {
  ESCALADER: 'Ce que l’EMF doit vérifier (non visible du client)',
  RESOUDRE: 'Résolution (visible du client)',
  REJETER: 'Motif du rejet (visible du client)',
  ATTENTE_CLIENT: 'Information attendue du client (visible du client)',
  ROUVRIR: 'Pourquoi la réclamation est rouverte',
};

function Detail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const auteur = useNomAuteur();
  const { message, signaler } = useMessage();
  const [rec, setRec] = useState<Reclamation | null | undefined>(undefined);
  const [fil, setFil] = useState<MessageReclamation[]>([]);
  const [action, setAction] = useState<Action | null>(null);
  const [version, setVersion] = useState(0);
  const [maintenant] = useState(() => new Date());
  const messageRetour = (location.state as { message?: string } | null)?.message;

  useEffect(() => {
    let actif = true;
    Promise.all([lireReclamation(id), lireMessages(id)])
      .then(([r, m]) => {
        if (!actif) return;
        setRec(r);
        setFil(m);
      })
      .catch((e) => {
        console.error(e);
        if (actif) setRec(null);
      });
    return () => {
      actif = false;
    };
  }, [id, version]);

  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  if (rec === undefined) return <Chargement />;
  if (!rec) {
    return (
      <section>
        <Link to=".." relative="path" className="retour">← Réclamations</Link>
        <p className="alerte alerte-erreur">Réclamation introuvable.</p>
      </section>
    );
  }

  return (
    <section>
      <Link to=".." relative="path" className="retour">← Réclamations</Link>
      <div className="entete-page">
        <div>
          <h1>
            {rec.objet} <PastilleStatutReclamation statut={rec.statut} libelle={LIBELLES_STATUT[rec.statut]} />
          </h1>
          <p className="sous-titre">
            {rec.numero} · {LIBELLES_CATEGORIE[rec.categorie]} · priorité {LIBELLES_PRIORITE[rec.priorite].toLowerCase()} · reçue par{' '}
            {LIBELLES_CANAL[rec.canal].toLowerCase()} le {formaterDateHeure(rec.created_at)} ·{' '}
            <Delai creeLe={rec.created_at} resolueLe={rec.resolue_le} statut={rec.statut} maintenant={maintenant} />
          </p>
        </div>
      </div>
      {messageRetour && !message && (
        <p className="alerte alerte-succes" role="status">
          {messageRetour}
        </p>
      )}
      <MessageModule message={message} />

      <div className="examen">
        <div className="pile">
          <div className="carte">
            <h3>Ce que dit le client</h3>
            <p className="texte-client">{rec.description}</p>
            {rec.reference_operation && (
              <p className="doux">
                Référence de l’opération : <code>{rec.reference_operation}</code>
              </p>
            )}
          </div>
          {rec.tontine_id && <LitigeTontine tontineId={rec.tontine_id} />}
          {rec.reponse_emf && (
            <div className="carte carte-info">
              <h3>Réponse de l’EMF</h3>
              <p>{rec.reponse_emf}</p>
            </div>
          )}
          <div className="carte">
            <h3>Historique</h3>
            <Fil messages={fil} />
            {rec.statut !== 'CLOTUREE' && (
              <Redaction
                publicPossible
                onEnvoyer={async (texte, visibilite, fichiers) => {
                  try {
                    await envoyerMessage(rec.id, texte, visibilite, { type: 'SUPPORT', nom: auteur }, fichiers);
                    recharger();
                    return true;
                  } catch (e) {
                    signaler('erreur', messageErreurEcriture(e));
                    return false;
                  }
                }}
              />
            )}
          </div>
        </div>

        <div className="pile">
          <div className="carte">
            <h3>Client</h3>
            <dl className="details">
              <dt>Nom</dt>
              <dd>{rec.client_nom}</dd>
              <dt>Téléphone</dt>
              <dd>{rec.client_telephone ?? '—'}</dd>
              <dt>EMF</dt>
              <dd>
                <code>{rec.emf_id}</code>
              </dd>
              <dt>Suivie par</dt>
              <dd>{rec.assigne_nom ?? 'Personne'}</dd>
            </dl>
          </div>
          <div className="carte carte-decision">
            <h3>Traitement</h3>
            {actionsPossibles(rec.statut).length === 0 ? (
              <p className="doux">Réclamation clôturée : elle ne peut plus évoluer.</p>
            ) : action ? (
              <FormulaireAction
                action={action}
                onAnnuler={() => setAction(null)}
                onValider={async (texte) => {
                  try {
                    await appliquerAction(rec, action, texte, 'PUBLIC', auteur);
                    signaler('ok', `${LIBELLES_ACTION[action]} : enregistré.`);
                    setAction(null);
                    recharger();
                    return true;
                  } catch (e) {
                    signaler('erreur', messageErreurEcriture(e));
                    return false;
                  }
                }}
              />
            ) : (
              <div className="boutons-actions">
                {actionsPossibles(rec.statut).map((a) => (
                  <button key={a} type="button" className={`btn ${a === 'RESOUDRE' ? 'btn-primaire' : a === 'REJETER' ? 'btn-danger' : 'btn-secondaire'}`} onClick={() => setAction(a)}>
                    {LIBELLES_ACTION[a]}
                  </button>
                ))}
              </div>
            )}
            {rec.motif_escalade && <p className="doux">Motif de l’escalade : {rec.motif_escalade}</p>}
            {rec.resolution && <p className="doux">Résolution : {rec.resolution}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

function FormulaireAction({ action, onAnnuler, onValider }: { action: Action; onAnnuler: () => void; onValider: (texte: string) => Promise<boolean> }) {
  const [texte, setTexte] = useState('');
  const [tentative, setTentative] = useState(false);
  const libelle = TEXTE_OBLIGATOIRE[action];
  const valide = !libelle || texte.trim().length >= 5;

  return (
    <CarteEdition
      titre={LIBELLES_ACTION[action]}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (!valide) return false;
        return onValider(texte);
      }}
    >
      {libelle ? (
        <div className="champ">
          <label htmlFor="texte-action">{libelle} *</label>
          <textarea id="texte-action" rows={3} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={2000} aria-invalid={tentative && !valide ? true : undefined} />
          {tentative && !valide && <span className="champ-message erreur">5 caractères minimum.</span>}
        </div>
      ) : (
        <p className="doux">Confirmez l’action.</p>
      )}
    </CarteEdition>
  );
}

