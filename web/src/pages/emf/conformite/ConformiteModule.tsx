import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { Champ, ChampCase, ChampNombre } from '../../../components/Champ';
import { CarteEdition } from '../../../components/Edition';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { formaterDateHeure, formaterFcfa } from '../../../lib/format';
import {
  LIBELLES_ALERTE,
  LIBELLES_STATUT_ALERTE,
  ajouterNote,
  classer,
  declarer,
  enregistrerParametresLbc,
  lancerAnalyseLbc,
  lireAlerte,
  lireParametresLbc,
  listerAlertes,
  listerDeclarations,
  prendreEnCharge,
  transmettre,
  type AlerteLbc,
  type Declaration,
  type EvenementAlerte,
  type StatutAlerte,
} from '../../../services/conformite';
import { LIBELLES_REGLE, type CodeRegle, type ParametresLbc } from '../../../services/detectionLbc';
import { messageErreurEcriture } from '../../../services/emf';
import { useMessage } from '../../admin/plateforme/usePlateforme';
import { Chargement } from '../../../components/EtatVide';

const CLASSES_STATUT: Record<StatutAlerte, string> = { NOUVELLE: 'pastille-off', EN_ANALYSE: 'pastille-avert', CLASSEE: 'pastille-info', DECLAREE: 'pastille-ok' };
const LIBELLES_TYPE_OP = { DEPOT: 'Dépôt', RETRAIT: 'Retrait', TRANSFERT_ENTRANT: 'Transfert reçu', TRANSFERT_SORTANT: 'Transfert envoyé' } as const;
const dateHeure = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Brazzaville', dateStyle: 'short', timeStyle: 'short' });

function useNom() {
  const { session } = useAuth();
  return session?.fiche ? `${session.fiche.prenoms} ${session.fiche.nom}` : 'Conformité';
}

/** Rappel affiché sur chaque écran : il est interdit d'avertir le client. */
function BandeauConfidentiel() {
  return (
    <p className="alerte alerte-confidentiel" role="note">
      <strong>Confidentiel.</strong> Ces informations ne doivent jamais être communiquées au client ni à des collègues qui n’en ont pas
      besoin : avertir une personne qu’elle fait l’objet d’un soupçon est interdit.
    </p>
  );
}

/** Conformité anti-blanchiment du portail EMF [EMF-05, SFD-08]. */
export function ConformiteModule() {
  return (
    <Routes>
      <Route index element={<Accueil />} />
      <Route path="alerte/:id" element={<DetailAlerte />} />
    </Routes>
  );
}

// ---------- Accueil : alertes, déclarations, paramètres ----------

