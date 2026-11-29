import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { Barres, Colonnes } from '../../../components/Graphiques';
import { indicateurs as indicateursReclamations, formaterDuree } from '../../../services/reclamationsRegles';
import { aujourdhui } from '../../../services/referentielEmf';
import { parNiveau, parSemaine, part } from '../../../services/tableauDeBord';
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
    };
  }, [d, jour, maintenant]);

  const prenom = session?.fiche?.prenoms ?? '';

  return (
    <section>
      <h1>Bonjour{prenom ? ` ${prenom}` : ''}</h1>
      <p className="sous-titre">Tableau de bord de la plateforme · données au {jourMois(jour)}/{jour.slice(0, 4)}</p>
      {erreur && <p className="alerte alerte-erreur">Impossible de charger le tableau de bord.</p>}
      {!calc && !erreur && <p className="doux">Chargement…</p>}

      {calc && d && (
        <div className="pile">
          {/* Points d'attention : ce qui demande une action aujourd'hui. */}
          {((calc.rec?.enRetard ?? 0) > 0 || calc.aRisque.length > 0 || (calc.validationsEnAttente ?? 0) > 0) && (
            <div className="carte carte-attention">
              <h2>À surveiller aujourd’hui</h2>
              <ul>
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
                <strong>{calc.clients.length.toLocaleString('fr-FR')}</strong>
                <span>clients inscrits · +{calc.nouveaux30} en 30 jours</span>
              </div>
            )}
            {d.clients && (
              <div className="carte indicateur">
                <strong>{part(calc.verifies, calc.clients.length) ?? '—'} %</strong>
                <span>identité vérifiée ({calc.verifies})</span>
              </div>
            )}
            {d.emfs && (
              <div className="carte indicateur">
                <strong>{d.emfs.filter((e) => e.statut === 'ACTIF').length}</strong>
                <span>EMF partenaires actifs · {d.emfs.filter((e) => e.statut === 'EN_ONBOARDING').length} en intégration</span>
              </div>
            )}
            {calc.rec && (
              <div className={`carte indicateur ${calc.rec.enRetard > 0 ? 'indicateur-alerte' : ''}`}>
                <strong>{calc.rec.tauxDansLeDelai === null ? '—' : `${calc.rec.tauxDansLeDelai} %`}</strong>
                <span>
                  réclamations résolues sous 48 h · {calc.rec.ouvertes} en cours
                  {calc.rec.enRetard > 0 && <span className="texte-alerte">, dont {calc.rec.enRetard} en retard</span>}
                  {calc.rec.delaiMoyenMinutes !== null && ` · délai moyen ${formaterDuree(calc.rec.delaiMoyenMinutes)}`}
                </span>
              </div>
            )}
            {d.tontines && (
              <div className={`carte indicateur ${(calc.tauxDefaut ?? 0) > 0 ? 'indicateur-alerte' : ''}`}>
                <strong>{calc.tauxDefaut === null ? '—' : `${calc.tauxDefaut} %`}</strong>
                <span>taux de défaut des tontines · {calc.tontinesActives.length} en cours</span>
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

          {d.emfs && (
            <div className="carte">
              <h2>Par EMF partenaire</h2>
              <div className="carte-tableau">
                <table className="tableau tableau-compact">
                  <thead>
                    <tr>
                      <th>EMF</th>
                      {d.clients && <th>Clients</th>}
                      {d.clients && <th>Identité vérifiée</th>}
                      {d.tontines && <th>Tontines en cours</th>}
                      {d.reclamations && <th>Réclamations en cours</th>}
                      {d.validations && <th>Validations en attente</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {calc.parEmf.map((l) => (
                      <tr key={l.emf.code}>
                        <td>
                          <strong>{l.emf.sigle}</strong>
                          <div className="doux">{l.emf.statut === 'ACTIF' ? 'Actif' : l.emf.statut === 'EN_ONBOARDING' ? 'En intégration' : l.emf.statut}</div>
                        </td>
                        {d.clients && <td>{l.clients}</td>}
                        {d.clients && <td>{l.clients ? `${l.verifies} (${part(l.verifies, l.clients)} %)` : '—'}</td>}
                        {d.tontines && <td>{l.tontines}</td>}
                        {d.reclamations && <td>{l.reclamations}</td>}
                        {d.validations && <td>{l.validations}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="carte carte-info">
            <h2>Indicateurs financiers</h2>
            <p>
              Encours d’épargne, volumes de dépôts et de retraits, revenus des commissions et des abonnements, utilisateurs actifs du mois et
              rétention à 3 mois : ils s’afficheront ici dès que le registre financier sera branché (étape 5). Ils seront calculés à partir
              des opérations réelles, et non estimés.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
