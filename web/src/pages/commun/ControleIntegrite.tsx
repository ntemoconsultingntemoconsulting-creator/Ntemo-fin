import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { aUnRole, ROLES } from '../../auth/roles';
import { Champ } from '../../components/Champ';
import { idCourt } from '../../lib/format';
import { LIBELLES_ANOMALIE, scellerManquantes, verifierJournal, type VerificationJournal } from '../../services/journal';
import { messageErreurRegistre } from '../../services/registre';

/** Contrôle de la chaîne de sceaux du journal : modification, suppression, sceau manquant. */
export function ControleIntegrite() {
  const { session } = useAuth();
  const peutSceller = !!session && aUnRole(session.roles, [ROLES.SUPER_ADMIN]);
  const [reference, setReference] = useState('');
  const [v, setV] = useState<VerificationJournal | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const ref = reference.trim().toLowerCase();
  const refValide = ref === '' || /^[0-9a-f]{64}$/.test(ref);

  const executer = async (avant?: () => Promise<unknown>) => {
    setEnvoi(true);
    setErreur(null);
    setV(null);
    try {
      await avant?.();
      setV(await verifierJournal(ref || null));
    } catch (e) {
      setErreur(messageErreurRegistre(e));
    } finally {
      setEnvoi(false);
    }
  };
  const alteree = !!v && (v.nb_anomalies > 0 || v.reference_trouvee === false);

  return (
    <div className={`carte pile ${alteree ? 'carte-attention' : ''}`} style={{ marginBottom: '1rem' }}>
      <h2>Contrôle d’intégrité</h2>
      <p className="doux">
        Le serveur scelle chaque entrée avec une empreinte qui dépend de la précédente : une entrée modifiée ou supprimée casse la chaîne.
      </p>
      <Champ
        libelle="Empreinte notée lors d’un contrôle précédent (facultatif)"
        valeur={reference}
        onChange={setReference}
        maxLength={64}
        erreur={refValide ? undefined : '64 caractères attendus (chiffres et lettres de a à f).'}
        aide="Elle doit se retrouver dans la chaîne. Sinon, la chaîne a été réécrite."
      />
      <div className="actions">
        <button type="button" className="btn btn-primaire" disabled={envoi || !refValide} onClick={() => void executer()}>
          {envoi ? 'Contrôle en cours…' : 'Vérifier le journal'}
        </button>
        {peutSceller && v && v.non_scellees > 0 && (
          <button type="button" className="btn btn-secondaire" disabled={envoi} onClick={() => void executer(scellerManquantes)}>
            Sceller les entrées en attente
          </button>
        )}
      </div>
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {v && (
        <div role="status" className="pile">
          {v.nb_anomalies > 0 ? (
            <>
              <p className="alerte alerte-erreur">
                <strong>{v.nb_anomalies} anomalie(s) détectée(s)</strong> sur {v.verifiees} entrée(s) scellée(s). Prévenez l’équipe technique et conservez ce résultat.
              </p>
              <ul className="liste-simple">
                {v.anomalies.map((a) => (
                  <li key={`${a.type}-${a.rang}`}>
                    Rang {a.rang} : {LIBELLES_ANOMALIE[a.type]}
                    {a.entree_id && (
                      <>
                        {' '}
                        <code className="badge-id" title={a.entree_id}>
                          {idCourt(a.entree_id)}
                        </code>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : v.verifiees > 0 ? (
            <p className="alerte alerte-succes">Chaîne intacte : {v.verifiees} entrée(s) scellée(s) vérifiée(s).</p>
          ) : (
            <p className="alerte alerte-avertissement">Aucune entrée scellée pour l’instant.</p>
          )}
          {v.reference_trouvee === true && <p className="alerte alerte-succes">L’empreinte notée se retrouve dans la chaîne.</p>}
          {v.reference_trouvee === false && (
            <p className="alerte alerte-erreur">L’empreinte notée est absente : la chaîne a été réécrite, ou l’empreinte est mal recopiée.</p>
          )}
          {v.non_scellees > 0 && (
            <p className="alerte alerte-avertissement">
              {v.non_scellees} entrée(s) sans sceau : antérieures au scellement, ou manquées. Leur contenu n’est pas encore protégé.
            </p>
          )}
          {v.en_attente > 0 && <p className="doux">{v.en_attente} entrée(s) récente(s) en cours de scellement.</p>}
          {v.tete.rang > 0 && (
            <p>
              Empreinte à noter hors de la plateforme (rang {v.tete.rang}) : <code style={{ overflowWrap: 'anywhere' }}>{v.tete.hash}</code>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