function Accueil() {
  const { session } = useAuth();
  const emfId = session?.emfId ?? '';
  const location = useLocation();
  const messageRetour = (location.state as { message?: string } | null)?.message;
  const [onglet, setOnglet] = useState<'alertes' | 'declarations' | 'parametres'>('alertes');
  const { message, signaler, effacer } = useMessage();
  const [alertes, setAlertes] = useState<AlerteLbc[] | null>(null);
  const [declarations, setDeclarations] = useState<Declaration[] | null>(null);
  const [voirCloturees, setVoirCloturees] = useState(false);
  const [analyseEnCours, setAnalyseEnCours] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    Promise.all([listerAlertes(emfId), listerDeclarations(emfId)])
      .then(([a, d]) => {
        setAlertes(a);
        setDeclarations(d.sort((x, y) => (y.created_at?.toMillis() ?? 0) - (x.created_at?.toMillis() ?? 0)));
      })
      .catch((e) => {
        console.error(e);
        signaler('erreur', 'Impossible de charger les alertes.');
      });
  }, [emfId, version, signaler]);

  const ouvertes = (alertes ?? []).filter((a) => a.statut === 'NOUVELLE' || a.statut === 'EN_ANALYSE');
  const affichees = useMemo(
    () =>
      (voirCloturees ? (alertes ?? []) : ouvertes).sort(
        (a, b) =>
          Number(b.gravite === 'ELEVEE') - Number(a.gravite === 'ELEVEE') ||
          Number(a.statut !== 'NOUVELLE') - Number(b.statut !== 'NOUVELLE') ||
          (a.created_at?.toMillis() ?? 0) - (b.created_at?.toMillis() ?? 0),
      ),
    [alertes, ouvertes, voirCloturees],
  );
  const aTransmettre = (declarations ?? []).filter((d) => d.statut === 'PREPAREE').length;

  async function analyserMaintenant() {
    setAnalyseEnCours(true);
    effacer();
    try {
      const r = await lancerAnalyseLbc(emfId);
      signaler(
        'ok',
        `Analyse terminée : ${r.totalAnalysees} opération(s) examinée(s), ${r.nouvellesAlertes} nouvelle(s) alerte(s) détectée(s).`,
      );
      setVersion((v) => v + 1);
    } catch (e) {
      signaler('erreur', messageErreurEcriture(e));
    } finally {
      setAnalyseEnCours(false);
    }
  }

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Conformité anti-blanchiment</h1>
          <p className="sous-titre">
            Opérations inhabituelles détectées automatiquement. Vous examinez chaque alerte puis la classez sans suite (motif détaillé) ou
            rédigez une déclaration de soupçon pour l’ANIF.
          </p>
        </div>
        <button type="button" className="btn btn-secondaire" disabled={analyseEnCours} onClick={() => void analyserMaintenant()}>
          {analyseEnCours ? 'Analyse…' : 'Analyser les opérations'}
        </button>
      </div>
      <BandeauConfidentiel />
      {messageRetour && !message && (
        <p className="alerte alerte-succes" role="status">
          {messageRetour}
        </p>
      )}
      <MessageModule message={message} />
      {aTransmettre > 0 && <p className="alerte alerte-avertissement">{aTransmettre} déclaration(s) rédigée(s) à transmettre à l’ANIF.</p>}
      <Onglets
        onglets={[
          { id: 'alertes', libelle: `Alertes à traiter (${ouvertes.length})` },
          { id: 'declarations', libelle: `Déclarations de soupçon (${declarations?.length ?? 0})` },
          { id: 'parametres', libelle: 'Règles de détection' },
        ]}
        actif={onglet}
        onChange={(o) => {
          setOnglet(o);
          effacer();
        }}
      />

      {onglet === 'alertes' && (
        <>
          <div className="barre-filtres">
            <label className="case">
              <input type="checkbox" checked={voirCloturees} onChange={(e) => setVoirCloturees(e.target.checked)} />
              Afficher aussi les alertes clôturées
            </label>
          </div>
          <div className="carte carte-tableau">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Alerte</th>
                  <th>Client</th>
                  <th>Montant</th>
                  <th>Détectée le</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {affichees.map((a) => (
                  <tr key={a.id} className={a.gravite === 'ELEVEE' && a.statut === 'NOUVELLE' ? 'ligne-risque' : ''}>
                    <td>
                      <Link to={`alerte/${a.id}`}>
                        <strong>{LIBELLES_ALERTE[a.regle].titre}</strong>
                      </Link>
                      <div className="doux">{a.gravite === 'ELEVEE' ? 'Gravité élevée' : 'Gravité moyenne'}</div>
                    </td>
                    <td>{a.client_nom}</td>
                    <td className="nowrap">{a.operations.length ? formaterFcfa(a.montant_total) : '—'}</td>
                    <td className="nowrap">{formaterDateHeure(a.created_at)}</td>
                    <td>
                      <span className={`pastille ${CLASSES_STATUT[a.statut]}`}>{LIBELLES_STATUT_ALERTE[a.statut]}</span>
                      {a.analyste_nom && <div className="doux">{a.analyste_nom}</div>}
                    </td>
                  </tr>
                ))}
                {alertes && affichees.length === 0 && (
                  <tr>
                    <td colSpan={5} className="vide">Aucune alerte à traiter.</td>
                  </tr>
                )}
                {!alertes && (
                  <tr>
                    <td colSpan={5} className="vide"><Chargement /></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {onglet === 'declarations' && (
        <Declarations
          declarations={declarations ?? []}
          onTransmettre={async (d, ref) => {
            try {
              await transmettre(d, ref);
              signaler('ok', `Déclaration transmise (référence ANIF ${ref.trim()}).`);
              setVersion((v) => v + 1);
              return true;
            } catch (e) {
              signaler('erreur', messageErreurEcriture(e));
              return false;
            }
          }}
        />
      )}

      {onglet === 'parametres' && <Parametres emfId={emfId} signaler={signaler} />}
    </section>
  );
}

function Declarations({ declarations, onTransmettre }: { declarations: Declaration[]; onTransmettre: (d: Declaration, ref: string) => Promise<boolean> }) {
  const [transmission, setTransmission] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  return (
    <div className="pile">
      {declarations.length === 0 && <p className="vide doux">Aucune déclaration.</p>}
      {declarations.map((d) => (
        <article key={d.id} className="carte carte-validation">
          <div className="entete-section">
            <div>
              <span className="doux">Déclaration de soupçon · {d.client_nom}</span>
              <h3 className="montant-validation">{formaterFcfa(d.montant_total)}</h3>
            </div>
            <span className={`pastille ${d.statut === 'TRANSMISE' ? 'pastille-ok' : 'pastille-avert'}`}>
              {d.statut === 'TRANSMISE' ? 'Transmise' : 'À transmettre'}
            </span>
          </div>
          <p className="texte-client">{d.faits}</p>
          <p className="doux">
            Rédigée par {d.redigee_nom} le {formaterDateHeure(d.created_at)}
            {d.statut === 'TRANSMISE' && ` · transmise le ${formaterDateHeure(d.transmise_le)} · référence ANIF ${d.reference_anif}`}
          </p>
          {d.statut === 'PREPAREE' &&
            (transmission === d.id ? (
              <CarteEdition
                titre="Transmission à l’ANIF"
                onAnnuler={() => setTransmission(null)}
                onValider={async () => {
                  if (reference.trim().length < 3) return false;
                  const ok = await onTransmettre(d, reference);
                  if (ok) setReference('');
                  return ok;
                }}
              >
                <p className="doux">Après transmission, la déclaration est figée. Indiquez la référence attribuée par l’ANIF.</p>
                <Champ libelle="Référence ANIF" required valeur={reference} onChange={setReference} />
              </CarteEdition>
            ) : (
              <div className="actions-formulaire">
                <button type="button" className="btn btn-primaire" onClick={() => setTransmission(d.id)}>
                  Marquer comme transmise
                </button>
              </div>
            ))}
        </article>
      ))}
    </div>
  );
}

// ---------- Paramètres de détection ----------

const CHAMPS: Record<CodeRegle, { cle: string; libelle: string; suffixe: string; decimales?: boolean }[]> = {
  MONTANT_ELEVE: [{ cle: 'seuil', libelle: 'Seuil', suffixe: 'FCFA' }],
  FRACTIONNEMENT: [
    { cle: 'seuil_declaration', libelle: 'Seuil contourné', suffixe: 'FCFA' },
    { cle: 'part_min', libelle: 'Part minimale du seuil', suffixe: 'ex. 0,5 = dépôts ≥ 50 % du seuil', decimales: true },
    { cle: 'nb_min', libelle: 'Nombre de dépôts', suffixe: 'au moins' },
    { cle: 'fenetre_heures', libelle: 'Fenêtre', suffixe: 'heures' },
  ],
  FREQUENCE_ANORMALE: [{ cle: 'nb_max_24h', libelle: 'Opérations par 24 h', suffixe: 'au-delà : alerte' }],
  ALLER_RETOUR: [
    { cle: 'montant_min', libelle: 'Dépôt minimum', suffixe: 'FCFA' },
    { cle: 'part_min', libelle: 'Part retirée', suffixe: 'ex. 0,9 = 90 %', decimales: true },
    { cle: 'fenetre_heures', libelle: 'Fenêtre', suffixe: 'heures' },
  ],
  TIERS_MULTIPLES: [
    { cle: 'nb_min', libelle: 'Numéros différents', suffixe: 'au moins' },
    { cle: 'fenetre_jours', libelle: 'Fenêtre', suffixe: 'jours' },
  ],
  VOLUME_INHABITUEL: [
    { cle: 'multiple', libelle: 'Multiple de la moyenne', suffixe: '× la semaine habituelle', decimales: true },
    { cle: 'montant_min', libelle: 'Volume minimum', suffixe: 'FCFA' },
    { cle: 'historique_jours_min', libelle: 'Historique requis', suffixe: 'jours' },
  ],
};

function Parametres({ emfId, signaler }: { emfId: string; signaler: (t: 'ok' | 'erreur', m: string) => void }) {
  const [initial, setInitial] = useState<{ regles: ParametresLbc; definis: boolean } | null>(null);
  const [regles, setRegles] = useState<ParametresLbc | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(() => {
    lireParametresLbc(emfId)
      .then((p) => {
        setInitial(p);
        setRegles(p.regles);
      })
      .catch(() => signaler('erreur', 'Impossible de charger les règles.'));
  }, [emfId, signaler]);
  useEffect(charger, [charger]);

  if (!regles || !initial) return <Chargement />;
  const maj = (r: CodeRegle, cle: string, v: number | boolean) => setRegles((x) => (x ? { ...x, [r]: { ...x[r], [cle]: v } } : x));
  const invalide = Object.entries(regles).some(([, v]) => Object.entries(v).some(([k, x]) => k !== 'actif' && !(typeof x === 'number' && x > 0)));
  const modifie = JSON.stringify(regles) !== JSON.stringify(initial.regles) || !initial.definis;

  return (
    <div className="pile">
      <p className="doux">
        Seuils fixés par votre établissement (SFD-08). Ils s’appliquent aux opérations de vos clients ; chaque modification est inscrite au
        journal d’audit. {!initial.definis && 'Les valeurs affichées sont les valeurs de départ proposées : enregistrez-les pour les adopter.'}
      </p>
      <div className="grille-regles">
        {(Object.keys(CHAMPS) as CodeRegle[]).map((r) => (
          <fieldset key={r} className="carte">
            <legend>{LIBELLES_REGLE[r].titre}</legend>
            <p className="doux">{LIBELLES_REGLE[r].explication}</p>
            <ChampCase libelle="Règle active" coche={regles[r].actif} onChange={(v) => maj(r, 'actif', v)} />
            {CHAMPS[r].map((c) => (
              <ChampNombre
                key={c.cle}
                libelle={c.libelle}
                valeur={(regles[r] as unknown as Record<string, number>)[c.cle]}
                onChange={(v) => maj(r, c.cle, v)}
                suffixe={c.suffixe}
                decimales={c.decimales}
                disabled={!regles[r].actif}
              />
            ))}
          </fieldset>
        ))}
      </div>
      {invalide && <p className="alerte alerte-erreur">Chaque valeur doit être un nombre positif.</p>}
      <div className="actions-formulaire">
        <button
          type="button"
          className="btn btn-primaire"
          disabled={!modifie || invalide || envoi}
          onClick={async () => {
            setEnvoi(true);
            try {
              await enregistrerParametresLbc(emfId, regles, initial.definis ? initial.regles : null);
              signaler('ok', 'Règles de détection enregistrées.');
              charger();
            } catch (e) {
              signaler('erreur', messageErreurEcriture(e));
            } finally {
              setEnvoi(false);
            }
          }}
        >
          {envoi ? 'Enregistrement…' : 'Enregistrer les règles'}
        </button>
      </div>
    </div>
  );
}

// ---------- Détail d'une alerte ----------

function DetailAlerte() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const nom = useNom();
  const { message, signaler } = useMessage();
  const [d, setD] = useState<{ alerte: AlerteLbc; historique: EvenementAlerte[] } | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const [action, setAction] = useState<'NOTE' | 'CLASSER' | 'DECLARER' | null>(null);
  const [texte, setTexte] = useState('');
  const [tentative, setTentative] = useState(false);

  useEffect(() => {
    let actif = true;
    lireAlerte(id)
      .then((x) => actif && setD(x))
      .catch(() => actif && setD(null));
    return () => {
      actif = false;
    };
  }, [id, version]);

  if (d === undefined) return <Chargement />;
  if (!d || d.alerte.emf_id !== session?.emfId) {
    return (
      <section>
        <Link to="../.." relative="path" className="retour">← Conformité</Link>
        <p className="alerte alerte-erreur">Alerte introuvable ou inaccessible.</p>
      </section>
    );
  }
  const { alerte: a, historique } = d;
  const ouverte = a.statut === 'NOUVELLE' || a.statut === 'EN_ANALYSE';
  const minimum = action === 'CLASSER' ? 20 : action === 'DECLARER' ? 50 : 1;

  const executer = async (f: () => Promise<unknown>, succes: string, retourListe = false) => {
    try {
      await f();
      if (retourListe) navigate('../..', { relative: 'path', state: { message: succes } });
      else {
        signaler('ok', succes);
        setAction(null);
        setTexte('');
        setTentative(false);
        setVersion((v) => v + 1);
      }
      return true;
    } catch (e) {
      signaler('erreur', messageErreurEcriture(e));
      return false;
    }
  };

  const ouvrir = (x: 'NOTE' | 'CLASSER' | 'DECLARER') => {
    setAction(x);
    setTentative(false);
    setTexte(
      x === 'DECLARER'
        ? `${LIBELLES_ALERTE[a.regle].titre} : ${a.description}\n\n${a.operations.length ? 'Opérations concernées :' : 'Aucune opération à ce jour.'}\n${a.operations
            .map((o) => `- ${dateHeure(o.date)} · ${LIBELLES_TYPE_OP[o.type]} de ${formaterFcfa(o.montant).replace(/ /g, ' ')}${o.contrepartie ? ` · ${o.contrepartie}` : ''}`)
            .join('\n')}\n\nÉléments de l’analyse : `
        : '',
    );
  };

  return (
    <section>
      <Link to="../.." relative="path" className="retour">← Conformité</Link>
      <div className="entete-page">
        <div>
          <h1>
            {LIBELLES_ALERTE[a.regle].titre} <span className={`pastille ${CLASSES_STATUT[a.statut]}`}>{LIBELLES_STATUT_ALERTE[a.statut]}</span>
          </h1>
          <p className="sous-titre">
            {a.client_nom} · {a.operations.length ? `${formaterFcfa(a.montant_total)} · ` : ''}gravité {a.gravite === 'ELEVEE' ? 'élevée' : 'moyenne'} · détectée le{' '}
            {formaterDateHeure(a.created_at)}
          </p>
        </div>
      </div>
      <BandeauConfidentiel />
      <MessageModule message={message} />

      <div className="examen">
        <div className="pile">
          <div className="carte">
            <h3>Pourquoi cette alerte</h3>
            <p>{a.description}</p>
            <p className="doux">{LIBELLES_ALERTE[a.regle].explication}</p>
          </div>
          {a.correspondance && (
            <div className="carte">
              <h3>Entrée de la liste</h3>
              <dl className="details">
                <dt>Nom sur la liste</dt>
                <dd>
                  <strong>{a.correspondance.nom_liste}</strong>{' '}
                  <span className={`pastille ${a.correspondance.niveau === 'FORTE' ? 'pastille-erreur' : 'pastille-avert'}`}>
                    correspondance {a.correspondance.niveau === 'FORTE' ? 'forte' : 'possible'}
                  </span>
                </dd>
                <dt>Liste</dt>
                <dd>
                  {a.correspondance.liste === 'SANCTIONS' ? 'Sanctions' : 'Personnes politiquement exposées'} · {a.correspondance.source}
                  {a.correspondance.reference && ` · réf. ${a.correspondance.reference}`}
                </dd>
                {a.correspondance.date_naissance && (
                  <>
                    <dt>Né(e) le</dt>
                    <dd>{a.correspondance.date_naissance.split('-').reverse().join('/')}</dd>
                  </>
                )}
                {a.correspondance.fonction && (
                  <>
                    <dt>Fonction</dt>
                    <dd>{a.correspondance.fonction}</dd>
                  </>
                )}
                {a.correspondance.nationalite && (
                  <>
                    <dt>Nationalité</dt>
                    <dd>{a.correspondance.nationalite}</dd>
                  </>
                )}
              </dl>
              <p className="doux">
                <Link to={`/emf/clients/${a.client_uid}`}>Voir la fiche du client</Link> pour comparer avec sa pièce d’identité. Un homonyme se classe
                sans suite, en indiquant ce qui le distingue.
              </p>
            </div>
          )}
          {a.operations.length > 0 && (
          <div className="carte">
            <h3>Opérations concernées</h3>
            <div className="carte-tableau">
              <table className="tableau tableau-compact">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Opération</th>
                    <th>Montant</th>
                    <th>Contrepartie</th>
                  </tr>
                </thead>
                <tbody>
                  {a.operations.map((o) => (
                    <tr key={o.id}>
                      <td className="nowrap">{dateHeure(o.date)}</td>
                      <td>{LIBELLES_TYPE_OP[o.type]}</td>
                      <td className="nowrap">{formaterFcfa(o.montant)}</td>
                      <td>{o.contrepartie ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          )}
          <div className="carte">
            <h3>Historique de l’analyse</h3>
            {historique.length === 0 ? (
              <p className="doux">Pas encore examinée.</p>
            ) : (
              <ol className="fil">
                {historique.map((e) => (
                  <li key={e.id} className="message auteur-support">
                    <div className="message-entete">
                      <strong>{e.auteur_nom}</strong>
                      <span className="doux message-date">{formaterDateHeure(e.le)}</span>
                    </div>
                    <p>{e.contenu}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div className="pile">
          <div className="carte">
            <h3>Client</h3>
            <p>
              <Link to={`/emf/clients/${a.client_uid}`}>{a.client_nom}</Link>
            </p>
            <p className="doux">Fiche client, pièces d’identité et historique KYC : utiles pour juger de la cohérence avec son activité.</p>
          </div>
          <div className="carte carte-decision">
            <h3>Décision</h3>
            {!ouverte && (
              <p>
                {a.statut === 'CLASSEE' ? `Classée sans suite : ${a.motif_classement}` : 'Déclaration de soupçon rédigée (onglet « Déclarations »).'}
                <br />
                <span className="doux">
                  par {a.analyste_nom}, le {formaterDateHeure(a.cloturee_le)}. L’alerte est figée.
                </span>
              </p>
            )}
            {a.statut === 'NOUVELLE' && (
              <div className="boutons-actions">
                <button type="button" className="btn btn-primaire" onClick={() => executer(() => prendreEnCharge(a, nom), 'Alerte prise en charge.')}>
                  Prendre en charge l’analyse
                </button>
              </div>
            )}
            {a.statut === 'EN_ANALYSE' &&
              (action ? (
                <CarteEdition
                  titre={action === 'NOTE' ? 'Note d’analyse' : action === 'CLASSER' ? 'Classer sans suite' : 'Déclaration de soupçon à l’ANIF'}
                  onAnnuler={() => setAction(null)}
                  onValider={async () => {
                    setTentative(true);
                    if (texte.trim().length < minimum) return false;
                    if (action === 'NOTE') return executer(() => ajouterNote(a, texte, nom), 'Note ajoutée.');
                    if (action === 'CLASSER') return executer(() => classer(a, texte, nom), 'Alerte classée sans suite.', true);
                    return executer(() => declarer(a, texte, nom), 'Déclaration de soupçon rédigée : elle est à transmettre à l’ANIF.', true);
                  }}
                >
                  <div className="champ">
                    <label htmlFor="texte-conformite">
                      {action === 'NOTE'
                        ? 'Ce que vous avez vérifié'
                        : action === 'CLASSER'
                          ? 'Pourquoi l’opération est justifiée (20 caractères minimum)'
                          : 'Exposé des faits (50 caractères minimum)'}
                    </label>
                    <textarea id="texte-conformite" rows={action === 'DECLARER' ? 12 : 4} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={10000} />
                    {tentative && texte.trim().length < minimum && <span className="champ-message erreur">{minimum} caractères minimum.</span>}
                  </div>
                </CarteEdition>
              ) : (
                <div className="boutons-actions">
                  <button type="button" className="btn btn-secondaire" onClick={() => ouvrir('NOTE')}>
                    Ajouter une note
                  </button>
                  <button type="button" className="btn btn-secondaire" onClick={() => ouvrir('CLASSER')}>
                    Classer sans suite
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => ouvrir('DECLARER')}>
                    Déclarer à l’ANIF
                  </button>
                </div>
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}
