import type { ReactNode } from 'react';
import { Barres, Colonnes, Lignes } from '../../../components/Graphiques';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { formatCompact, formaterFcfa } from '../../../lib/format';
import { libelleMois, type SyntheseFinanciere, type TotalMois } from '../../../services/indicateursFinanciers';
import { LIBELLES_CATEGORIE, type Reclamation } from '../../../services/reclamations';
import { cumulParSemaine, parNiveau, parSemaine, type Periode } from '../../../services/tableauDeBord';
import type { ClientResume } from '../../../services/tableauDeBordDonnees';

/**
 * Statistiques du tableau de bord NTÊMO, rangées par thème : argent, clients, réclamations.
 * En lignes : ce qui évolue et se compare. En bâtons : ce qui se compte par période. En barres : les classements.
 */

const LIBELLES_NIVEAU = ['Niveau 0 · inscrit', 'Niveau 1 · téléphone vérifié', 'Niveau 2 · pièce validée', 'Niveau 3 · renforcé'];
const jourMois = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);
/** Un libellé sur… : cinq ou six libellés par graphique, quelle que soit la période. */
const pas = (n: number) => Math.max(1, Math.round(n / 5));
/** Date gardée si elle tombe dans la période (l'historique d'avant `du` compte dans un total cumulé). */
const dans = (d: string | null, p: Periode) => (d && d >= p.du && d <= p.au ? d : null);
const pluriel = (n: number, mot: string) => `${n.toLocaleString('fr-FR')} ${mot}${n > 1 ? 's' : ''}`;

function Theme({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="theme-statistiques">
      <h3>{titre}</h3>
      <div className="grille-statistiques">{children}</div>
    </div>
  );
}

/** Source illisible : la place du graphique reste visible et dit pourquoi. */
function Indisponible({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="carte">
      <EtatVide icone="trend" titre={titre}>
        {children}
      </EtatVide>
    </div>
  );
}

const sansAcces = 'Ces données sont illisibles pour le moment.';

function CourbeArgent({ ind }: { ind: SyntheseFinanciere }) {
  return (
    <div className="carte">
      <Lignes
        titre="Argent déposé et retiré par mois"
        entete="Mois"
        labelTous={ind.parMois.length > 6 ? 2 : 1}
        series={['Dépôts', 'Retraits']}
        format={formatCompact}
        formatDetail={formaterFcfa}
        points={ind.parMois.map((m) => ({ libelle: libelleMois(m.mois, true), titre: libelleMois(m.mois), valeurs: [m.entrees, m.sorties] }))}
      />
    </div>
  );
}

function CourbeClients({ clients, periode }: { clients: ClientResume[]; periode: Periode }) {
  return (
    <div className="carte">
      <Lignes
        titre="Total des clients inscrits"
        entete="Semaine du"
        series={['Clients inscrits']}
        labelTous={pas(periode.nbSemaines)}
        points={cumulParSemaine(
          clients.filter((c) => !c.inscrit_le || c.inscrit_le <= periode.au).map((c) => c.inscrit_le),
          periode.au,
          periode.nbSemaines,
        ).map((s) => ({ libelle: jourMois(s.semaine), titre: `Semaine du ${jourMois(s.semaine)}`, valeurs: [s.total] }))}
      />
    </div>
  );
}

function BatonsInscriptions({ clients, periode }: { clients: ClientResume[]; periode: Periode }) {
  return (
    <div className="carte">
      <Colonnes
        titre={`Inscriptions par semaine (${pluriel(periode.nbSemaines, 'semaine')})`}
        entete={['Semaine du', 'Inscriptions']}
        labelTous={pas(periode.nbSemaines)}
        points={parSemaine(
          clients.map((c) => (periode.datee ? dans(c.inscrit_le, periode) : c.inscrit_le)),
          periode.au,
          periode.nbSemaines,
        ).map((s) => ({
          libelle: jourMois(s.semaine),
          valeur: s.nombre,
          detail: `Semaine du ${jourMois(s.semaine)} : ${pluriel(s.nombre, 'inscription')}`,
        }))}
      />
    </div>
  );
}

/** Les deux graphiques de la vue d'ensemble : une courbe, des bâtons. */
export function ApercuStatistiques({
  argent,
  ind,
  clients,
  periode,
}: {
  argent: boolean;
  ind: SyntheseFinanciere | null | undefined;
  clients: ClientResume[] | null;
  periode: Periode;
}) {
  return (
    <div className="grille-statistiques">
      {argent && ind && <CourbeArgent ind={ind} />}
      {argent && ind === undefined && (
        <div className="carte">
          <Chargement />
        </div>
      )}
      {argent && ind === null && <Indisponible titre="Argent déposé et retiré">Le registre des opérations ne répond pas.</Indisponible>}
      {!argent && clients && <CourbeClients clients={clients} periode={periode} />}
      {clients ? <BatonsInscriptions clients={clients} periode={periode} /> : argent && <Indisponible titre="Inscriptions par semaine">{sansAcces}</Indisponible>}
    </div>
  );
}

const parMois = (mois: TotalMois[], lire: (m: TotalMois) => number, detail: string) =>
  mois.map((m) => ({ libelle: libelleMois(m.mois, true), valeur: lire(m), detail: `${libelleMois(m.mois)} : ${formaterFcfa(lire(m))} ${detail}` }));

