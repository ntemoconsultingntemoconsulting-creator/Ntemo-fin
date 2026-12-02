import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, type Timestamp } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { estRole, ROLE_LIBELLES, type Role } from '../../auth/roles';
import { UiIcon } from '../../components/UiIcon';
import { formaterDateHeure } from '../../lib/format';

interface MembrePersonnel {
  uid: string;
  nom?: string;
  prenoms?: string;
  email: string;
  fonction?: string;
  organisation: 'NTEMO' | 'EMF' | 'EXTERNE';
  emf_id: string | null;
  roles: Role[];
  statut: 'INVITE' | 'ACTIF' | 'DESACTIVE';
  updated_at?: Timestamp;
}

const LIBELLES_ORGANISATION = { NTEMO: 'NTÊMO', EMF: 'EMF', EXTERNE: 'Externe' } as const;
const CLASSES_STATUT = { ACTIF: 'pastille-ok', INVITE: 'pastille-info', DESACTIVE: 'pastille-off' } as const;
const LIBELLES_STATUT = { ACTIF: 'Actif', INVITE: 'Invité', DESACTIVE: 'Désactivé' } as const;

type FiltreOrganisation = 'TOUS' | MembrePersonnel['organisation'];

export function PersonnelPage() {
  const [membres, setMembres] = useState<MembrePersonnel[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [organisation, setOrganisation] = useState<FiltreOrganisation>('TOUS');
  const [voirDesactives, setVoirDesactives] = useState(false);

  useEffect(() => {
    if (!db) return;
    getDocs(collection(db, 'personnel'))
      .then((snap) => {
        const liste = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            ...data,
            roles: Array.isArray(data.roles) ? data.roles.filter(estRole) : [],
          } as MembrePersonnel;
        });
        liste.sort((a, b) => `${a.nom ?? ''}${a.prenoms ?? ''}`.localeCompare(`${b.nom ?? ''}${b.prenoms ?? ''}`, 'fr'));
        setMembres(liste);
      })
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger le personnel. Vérifiez vos droits ou votre connexion.');
      })
      .finally(() => setChargement(false));
  }, []);

  const filtres = useMemo(() => {
    const r = recherche.trim().toLowerCase();
    return membres.filter(
      (m) =>
        (voirDesactives || m.statut !== 'DESACTIVE') &&
        (organisation === 'TOUS' || m.organisation === organisation) &&
        (!r || [m.nom, m.prenoms, m.email, m.emf_id].some((v) => v?.toLowerCase().includes(r))),
    );
  }, [membres, recherche, organisation, voirDesactives]);

  const actifs = membres.filter((m) => m.statut === 'ACTIF').length;
  const invites = membres.filter((m) => m.statut === 'INVITE').length;
  const ntemo = membres.filter((m) => m.organisation === 'NTEMO' && m.statut !== 'DESACTIVE').length;

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Personnel et rôles</h1>
          <p className="sous-titre">
            Comptes d’accès aux interfaces web : NTÊMO, EMF partenaires et auditeurs.
          </p>
        </div>
      </div>

      <div className="grille-indicateurs grille-indicateurs-larges" style={{ marginBottom: '1rem' }}>
        <div className="carte indicateur indicateur-principal">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Comptes actifs</span>
            <span className="indicateur-icone">
              <UiIcon nom="users" taille={18} />
            </span>
          </div>
          <strong>{actifs}</strong>
          <span className="indicateur-meta">sur {membres.length} compte(s) enregistré(s)</span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Équipe NTÊMO</span>
            <span className="indicateur-icone">
              <UiIcon nom="shield" taille={18} />
            </span>
          </div>
          <strong>{ntemo}</strong>
          <span className="indicateur-meta">administrateurs et support</span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Invitations en attente</span>
            <span className="indicateur-icone indicateur-icone-vert">
              <UiIcon nom="clock" taille={18} />
            </span>
          </div>
          <strong>{invites}</strong>
          <span className="indicateur-meta">première connexion attendue</span>
        </div>
      </div>

      <div className="carte carte-info">
        <p className="titre-avec-icone">
          <UiIcon nom="info" taille={18} />
          <span>
            <strong>Ajouter ou modifier un rôle</strong> se fait pour l’instant avec l’outil
            d’administration (la modification depuis cet écran arrivera avec les Cloud Functions) :
          </span>
        </p>
        <pre>
          node admin-tools/definir-role.mjs --projet &lt;ID&gt; --email &lt;email&gt; --roles GESTIONNAIRE_EMF --emf &lt;id_emf&gt; --prenoms … --nom …
        </pre>
      </div>

      <div className="barre-filtres">
        <div className="champ-recherche">
          <UiIcon nom="search" taille={16} />
          <input
            type="search"
            placeholder="Rechercher un nom, un e-mail, un EMF…"
            aria-label="Rechercher"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
          />
        </div>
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
        <label className="case">
          <input type="checkbox" checked={voirDesactives} onChange={(e) => setVoirDesactives(e.target.checked)} />
          Afficher les désactivés
        </label>
      </div>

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
            </tr>
          </thead>
          <tbody>
            {filtres.map((m) => (
              <tr key={m.uid}>
                <td>
                  <strong>{[m.prenoms, m.nom].filter(Boolean).join(' ') || '—'}</strong>
                  <div className="doux">{m.email}</div>
                  {m.fonction && <div className="doux">{m.fonction}</div>}
                </td>
                <td>
                  {LIBELLES_ORGANISATION[m.organisation] ?? m.organisation}
                  {m.emf_id && <div className="doux">{m.emf_id}</div>}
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
              </tr>
            ))}
            {!chargement && filtres.length === 0 && !erreur && (
              <tr>
                <td colSpan={5} className="vide">Aucun membre ne correspond.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="pied-tableau">
        {chargement ? <span className="doux">Chargement…</span> : <span className="doux">{filtres.length} membre(s)</span>}
      </div>
    </section>
  );
}
