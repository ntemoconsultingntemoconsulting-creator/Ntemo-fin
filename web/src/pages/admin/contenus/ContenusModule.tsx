import { useMemo, useState } from 'react';
import { useAuth } from '../../../auth/AuthProvider';
import { aUnRole, ROLES } from '../../../auth/roles';
import { Champ, ChampCase, ChampNombre, ChampSelect } from '../../../components/Champ';
import { CarteEdition } from '../../../components/Edition';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { messageErreurEcriture } from '../../../services/emf';
import {
  CATEGORIES_FAQ,
  CIBLES_ANNONCE,
  LANGUES,
  LIBELLES_CATEGORIE_FAQ,
  LIBELLES_CIBLE_ANNONCE,
  LIBELLES_LANGUE,
  LIBELLES_STATUT_DOCUMENT,
  LIBELLES_TYPE_DOCUMENT,
  TYPES_DOCUMENT,
  publierDocument,
  versionSuivante,
  type Annonce,
  type CategorieFaq,
  type DocumentLegal,
  type QuestionFaq,
  type TypeDocument,
  passagesACompleter,
} from '../../../services/plateforme';
import { aujourdhui, MOTIF_DATE, sansId, type AvecId } from '../../../services/referentielEmf';
import { useCollectionPlateforme, useMessage, type Signaler } from '../plateforme/usePlateforme';
import { Chargement } from '../../../components/EtatVide';
import { BoutonIcone } from '../../../components/BoutonIcone';

type Onglet = 'documents' | 'faq' | 'annonces';
const dateFr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

function usePeutModifier() {
  const { session } = useAuth();
  return !!session && aUnRole(session.roles, [ROLES.SUPER_ADMIN, ROLES.ADMIN_NTEMO]);
}

export function ContenusModule() {
  const [onglet, setOnglet] = useState<Onglet>('documents');
  const { message, signaler, effacer } = useMessage();
  const peutModifier = usePeutModifier();

  return (
    <section>
      <h1>FAQ et documents légaux</h1>
      <p className="sous-titre">Les textes que les clients lisent et acceptent dans l’application (ADM-07).</p>
      <MessageModule message={message} />
      {!peutModifier && <p className="alerte alerte-info">Consultation seule : seuls les administrateurs NTÊMO modifient ces contenus.</p>}
      <Onglets
        onglets={[
          { id: 'documents', libelle: 'Documents légaux' },
          { id: 'faq', libelle: 'FAQ' },
          { id: 'annonces', libelle: 'Annonces' },
        ]}
        actif={onglet}
        onChange={(o) => {
          setOnglet(o);
          effacer();
        }}
      />
      <div className="carte">
        {onglet === 'documents' && <OngletDocuments peutModifier={peutModifier} signaler={signaler} />}
        {onglet === 'faq' && <OngletFaq peutModifier={peutModifier} signaler={signaler} />}
        {onglet === 'annonces' && <OngletAnnonces peutModifier={peutModifier} signaler={signaler} />}
      </div>
    </section>
  );
}

// ---------- Documents légaux ----------

const CLASSES_STATUT = { BROUILLON: 'pastille-info', PUBLIE: 'pastille-ok', ARCHIVE: 'pastille-off' } as const;

