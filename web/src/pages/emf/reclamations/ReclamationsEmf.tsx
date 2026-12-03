import { useCallback, useEffect, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { MessageModule } from '../../../components/Onglets';
import { formaterDateHeure } from '../../../lib/format';
import { messageErreurEcriture } from '../../../services/emf';
import {
  LIBELLES_CATEGORIE,
  LIBELLES_STATUT,
  envoyerMessage,
  lireReclamation,
  messages as lireMessages,
  reclamationsEscaladees,
  repondreCommeEmf,
  type MessageReclamation,
  type Reclamation,
} from '../../../services/reclamations';
import { useMessage } from '../../admin/plateforme/usePlateforme';
import { Delai, Fil, PastilleStatutReclamation, Redaction } from '../../commun/reclamations/Fil';
import { LitigeTontine } from '../../commun/groupes/LitigeTontine';
import { Chargement } from '../../../components/EtatVide';

/**
 * Réclamations escaladées à l'EMF : il ne voit que celles que le support NTÊMO lui a transmises,
 * et seulement pour ses clients. Il répond, ce qui renvoie la réclamation au support.
 */
export function ReclamationsEmf() {
  return (
    <Routes>
      <Route index element={<Liste />} />
      <Route path=":id" element={<Detail />} />
    </Routes>
  );
}

function Liste() {
  const { session } = useAuth();
  const [liste, setListe] = useState<Reclamation[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [maintenant] = useState(() => new Date());

  useEffect(() => {
    reclamationsEscaladees(session?.emfId ?? '')
      .then((l) =>
        // D'abord celles qui attendent une réponse de l'EMF, puis les plus récentes.
        setListe(
          [...l].sort(
            (a, b) =>
              Number(b.statut === 'ESCALADEE_EMF') - Number(a.statut === 'ESCALADEE_EMF') ||
              (b.escaladee_le?.toMillis() ?? 0) - (a.escaladee_le?.toMillis() ?? 0),
          ),
        ),
      )
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger les réclamations.');
      });
  }, [session?.emfId]);

  const enAttente = liste?.filter((r) => r.statut === 'ESCALADEE_EMF').length ?? 0;

  return (
    <section>
      <h1>Réclamations escaladées</h1>
      <p className="sous-titre">
        Réclamations de vos clients que le support NTÊMO vous a transmises pour vérification (SUP-04). Répondez pour les
        renvoyer au support, qui informe le client.
      </p>
      {erreur && <p className="alerte alerte-erreur">{erreur}</p>}
      {liste && enAttente > 0 && <p className="alerte alerte-avertissement">{enAttente} réclamation(s) attendent votre réponse.</p>}
      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Réclamation</th>
              <th>Client</th>
              <th>Statut</th>
              <th>Escaladée le</th>
              <th>Délai global</th>
            </tr>
          </thead>
          <tbody>
            {(liste ?? []).map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={r.id}>
                    <strong>{r.objet}</strong>
                  </Link>
                  <div className="doux">
                    {r.numero} · {LIBELLES_CATEGORIE[r.categorie]}
                  </div>
                </td>
                <td>{r.client_nom}</td>
                <td>
                  {r.statut === 'ESCALADEE_EMF' ? (
                    <span className="pastille pastille-avert">Réponse attendue</span>
                  ) : (
                    <PastilleStatutReclamation statut={r.statut} libelle={LIBELLES_STATUT[r.statut]} />
                  )}
                </td>
                <td className="nowrap">{formaterDateHeure(r.escaladee_le)}</td>
                <td className="nowrap">
                  <Delai creeLe={r.created_at} resolueLe={r.resolue_le} statut={r.statut} maintenant={maintenant} />
                </td>
              </tr>
            ))}
            {liste && liste.length === 0 && (
              <tr>
                <td colSpan={5} className="vide">Aucune réclamation escaladée.</td>
              </tr>
            )}
            {!liste && !erreur && (
              <tr>
                <td colSpan={5} className="vide"><Chargement /></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Detail() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const { message, signaler } = useMessage();
  const [rec, setRec] = useState<Reclamation | null | undefined>(undefined);
  const [fil, setFil] = useState<MessageReclamation[]>([]);
  const [reponse, setReponse] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [version, setVersion] = useState(0);
  const [maintenant] = useState(() => new Date());
  const auteur = session?.fiche ? `${session.fiche.prenoms} ${session.fiche.nom}` : 'EMF';

  useEffect(() => {
    let actif = true;
    Promise.all([lireReclamation(id), lireMessages(id)])
      .then(([r, m]) => {
        if (!actif) return;
        setRec(r);
        setFil(m);
      })
      .catch(() => actif && setRec(null));
    return () => {
      actif = false;
    };
  }, [id, version]);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  if (rec === undefined) return <Chargement />;
  if (!rec || rec.emf_id !== session?.emfId) {
    return (
      <section>
        <Link to=".." relative="path" className="retour">← Réclamations escaladées</Link>
        <p className="alerte alerte-erreur">Réclamation introuvable ou inaccessible.</p>
      </section>
    );
  }

  return (
    <section>
      <Link to=".." relative="path" className="retour">← Réclamations escaladées</Link>
      <div className="entete-page">
        <div>
          <h1>
            {rec.objet} <PastilleStatutReclamation statut={rec.statut} libelle={LIBELLES_STATUT[rec.statut]} />
          </h1>
          <p className="sous-titre">
            {rec.numero} · {rec.client_nom} · reçue le {formaterDateHeure(rec.created_at)} ·{' '}
            <Delai creeLe={rec.created_at} resolueLe={rec.resolue_le} statut={rec.statut} maintenant={maintenant} />
          </p>
        </div>
      </div>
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
          <div className="carte">
            <h3>Historique</h3>
            <Fil messages={fil} />
            {rec.statut !== 'CLOTUREE' && (
              <Redaction
                publicPossible={false}
                onEnvoyer={async (texte, _visibilite, fichiers) => {
                  try {
                    await envoyerMessage(rec.id, texte, 'EQUIPE', { type: 'EMF', nom: auteur }, fichiers);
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
          <div className="carte carte-avertissement-bord">
            <h3>Demande du support</h3>
            <p>{rec.motif_escalade}</p>
          </div>
          {rec.statut === 'ESCALADEE_EMF' ? (
            <div className="carte carte-decision">
              <h3>Votre réponse</h3>
              <div className="champ">
                <label htmlFor="reponse-emf">Résultat de votre vérification *</label>
                <textarea id="reponse-emf" rows={4} value={reponse} onChange={(e) => setReponse(e.target.value)} maxLength={2000} />
                <span className="champ-message">Transmise au support NTÊMO, qui informera le client.</span>
              </div>
              <div className="actions-formulaire">
                <button
                  type="button"
                  className="btn btn-primaire"
                  disabled={reponse.trim().length < 5 || envoi}
                  onClick={async () => {
                    setEnvoi(true);
                    try {
                      await repondreCommeEmf(rec, reponse, auteur);
                      setReponse('');
                      signaler('ok', 'Réponse envoyée : la réclamation est renvoyée au support.');
                      recharger();
                    } catch (e) {
                      signaler('erreur', messageErreurEcriture(e));
                    } finally {
                      setEnvoi(false);
                    }
                  }}
                >
                  {envoi ? 'Envoi…' : 'Répondre et renvoyer au support'}
                </button>
              </div>
            </div>
          ) : (
            rec.reponse_emf && (
              <div className="carte carte-info">
                <h3>Votre réponse</h3>
                <p>{rec.reponse_emf}</p>
              </div>
            )
          )}
        </div>
      </div>
    </section>
  );
}
