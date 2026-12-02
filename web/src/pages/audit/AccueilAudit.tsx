import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { CarteIndicateur } from '../../components/CarteIndicateur';
import { Colonnes } from '../../components/Graphiques';
import { db } from '../../firebase/config';
import type { AlerteLbc, Declaration } from '../../services/conformite';
import { journalSurPeriode, type EntreeJournal } from '../../services/journal';
import { listerReclamations, type Reclamation } from '../../services/reclamations';
import { indicateurs } from '../../services/reclamationsRegles';
import { aujourdhui } from '../../services/referentielEmf';
import { lundi, parSemaine } from '../../services/tableauDeBord';

const jourMois = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);

interface Donnees {
  journal: EntreeJournal[] | null;
  alertes: AlerteLbc[] | null;
  declarations: Declaration[] | null;
  reclamations: Reclamation[] | null;
}

async function lireTout<T>(nom: string): Promise<T[]> {
  if (!db) throw new Error('Firebase non configuré');
  const snap = await getDocs(collection(db, nom));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T);
}

/** Accueil de l'auditeur : l'activité contrôlable en un coup d'œil, et les accès au journal et aux rapports. */
export function AccueilAudit() {
  const { session } = useAuth();
  const [jour] = useState(aujourdhui);
  const [maintenant] = useState(() => new Date());
  const [d, setD] = useState<Donnees | null>(null);

  useEffect(() => {
    // 12 semaines complètes, depuis le lundi de la plus ancienne.
    const debut = new Date(`${lundi(jour)}T00:00:00+01:00`);
    debut.setUTCDate(debut.getUTCDate() - 7 * 11);
    void Promise.allSettled([
      journalSurPeriode(debut, new Date(maintenant.getTime() + 60_000)),
      lireTout<AlerteLbc>('alertes_lbc'),
      lireTout<Declaration>('declarations_soupcon'),
      listerReclamations(),
    ]).then(([j, a, dec, r]) => {
      const v = <T,>(x: PromiseSettledResult<T>) => (x.status === 'fulfilled' ? x.value : null);
      setD({ journal: v(j), alertes: v(a), declarations: v(dec), reclamations: v(r) });
    });
  }, [jour, maintenant]);

  const calc = useMemo(() => {
    if (!d) return null;
    const jourDe = (e: EntreeJournal) =>
      e.horodatage ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(e.horodatage.toDate()) : null;
    const il30 = new Date(maintenant.getTime() - 30 * 86_400_000);
    return {
      semaines: parSemaine((d.journal ?? []).map(jourDe), jour),
      actions30: (d.journal ?? []).filter((e) => e.horodatage && e.horodatage.toDate() >= il30).length,
      alertesOuvertes: (d.alertes ?? []).filter((a) => a.statut === 'NOUVELLE' || a.statut === 'EN_ANALYSE').length,
      aTransmettre: (d.declarations ?? []).filter((x) => x.statut === 'PREPAREE').length,
      transmises: (d.declarations ?? []).filter((x) => x.statut === 'TRANSMISE').length,
      rec: d.reclamations
        ? indicateurs(
            d.reclamations.map((r) => ({ statut: r.statut, creeLe: r.created_at?.toDate() ?? maintenant, resolueLe: r.resolue_le?.toDate() ?? null })),
            maintenant,
          )
        : null,
    };
  }, [d, jour, maintenant]);

  const prenom = session?.fiche?.prenoms ?? '';

  return (
    <section>
      <h1>Bonjour{prenom ? ` ${prenom}` : ''}</h1>
      <p className="sous-titre">Espace d’audit · accès en lecture seule à l’ensemble de la plateforme</p>
      {!calc && <p className="doux">Chargement…</p>}

      {calc && d && (
        <div className="pile">
          <div className="grille-indicateurs grille-indicateurs-larges">
            {d.journal && (
              <CarteIndicateur titre="Journal d’audit" icone="activity" valeur={calc.actions30} meta="actions journalisées en 30 jours" principal />
            )}
            {d.alertes && (
              <CarteIndicateur titre="Alertes LBC" icone="shield" valeur={calc.alertesOuvertes} meta="alertes anti-blanchiment en cours de traitement (tous EMF)" />
            )}
            {d.declarations && (
              <CarteIndicateur
                titre="Déclarations ANIF"
                icone="alert"
                valeur={calc.aTransmettre}
                meta={`déclarations de soupçon rédigées mais pas encore transmises · ${calc.transmises} transmises`}
                alerte={calc.aTransmettre > 0}
              />
            )}
            {calc.rec && (
              <CarteIndicateur
                titre="Réclamations < 48 h"
                icone="clock"
                valeur={calc.rec.tauxDansLeDelai === null ? '—' : `${calc.rec.tauxDansLeDelai} %`}
                meta={`réclamations résolues sous 48 h · ${calc.rec.enRetard} en retard`}
                alerte={calc.rec.enRetard > 0}
                iconeVerte
              />
            )}
          </div>

          {d.journal && (
            <div className="carte">
              <Colonnes
                titre="Actions journalisées par semaine (12 dernières semaines)"
                entete={['Semaine du', 'Actions']}
                points={calc.semaines.map((s) => ({
                  libelle: jourMois(s.semaine),
                  valeur: s.nombre,
                  detail: `Semaine du ${jourMois(s.semaine)} : ${s.nombre} action${s.nombre > 1 ? 's' : ''}`,
                }))}
              />
            </div>
          )}

          <div className="grille-rapports">
            <Link to="/audit/registre" className="carte carte-module">
              <strong>Registre financier</strong>
              <span>Opérations, rapprochements quotidiens et factures en lecture seule.</span>
            </Link>
            <Link to="/audit/journal" className="carte carte-module">
              <strong>Journal d’audit</strong>
              <span>Consulter chaque action, avec les valeurs avant et après.</span>
            </Link>
            <Link to="/audit/rapports" className="carte carte-module">
              <strong>Rapports</strong>
              <span>Exporter le journal, les alertes, les déclarations et les réclamations (CSV).</span>
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