/** Les montants viennent du registre : s'il ne répond pas, la place des graphiques reste visible et l'explique. */
export function StatistiquesArgent({ ind }: { ind: SyntheseFinanciere | null | undefined }) {
  if (!ind)
    return (
      <Theme titre="Argent">
        <div className="carte">
          {ind === undefined ? (
            <Chargement />
          ) : (
            <EtatVide icone="trend" titre="Graphiques financiers indisponibles">
              Le registre des opérations ne répond pas. Dépôts, retraits, cotisations et revenus s’afficheront ici dès son retour.
            </EtatVide>
          )}
        </div>
      </Theme>
    );
  return (
    <Theme titre="Argent">
      <CourbeArgent ind={ind} />
      <div className="carte">
        <Colonnes
          titre="Cotisations par mois (tontines et collectes)"
          entete={['Mois', 'Cotisations (FCFA)']}
          labelTous={ind.parMois.length > 6 ? 2 : 1}
          format={formatCompact}
          points={parMois(ind.parMois, (m) => m.cotisations, 'cotisés')}
        />
      </div>
      <div className="carte">
        <Colonnes
          titre="Revenus NTÊMO facturés par mois (HT)"
          entete={['Mois', 'Revenus HT (FCFA)']}
          labelTous={ind.parMois.length > 6 ? 2 : 1}
          format={formatCompact}
          points={parMois(ind.parMois, (m) => m.revenus_ht, 'facturés HT')}
        />
      </div>
    </Theme>
  );
}

/** `total` ajoute la courbe du total, pour les rôles qui n'ont pas les graphiques financiers. */
export function StatistiquesClients({
  clients,
  periode,
  ind,
  total,
}: {
  clients: ClientResume[] | null;
  periode: Periode;
  ind: SyntheseFinanciere | null | undefined;
  total: boolean;
}) {
  if (!clients)
    return (
      <Theme titre="Clients">
        <Indisponible titre="Graphiques des clients indisponibles">{sansAcces}</Indisponible>
      </Theme>
    );
  return (
    <Theme titre="Clients">
      {total && <CourbeClients clients={clients} periode={periode} />}
      <BatonsInscriptions clients={clients} periode={periode} />
      {ind && (
        <div className="carte">
          <Colonnes
            titre="Clients actifs par mois (au moins une opération réussie)"
            entete={['Mois', 'Clients actifs']}
            labelTous={ind.parMois.length > 6 ? 2 : 1}
            points={ind.parMois.map((m) => ({
              libelle: libelleMois(m.mois, true),
              valeur: m.clients_actifs,
              detail: `${libelleMois(m.mois)} : ${pluriel(m.clients_actifs, 'client')} actif${m.clients_actifs > 1 ? 's' : ''}`,
            }))}
          />
        </div>
      )}
      <div className="carte">
        <Barres
          titre="Clients par niveau de vérification d’identité"
          entete={['Niveau', 'Clients']}
          points={parNiveau(clients.map((c) => c.niveau_kyc)).map((n) => ({
            libelle: LIBELLES_NIVEAU[n.niveau],
            valeur: n.nombre,
            detail: `${LIBELLES_NIVEAU[n.niveau]} : ${pluriel(n.nombre, 'client')}`,
          }))}
        />
      </div>
    </Theme>
  );
}

export function StatistiquesReclamations({ reclamations, periode }: { reclamations: Reclamation[] | null; periode: Periode }) {
  if (!reclamations)
    return (
      <Theme titre="Réclamations">
        <Indisponible titre="Graphiques des réclamations indisponibles">{sansAcces}</Indisponible>
      </Theme>
    );
  const compte = new Map<string, number>();
  for (const r of reclamations) compte.set(LIBELLES_CATEGORIE[r.categorie], (compte.get(LIBELLES_CATEGORIE[r.categorie]) ?? 0) + 1);
  const categories = [...compte].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return (
    <Theme titre="Réclamations">
      <div className="carte">
        <Colonnes
          titre="Réclamations reçues par semaine"
          entete={['Semaine du', 'Réclamations']}
          labelTous={pas(periode.nbSemaines)}
          points={parSemaine(
            reclamations.map((r) => r.created_at?.toDate().toISOString().slice(0, 10) ?? null),
            periode.au,
            periode.nbSemaines,
          ).map((s) => ({
            libelle: jourMois(s.semaine),
            valeur: s.nombre,
            detail: `Semaine du ${jourMois(s.semaine)} : ${pluriel(s.nombre, 'réclamation')}`,
          }))}
        />
      </div>
      <div className="carte">
        {categories.length === 0 ? (
          <EtatVide icone="message" titre="Réclamations par motif">
            Aucune réclamation enregistrée.
          </EtatVide>
        ) : (
          <Barres
            titre="Réclamations par motif"
            entete={['Motif', 'Réclamations']}
            points={categories.map(([libelle, valeur]) => ({ libelle, valeur, detail: `${libelle} : ${pluriel(valeur, 'réclamation')}` }))}
          />
        )}
      </div>
    </Theme>
  );
}