function OngletDocuments({ peutModifier, signaler }: { peutModifier: boolean; signaler: Signaler }) {
  const { elements, enregistrer, recharger } = useCollectionPlateforme('documents_legaux', signaler);
  const [edition, setEdition] = useState<{ id: string | null; avant: DocumentLegal | null; initial: DocumentLegal } | null>(null);
  const [lecture, setLecture] = useState<AvecId<DocumentLegal> | null>(null);
  const [publication, setPublication] = useState<AvecId<DocumentLegal> | null>(null);

  if (!elements) return <Chargement />;
  const parType = (t: TypeDocument) => elements.filter((d) => d.type === t).sort((a, b) => parseFloat(b.version) - parseFloat(a.version));

  function nouvelleVersion(t: TypeDocument) {
    const versions = parType(t);
    const base = versions.find((v) => v.statut === 'PUBLIE') ?? versions[0];
    setEdition({
      id: null,
      avant: null,
      initial: {
        type: t,
        version: versionSuivante(versions.map((v) => v.version)),
        titre: base?.titre ?? LIBELLES_TYPE_DOCUMENT[t],
        contenu: base?.contenu ?? '',
        statut: 'BROUILLON',
        date_effet: null,
      },
    });
    setLecture(null);
  }

  return (
    <div className="pile">
      <div className="alerte alerte-info">
        Une version <strong>publiée est figée</strong> : personne ne peut plus la modifier, pas même un administrateur. Chaque
        client accepte une version précise (KYC-08, TON-09), qu’on doit pouvoir produire en cas de litige. Pour changer un
        texte, on crée une nouvelle version ; à sa publication, l’ancienne est archivée automatiquement.
      </div>

      {edition && (
        <DocumentForm
          initial={edition.initial}
          titre={edition.id ? `Modifier le brouillon v${edition.initial.version}` : `Nouvelle version : ${LIBELLES_TYPE_DOCUMENT[edition.initial.type]}`}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(d) => enregistrer(edition.id, d, edition.avant, 'Brouillon enregistré.')}
        />
      )}

      {publication && (
        <PublicationForm
          document={publication}
          remplace={parType(publication.type).find((d) => d.statut === 'PUBLIE') ?? null}
          onAnnuler={() => setPublication(null)}
          onPublier={async (dateEffet) => {
            try {
              await publierDocument(publication, dateEffet, parType(publication.type).find((d) => d.statut === 'PUBLIE') ?? null);
              signaler('ok', `Version ${publication.version} publiée.`);
              recharger();
              return true;
            } catch (e) {
              signaler('erreur', messageErreurEcriture(e));
              return false;
            }
          }}
        />
      )}

      {lecture && (
        <div className="carte-lecture">
          <div className="entete-section">
            <h3>
              {lecture.titre} · v{lecture.version}
            </h3>
            <button type="button" className="btn-lien" onClick={() => setLecture(null)}>
              Fermer
            </button>
          </div>
          <pre className="texte-document">{lecture.contenu}</pre>
        </div>
      )}

      {TYPES_DOCUMENT.map((t) => {
        const versions = parType(t);
        const publiee = versions.find((v) => v.statut === 'PUBLIE');
        return (
          <div key={t} className="bloc-document">
            <div className="entete-section">
              <div>
                <h3>{LIBELLES_TYPE_DOCUMENT[t]}</h3>
                <span className="doux">
                  {publiee ? `Version en vigueur : v${publiee.version}, depuis le ${dateFr(publiee.date_effet)}` : 'Aucune version publiée'}
                </span>
              </div>
              {peutModifier && !edition && (
                <button type="button" className="btn btn-secondaire" onClick={() => nouvelleVersion(t)}>
                  + Nouvelle version
                </button>
              )}
            </div>
            {versions.length > 0 && (
              <div className="carte-tableau">
                <table className="tableau tableau-compact">
                  <thead>
                    <tr>
                      <th>Version</th>
                      <th>Titre</th>
                      <th>En vigueur le</th>
                      <th>Statut</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {versions.map((d) => (
                      <tr key={d.id}>
                        <td>v{d.version}</td>
                        <td>{d.titre}</td>
                        <td>{dateFr(d.date_effet)}</td>
                        <td>
                          <span className={`pastille ${CLASSES_STATUT[d.statut]}`}>{LIBELLES_STATUT_DOCUMENT[d.statut]}</span>
                        </td>
                        <td className="actions-ligne">
                          <BoutonIcone icone="eye" libelle="Lire" onClick={() => setLecture(d)} />
                          {peutModifier && d.statut === 'BROUILLON' && !edition && (
                            <>
                              <BoutonIcone icone="edit" libelle="Modifier" onClick={() => setEdition({ id: d.id, avant: sansId(d), initial: sansId(d) })} />
                              <BoutonIcone icone="check" libelle="Publier" ton="succes" onClick={() => setPublication(d)} />
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DocumentForm({
  initial,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initial: DocumentLegal;
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (d: DocumentLegal) => Promise<boolean>;
}) {
  const [d, setD] = useState(initial);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof DocumentLegal>(k: K, v: DocumentLegal[K]) => setD((x) => ({ ...x, [k]: v }));
  const valider = (x: DocumentLegal) => {
    const e: Record<string, string> = {};
    if (!x.version.trim()) e.version = 'Obligatoire.';
    if (x.titre.trim().length < 2) e.titre = 'Obligatoire.';
    if (x.contenu.length > 200_000) e.contenu = 'Texte trop long (200 000 caractères maximum).';
    return e;
  };
  const erreurs = tentative ? valider(d) : {};

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        const propre = { ...d, version: d.version.trim(), titre: d.titre.trim() };
        if (Object.keys(valider(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Version" required valeur={d.version} onChange={(v) => maj('version', v)} erreur={erreurs.version} />
        <Champ libelle="Titre" required valeur={d.titre} onChange={(v) => maj('titre', v)} erreur={erreurs.titre} />
      </div>
      <div className="champ">
        <label htmlFor="contenu-document">Texte</label>
        <textarea id="contenu-document" rows={16} value={d.contenu} onChange={(e) => maj('contenu', e.target.value)} />
        <span className={`champ-message ${erreurs.contenu ? 'erreur' : ''}`}>
          {erreurs.contenu ?? `${d.contenu.length.toLocaleString('fr-FR')} caractères. Le texte reste modifiable tant qu’il n’est pas publié.`}
        </span>
      </div>
    </CarteEdition>
  );
}

function PublicationForm({
  document,
  remplace,
  onAnnuler,
  onPublier,
}: {
  document: AvecId<DocumentLegal>;
  remplace: AvecId<DocumentLegal> | null;
  onAnnuler: () => void;
  onPublier: (dateEffet: string) => Promise<boolean>;
}) {
  const [dateEffet, setDateEffet] = useState(aujourdhui());
  const [confirme, setConfirme] = useState(false);
  const [tentative, setTentative] = useState(false);
  const tropCourt = document.contenu.trim().length < 20;
  const aCompleter = passagesACompleter(document.contenu);

  return (
    <CarteEdition
      titre={`Publier ${LIBELLES_TYPE_DOCUMENT[document.type]} v${document.version}`}
      onAnnuler={onAnnuler}
      action="Publier"
      actionEnCours="Publication…"
      onValider={async () => {
        setTentative(true);
        if (!MOTIF_DATE.test(dateEffet) || !confirme || tropCourt || aCompleter > 0) return false;
        return onPublier(dateEffet);
      }}
    >
      {tropCourt && <p className="alerte alerte-erreur">Le texte est vide ou trop court : complétez le brouillon avant de le publier.</p>}
      {aCompleter > 0 && (
        <p className="alerte alerte-erreur">
          Le texte contient encore {aCompleter} passage{aCompleter > 1 ? 's' : ''} « [À COMPLÉTER : … ] » : complétez-le{aCompleter > 1 ? 's' : ''} avant de publier.
        </p>
      )}
      <p className="alerte alerte-avertissement">
        Après publication, cette version ne pourra plus être modifiée.
        {remplace && ` La version v${remplace.version} actuellement en vigueur sera archivée.`} Les clients devront accepter la
        nouvelle version.
      </p>
      <div className="grille-champs">
        <Champ libelle="En vigueur à partir du" required type="date" valeur={dateEffet} onChange={setDateEffet} erreur={tentative && !MOTIF_DATE.test(dateEffet) ? 'Date obligatoire.' : undefined} />
        <ChampCase
          libelle="J’ai relu le texte et je confirme la publication"
          coche={confirme}
          onChange={setConfirme}
          aide={tentative && !confirme ? 'Confirmation obligatoire.' : undefined}
        />
      </div>
    </CarteEdition>
  );
}

// ---------- FAQ ----------

function OngletFaq({ peutModifier, signaler }: { peutModifier: boolean; signaler: Signaler }) {
  const { elements, enregistrer } = useCollectionPlateforme('faq', signaler);
  const [edition, setEdition] = useState<{ id: string | null; avant: QuestionFaq | null } | null>(null);
  const [filtre, setFiltre] = useState<CategorieFaq | 'TOUTES'>('TOUTES');

  const questions = useMemo(
    () =>
      [...(elements ?? [])]
        .filter((q) => filtre === 'TOUTES' || q.categorie === filtre)
        .sort((a, b) => CATEGORIES_FAQ.indexOf(a.categorie) - CATEGORIES_FAQ.indexOf(b.categorie) || a.ordre - b.ordre),
    [elements, filtre],
  );
  if (!elements) return <Chargement />;

  return (
    <div className="pile">
      <p className="doux">Questions affichées dans le centre d’aide de l’application (SUP-01). Seules les questions publiées sont visibles.</p>
      <div className="entete-section">
        <ChampSelect
          libelle="Catégorie"
          valeur={filtre}
          options={['TOUTES', ...CATEGORIES_FAQ] as const}
          libelles={{ TOUTES: 'Toutes les catégories', ...LIBELLES_CATEGORIE_FAQ }}
          onChange={setFiltre}
        />
        {peutModifier && !edition && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEdition({ id: null, avant: null })}>
            + Ajouter une question
          </button>
        )}
      </div>

      {edition && (
        <FaqForm
          initiale={
            edition.avant ?? {
              categorie: filtre === 'TOUTES' ? 'COMPTE' : filtre,
              question: '',
              reponse: '',
              langue: 'fr',
              ordre: elements.length + 1,
              publie: false,
            }
          }
          titre={edition.id ? 'Modifier la question' : 'Nouvelle question'}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(q) => enregistrer(edition.id, q, edition.avant, edition.id ? 'Question modifiée.' : 'Question ajoutée.')}
        />
      )}

      <div className="liste-faq">
        {questions.map((q) => (
          <details key={q.id} className={q.publie ? '' : 'non-publiee'}>
            <summary>
              <span className="pastille">{LIBELLES_CATEGORIE_FAQ[q.categorie]}</span>
              {q.langue !== 'fr' && <span className="pastille">{LIBELLES_LANGUE[q.langue]}</span>}
              <strong>{q.question}</strong>
              {!q.publie && <span className="pastille pastille-off">Non publiée</span>}
            </summary>
            <p className="reponse-faq">{q.reponse}</p>
            {peutModifier && !edition && (
              <div className="actions-faq">
                <button type="button" className="btn-lien" onClick={() => setEdition({ id: q.id, avant: sansId(q) })}>
                  Modifier
                </button>
                <button
                  type="button"
                  className="btn-lien"
                  onClick={() => enregistrer(q.id, { ...sansId(q), publie: !q.publie }, sansId(q), q.publie ? 'Question retirée.' : 'Question publiée.')}
                >
                  {q.publie ? 'Retirer' : 'Publier'}
                </button>
              </div>
            )}
          </details>
        ))}
        {questions.length === 0 && <p className="vide doux">Aucune question.</p>}
      </div>
    </div>
  );
}

function FaqForm({
  initiale,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: QuestionFaq;
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (q: QuestionFaq) => Promise<boolean>;
}) {
  const [q, setQ] = useState(initiale);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof QuestionFaq>(k: K, v: QuestionFaq[K]) => setQ((x) => ({ ...x, [k]: v }));
  const valider = (x: QuestionFaq) => {
    const e: Record<string, string> = {};
    if (x.question.trim().length < 5) e.question = '5 caractères minimum.';
    if (x.reponse.trim().length < 5) e.reponse = '5 caractères minimum.';
    if (!Number.isInteger(x.ordre) || x.ordre < 0) e.ordre = 'Entier positif.';
    return e;
  };
  const erreurs = tentative ? valider(q) : {};

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        const propre = { ...q, question: q.question.trim(), reponse: q.reponse.trim() };
        if (Object.keys(valider(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <ChampSelect libelle="Catégorie" valeur={q.categorie} options={CATEGORIES_FAQ} libelles={LIBELLES_CATEGORIE_FAQ} onChange={(v) => maj('categorie', v)} />
        <ChampSelect libelle="Langue" valeur={q.langue} options={LANGUES} libelles={LIBELLES_LANGUE} onChange={(v) => maj('langue', v)} />
        <ChampNombre libelle="Ordre d’affichage" valeur={q.ordre} onChange={(v) => maj('ordre', v)} erreur={erreurs.ordre} />
        <ChampCase libelle="Publiée" coche={q.publie} onChange={(v) => maj('publie', v)} />
      </div>
      <Champ libelle="Question" required valeur={q.question} onChange={(v) => maj('question', v)} erreur={erreurs.question} maxLength={300} />
      <div className="champ">
        <label htmlFor="reponse-faq">Réponse *</label>
        <textarea id="reponse-faq" rows={5} value={q.reponse} onChange={(e) => maj('reponse', e.target.value)} maxLength={5000} aria-invalid={erreurs.reponse ? true : undefined} />
        {erreurs.reponse && <span className="champ-message erreur">{erreurs.reponse}</span>}
      </div>
    </CarteEdition>
  );
}

// ---------- Annonces ----------

function OngletAnnonces({ peutModifier, signaler }: { peutModifier: boolean; signaler: Signaler }) {
  const { elements, enregistrer } = useCollectionPlateforme('annonces', signaler);
  const [edition, setEdition] = useState<{ id: string | null; avant: Annonce | null } | null>(null);

  if (!elements) return <Chargement />;
  const jour = aujourdhui();
  const annonces = [...elements].sort((a, b) => b.debut.localeCompare(a.debut));
  const etat = (a: Annonce) =>
    !a.publiee ? ['Non publiée', 'pastille-off'] : a.debut > jour ? ['Programmée', 'pastille-info'] : a.fin && a.fin < jour ? ['Terminée', 'pastille-off'] : ['En ligne', 'pastille-ok'];

  return (
    <div className="pile">
      <p className="doux">Messages courts affichés aux utilisateurs : maintenance, nouveauté, rappel important.</p>
      <div className="entete-section">
        <h3>Annonces</h3>
        {peutModifier && !edition && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEdition({ id: null, avant: null })}>
            + Nouvelle annonce
          </button>
        )}
      </div>
      {edition && (
        <AnnonceForm
          initiale={edition.avant ?? { titre: '', contenu: '', cible: 'TOUS', debut: jour, fin: null, publiee: false }}
          titre={edition.id ? 'Modifier l’annonce' : 'Nouvelle annonce'}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(a) => enregistrer(edition.id, a, edition.avant, edition.id ? 'Annonce modifiée.' : 'Annonce ajoutée.')}
        />
      )}
      <div className="carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Annonce</th>
              <th>Pour</th>
              <th>Période</th>
              <th>État</th>
              {peutModifier && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {annonces.map((a) => {
              const [libelle, classe] = etat(a);
              return (
                <tr key={a.id}>
                  <td>
                    <strong>{a.titre}</strong>
                    <div className="doux">{a.contenu}</div>
                  </td>
                  <td>{LIBELLES_CIBLE_ANNONCE[a.cible]}</td>
                  <td className="nowrap">
                    {dateFr(a.debut)} → {a.fin ? dateFr(a.fin) : '…'}
                  </td>
                  <td>
                    <span className={`pastille ${classe}`}>{libelle}</span>
                  </td>
                  {peutModifier && (
                    <td className="actions-ligne">
                      <BoutonIcone icone="edit" libelle="Modifier" onClick={() => setEdition({ id: a.id, avant: sansId(a) })} />
                    </td>
                  )}
                </tr>
              );
            })}
            {annonces.length === 0 && (
              <tr>
                <td colSpan={5} className="vide">Aucune annonce.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AnnonceForm({
  initiale,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: Annonce;
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (a: Annonce) => Promise<boolean>;
}) {
  const [a, setA] = useState(initiale);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof Annonce>(k: K, v: Annonce[K]) => setA((x) => ({ ...x, [k]: v }));
  const valider = (x: Annonce) => {
    const e: Record<string, string> = {};
    if (x.titre.trim().length < 3) e.titre = '3 caractères minimum.';
    if (x.contenu.trim().length < 3) e.contenu = '3 caractères minimum.';
    if (!MOTIF_DATE.test(x.debut)) e.debut = 'Date obligatoire.';
    if (x.fin && !(MOTIF_DATE.test(x.fin) && x.fin >= x.debut)) e.fin = 'Doit être après le début.';
    return e;
  };
  const erreurs = tentative ? valider(a) : {};

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        const propre = { ...a, titre: a.titre.trim(), contenu: a.contenu.trim(), fin: a.fin || null };
        if (Object.keys(valider(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Titre" required valeur={a.titre} onChange={(v) => maj('titre', v)} erreur={erreurs.titre} maxLength={120} />
        <ChampSelect libelle="Pour" valeur={a.cible} options={CIBLES_ANNONCE} libelles={LIBELLES_CIBLE_ANNONCE} onChange={(v) => maj('cible', v)} />
        <Champ libelle="Début" required type="date" valeur={a.debut} onChange={(v) => maj('debut', v)} erreur={erreurs.debut} />
        <Champ libelle="Fin" type="date" valeur={a.fin ?? ''} onChange={(v) => maj('fin', v || null)} erreur={erreurs.fin} aide="Vide = sans fin." />
        <ChampCase libelle="Publiée" coche={a.publiee} onChange={(v) => maj('publiee', v)} />
      </div>
      <div className="champ">
        <label htmlFor="contenu-annonce">Message *</label>
        <textarea id="contenu-annonce" rows={3} value={a.contenu} onChange={(e) => maj('contenu', e.target.value)} maxLength={2000} aria-invalid={erreurs.contenu ? true : undefined} />
        {erreurs.contenu && <span className="champ-message erreur">{erreurs.contenu}</span>}
      </div>
    </CarteEdition>
  );
}
