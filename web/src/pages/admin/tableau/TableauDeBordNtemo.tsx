import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { Barres, Colonnes } from '../../../components/Graphiques';
import { FinancesNtemo } from '../../../components/IndicateursFinanciers';
import { UiIcon } from '../../../components/UiIcon';
import { indicateurs as indicateursReclamations, formaterDuree } from '../../../services/reclamationsRegles';
import { aujourdhui } from '../../../services/referentielEmf';
import { parNiveau, parSemaine, part } from '../../../services/tableauDeBord';
import { LIBELLES_ETAT_TACHE, suiviTaches, TACHES } from '../../../services/tachesRegles';
import { chargerTableau, type DonneesTableau } from '../../../services/tableauDeBordDonnees';

const LIBELLES_NIVEAU = ['Niveau 0 · inscrit', 'Niveau 1 · téléphone vérifié', 'Niveau 2 · pièce validée', 'Niveau 3 · renforcé'];
const jourMois = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);

/** Tableau de bord NTÊMO [ADM-05, cahier § 1.3] : l'essentiel de la plateforme sur une page. */
export function TableauDeBordNtemo() {
  const { session } = useAuth();
  const [jour] = useState(aujourdhui);
  const [maintenant] = useState(() => new Date());
  const [d, setD] = useState<DonneesTableau | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    chargerTableau(jour)
      .then(setD)
      .catch(() => setErreur(true));
  }, [jour]);

  const calc = useMemo(() => {
    if (!d) return null;
    const clients = d.clients ?? [];
    const il30 = new Date(`${jour}T00:00:00Z`);
    il30.setUTCDate(il30.getUTCDate() - 30);
    const depuis30 = il30.toISOString().slice(0, 10);
    const rec = d.reclamations
      ? indicateursReclamations(
          d.reclamations.map((r) => ({ statut: r.statut, creeLe: r.created_at?.toDate() ?? maintenant, resolueLe: r.resolue_le?.toDate() ?? null })),
          maintenant,
        )
      : null;
    const tontinesActives = (d.tontines ?? []).filter((t) => t.tontine.statut === 'EN_COURS');
    const echues = tontinesActives.flatMap((t) => t.etat?.cotisations.filter((c) => !['A_VENIR', 'NON_DUE', 'A_PAYER'].includes(c.statut)) ?? []);
    const defauts = echues.filter((c) => c.statut !== 'PAYEE').length;
    const parEmf = (d.emfs ?? []).map((e) => ({
      emf: e,
      clients: clients.filter((c) => c.emf_id === e.code).length,
      verifies: clients.filter((c) => c.emf_id === e.code && c.niveau_kyc >= 2).length,
      tontines: tontinesActives.filter((t) => t.tontine.emf_id === e.code).length,
      reclamations: (d.reclamations ?? []).filter((r) => r.emf_id === e.code && !['RESOLUE', 'REJETEE', 'CLOTUREE'].includes(r.statut)).length,
      validations: (d.validations ?? []).filter((v) => v.emf_id === e.code && v.statut === 'EN_ATTENTE' && v.expire_le > maintenant).length,
    }));
    return {
      clients,
      nouveaux30: clients.filter((c) => c.inscrit_le && c.inscrit_le >= depuis30).length,
      verifies: clients.filter((c) => c.niveau_kyc >= 2).length,
      semaines: parSemaine(clients.map((c) => c.inscrit_le), jour),
      niveaux: parNiveau(clients.map((c) => c.niveau_kyc)),
      rec,
      tontinesActives,
      aRisque: tontinesActives.filter((t) => t.etat?.membres.some((m) => m.risque_eleve)),
      tauxDefaut: part(defauts, echues.length),
      validationsEnAttente: d.validations ? d.validations.filter((v) => v.statut === 'EN_ATTENTE' && v.expire_le > maintenant).length : null,
      parEmf,
      taches: d.executions ? suiviTaches(d.executions, maintenant).filter((t) => t.anormal) : [],
    };
  }, [d, jour, maintenant]);

  const prenom = session?.fiche?.prenoms ?? '';

  return (
    <section className="dashboard">
      <div className="entete-dashboard">
        <div>
          <h1>Bonjour{prenom ? ` ${prenom}` : ''}</h1>
          <p className="sous-titre">Tableau de bord de la plateforme · données au {jourMois(jour)}/{jour.slice(0, 4)}</p>
        </div>
        <div className="actions-rapides">
          <Link to="/admin/emf" className="btn btn-primaire">
            <UiIcon nom="building" taille={16} />
            <span>EMF partenaires</span>
          </Link>
          <Link to="/admin/operations" className="btn btn-secondaire">
            <UiIcon nom="activity" taille={16} />
            <span>Supervision</span>
          </Link>
          <Link to="/admin/facturation" className="btn btn-secondaire">
            <UiIcon nom="wallet" taille={16} />
            <span>Facturation</span>
          </Link>
        </div>
      </div>

      {erreur && <p className="alerte alerte-erreur">Impossible de charger le tableau de bord.</p>}
      {!calc && !erreur && <p className="doux">Chargement…</p>}

      {calc && d && (
        <div className="pile">
          {/* Points d'attention : ce qui demande une action aujourd'hui. */}
          {((calc.rec?.enRetard ?? 0) > 0 || calc.aRisque.length > 0 || (calc.validationsEnAttente ?? 0) > 0 || calc.taches.length > 0) && (
            <div className="carte carte-attention">
              <h2 className="titre-avec-icone">
                <UiIcon nom="alert" taille={18} />
                <span>À surveiller aujourd’hui</span>
              </h2>
              <ul>
                {calc.taches.map((t) => (
                  <li key={t.tache}>
                    <Link to="/admin/operations?onglet=taches">{TACHES[t.tache].libelle}</Link> : {LIBELLES_ETAT_TACHE[t.etat].toLowerCase()}
                  </li>
                ))}
                {(calc.rec?.enRetard ?? 0) > 0 && (
                  <li>
                    <Link to="/admin/reclamations">{calc.rec!.enRetard} réclamation(s) en retard</Link> sur le délai de 48 h
                  </li>
                )}
                {calc.aRisque.length > 0 && (
                  <li>
                    {calc.aRisque.length} tontine(s) à risque : un membre déjà servi ne paie plus ({calc.aRisque.map((t) => t.tontine.nom).join(', ')})
                  </li>
                )}
                {(calc.validationsEnAttente ?? 0) > 0 && <li>{calc.validationsEnAttente} demande(s) en attente de signature dans les EMF</li>}
              </ul>
            </div>
          )}

          <div className="grille-indicateurs grille-indicateurs-larges">
            {d.clients && (
              <div className="carte indicateur indicateur-principal">
                <div className="indicateur-entete">
                  <span className="indicateur-titre">Clients inscrits</span>
                  <span className="indicateur-icone">
                    <UiIcon nom="users" taille={18} />
                  </span>
                </div>
                <strong>{calc.clients.length.toLocaleString('fr-FR')}</strong>
                <span className="indicateur-meta">+{calc.nouveaux30} en 30 jours</span>
              </div>
            )}
            {d.clients && (
              <div className="carte indicateur">
                <div className="indicateur-entete">
                  <span className="indicateur-titre">Identité vérifiée</span>
                  <span className="indicateur-icone">
                    <UiIcon nom="shield" taille={18} />
                  </span>
                </div>
                <strong>{part(calc.verifies, calc.clients.length) ?? '—'} %</strong>
                <span className="indicateur-meta">{calc.verifies} client(s) KYC ≥ 2</span>
              </div>
            )}
            {d.emfs && (
              <div className={`carte indicateur ${!d.clients ? 'indicateur-principal' : ''}`}>
                <div className="indicateur-entete">
                  <span className="indicateur-titre">EMF partenaires</span>
                  <span className="indicateur-icone">
                    <UiIcon nom="building" taille={18} />
                  </span>
                </div>
                <strong>{d.emfs.filter((e) => e.statut === 'ACTIF').length}</strong>
                <span className="indicateur-meta">actifs · {d.emfs.filter((e) => e.statut === 'EN_ONBOARDING').length} en intégration</span>
              </div>
            )}
            {calc.rec && (
              <div className={`carte indicateur ${calc.rec.enRetard > 0 ? 'indicateur-alerte' : ''}`}>
                <div className="indicateur-entete">
                  <span className="indicateur-titre">Réclamations &lt; 48 h</span>
                  <span className="indicateur-icone">
                    <UiIcon nom="clock" taille={18} />
                  </span>
                </div>
                <strong>{calc.rec.tauxDansLeDelai === null ? '—' : `${calc.rec.tauxDansLeDelai} %`}</strong>
                <span className="indicateur-meta">
                  {calc.rec.ouvertes} en cours
                  {calc.rec.enRetard > 0 && <span className="texte-alerte"> · {calc.rec.enRetard} en retard</span>}
                  {calc.rec.delaiMoyenMinutes !== null && ` · moy. ${formaterDuree(calc.rec.delaiMoyenMinutes)}`}
                </span>
              </div>
            )}
            {d.tontines && (
              <div className={`carte indicateur ${(calc.tauxDefaut ?? 0) > 0 ? 'indicateur-alerte' : ''}`}>
                <div className="indicateur-entete">
                  <span className="indicateur-titre">Taux de défaut tontines</span>
                  <span className="indicateur-icone">
                    <UiIcon nom="alert" taille={18} />
                  </span>
                </div>
                <strong>{calc.tauxDefaut === null ? '—' : `${calc.tauxDefaut} %`}</strong>
                <span className="indicateur-meta">{calc.tontinesActives.length} tontine(s) en cours</span>
              </div>
            )}
          </div>

          {d.clients && (
            <div className="grille-graphiques">
              <div className="carte">
                <Colonnes
                  titre="Inscriptions par semaine (12 dernières semaines)"
                  entete={['Semaine du', 'Inscriptions']}
                  points={calc.semaines.map((s) => ({
                    libelle: jourMois(s.semaine),
                    valeur: s.nombre,
                    detail: `Semaine du ${jourMois(s.semaine)} : ${s.nombre} inscription${s.nombre > 1 ? 's' : ''}`,
                  }))}
                />
              </div>
              <div className="carte">
                <Barres
                  titre="Clients par niveau de vérification d’identité"
                  entete={['Niveau', 'Clients']}
                  points={calc.niveaux.map((n) => ({
                    libelle: LIBELLES_NIVEAU[n.niveau],
                    valeur: n.nombre,
                    detail: `${LIBELLES_NIVEAU[n.niveau]} : ${n.nombre} client${n.nombre > 1 ? 's' : ''}`,
                  }))}
                />
              </div>
            </div>
          )}

          {session?.roles.some((r) => r === 'SUPER_ADMIN' || r === 'ADMIN_NTEMO') && <FinancesNtemo jour={jour} noms={Object.fromEntries((d.emfs ?? []).map((e) => [e.code, e.sigle]))} />}

          {d.emfs && (
            <div className="carte">
              <div className="entete-carte">
                <h2>Par EMF partenaire</h2>
                <Link to="/admin/emf">Gérer les EMF</Link>
              </div>
              <div className="carte-tableau">
                <table className="tableau tableau-compact">
                  <thead>
                    <tr>
                      <th>EMF</th>
                      <th>Statut</th>
                      {d.clients && <th>Clients</th>}
                      {d.clients && <th>Identité vérifiée</th>}
                      {d.tontines && <th>Tontines en cours</th>}
                      {d.reclamations && <th>Réclamations en cours</th>}
                      {d.validations && <th>Validations en attente</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {calc.parEmf.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="vide">
                          Aucun EMF partenaire enregistré pour le moment.
                        </td>
                      </tr>
                    ) : (
                      calc.parEmf.map((l) => (
                        <tr key={l.emf.code}>
                          <td>
                            <strong>{l.emf.sigle}</strong>
                          </td>
                          <td>
                            <span className={`pastille ${l.emf.statut === 'ACTIF' ? 'pastille-ok' : 'pastille-avert'}`}>
                              {l.emf.statut === 'ACTIF' ? 'Actif' : l.emf.statut === 'EN_ONBOARDING' ? 'En intégration' : l.emf.statut}
                            </span>
                          </td>
                          {d.clients && <td>{l.clients}</td>}
                          {d.clients && <td>{l.clients ? `${l.verifies} (${part(l.verifies, l.clients)} %)` : '—'}</td>}
                          {d.tontines && <td>{l.tontines}</td>}
                          {d.reclamations && <td>{l.reclamations}</td>}
                          {d.validations && <td>{l.validations}</td>}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
