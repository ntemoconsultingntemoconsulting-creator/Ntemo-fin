import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { ROLES } from '../../../auth/roles';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Barres, Colonnes } from '../../../components/Graphiques';
import { FinancesEmf } from '../../../components/IndicateursFinanciers';
import { UiIcon } from '../../../components/UiIcon';
import { listerReleves } from '../../../services/facturation';
import { formaterDuree } from '../../../services/reclamationsRegles';
import { aujourdhui } from '../../../services/referentielEmf';
import { lireJournees } from '../../../services/registre';
import { decalerJour, parNiveau, parSemaine, part } from '../../../services/tableauDeBord';
import { chargerTableauEmf, type DonneesTableauEmf } from '../../../services/tableauEmfDonnees';
import { raisonDeNePasSigner } from '../../../services/validationsRegles';

const LIBELLES_NIVEAU = ['Niveau 0 · inscrit', 'Niveau 1 · téléphone vérifié', 'Niveau 2 · pièce validée', 'Niveau 3 · renforcé'];
const jourMois = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
/** Accord du verbe ou de l'adjectif : s(2, 'attend', 'attendent'). */
const s = (n: number, un: string, plusieurs: string) => (n > 1 ? plusieurs : un);

/** Tableau de bord du portail EMF : ce qui attend l'équipe aujourd'hui, puis l'activité de l'EMF. */
export function TableauDeBordEmf() {
  const { session } = useAuth();
  const [jour] = useState(aujourdhui);
  const [maintenant] = useState(() => new Date());
  const [d, setD] = useState<DonneesTableauEmf | null>(null);
  const [rappelsRegistre, setRappelsRegistre] = useState<{ aRapprocher: number; relevesAValider: number }>({ aRapprocher: 0, relevesAValider: 0 });
  const [erreur, setErreur] = useState(false);
  const emfId = session?.emfId ?? null;
  const roles = session?.roles;
  const uid = session?.utilisateur.uid ?? '';

  useEffect(() => {
    if (!emfId || !roles) return;
    chargerTableauEmf(emfId, roles, jour)
      .then(setD)
      .catch(() => setErreur(true));
    if (roles.includes(ROLES.GESTIONNAIRE_EMF)) {
      void Promise.allSettled([lireJournees(decalerJour(jour, -30), decalerJour(jour, -1), emfId), listerReleves({ emfId })]).then(([j, r]) => {
        const aRapprocher =
          j.status === 'fulfilled'
            ? j.value.filter((x) => x.statut === 'ECARTS' || x.statut === 'JUSTIFIE' || x.statut === 'EN_COURS' || (!x.statut && x.operations > 0)).length
            : 0;
        const relevesAValider = r.status === 'fulfilled' ? r.value.filter((x) => x.statut === 'ENVOYE').length : 0;
        setRappelsRegistre({ aRapprocher, relevesAValider });
      });
    }
  }, [emfId, roles, jour]);

  const calc = useMemo(() => {
    if (!d) return null;
    const estValideur = !!roles?.includes(ROLES.VALIDEUR_EMF);
    const clients = d.clients ?? [];
    const enAttente = (d.validations ?? []).filter((v) => v.statut === 'EN_ATTENTE' && v.expire_le.toDate() > maintenant);
    const aSigner = enAttente.filter((v) => raisonDeNePasSigner({ ...v, expire_le: v.expire_le.toDate() }, uid, estValideur, maintenant) === null);
    const plusAncien = d.dossiers?.[0]?.soumis_le?.toDate() ?? null;
    const tontinesActives = (d.tontines ?? []).filter((t) => t.tontine.statut === 'EN_COURS');
    const echues = tontinesActives.flatMap((t) => t.etat?.cotisations.filter((c) => !['A_VENIR', 'NON_DUE', 'A_PAYER'].includes(c.statut)) ?? []);
    return {
      clients,
      actifs: clients.filter((c) => c.statut === 'ACTIF').length,
      comptes: clients.filter((c) => c.compte_epargne).length,
      verifies: clients.filter((c) => c.niveau_kyc >= 2).length,
      semaines: parSemaine(clients.map((c) => (c.created_at ? c.created_at.toDate().toISOString().slice(0, 10) : null)), jour),
      niveaux: parNiveau(clients.map((c) => c.niveau_kyc)),
      attenteKyc: plusAncien ? Math.round((maintenant.getTime() - plusAncien.getTime()) / 60000) : null,
      enAttente,
      aSigner,
      escaladees: (d.reclamations ?? []).filter((r) => r.statut === 'ESCALADEE_EMF'),
      alertesNouvelles: (d.alertes ?? []).filter((a) => a.statut === 'NOUVELLE').length,
      alertesEnAnalyse: (d.alertes ?? []).filter((a) => a.statut === 'EN_ANALYSE').length,
      tontinesActives,
      aRisque: tontinesActives.filter((t) => t.etat?.membres.some((m) => m.risque_eleve)),
      tauxDefaut: part(echues.filter((c) => c.statut !== 'PAYEE').length, echues.length),
      collectesOuvertes: (d.collectes ?? []).filter((c) => c.statut === 'OUVERTE').length,
    };
  }, [d, roles, uid, jour, maintenant]);

  const prenom = session?.fiche?.prenoms ?? '';
  const nomEmf = d?.emf ? d.emf.sigle : emfId;

  const attention: ReactNode[] = [];
  if (calc && d) {
    if (d.dossiers?.length)
      attention.push(
        <li key="kyc">
          <Link to="/emf/clients">{pluriel(d.dossiers.length, 'dossier')} d’identité à vérifier</Link>
          {calc.attenteKyc !== null && <> · le plus ancien attend depuis {formaterDuree(calc.attenteKyc)}</>}
        </li>,
      );
    if (calc.aSigner.length)
      attention.push(
        <li key="val">
          <Link to="/emf/validations">{pluriel(calc.aSigner.length, 'demande')} {s(calc.aSigner.length, 'attend', 'attendent')} votre signature</Link>
        </li>,
      );
    if (calc.escaladees.length)
      attention.push(
        <li key="rec">
          <Link to="/emf/reclamations">{pluriel(calc.escaladees.length, 'réclamation')} {s(calc.escaladees.length, 'escaladée', 'escaladées')} par NTÊMO</Link>{' '}
          {s(calc.escaladees.length, 'attend', 'attendent')} la réponse de l’EMF
        </li>,
      );
    if (calc.alertesNouvelles)
      attention.push(
        <li key="lbc">
          <Link to="/emf/conformite">{pluriel(calc.alertesNouvelles, 'alerte')} anti-blanchiment {s(calc.alertesNouvelles, 'non prise', 'non prises')} en charge</Link>
        </li>,
      );
    if (calc.aRisque.length)
      attention.push(
        <li key="ton">
          <Link to="/emf/groupes">{pluriel(calc.aRisque.length, 'tontine')} à risque</Link> : un membre déjà servi ne paie plus ({calc.aRisque.map((t) => t.tontine.nom).join(', ')})
        </li>,
      );
    if (rappelsRegistre.aRapprocher > 0)
      attention.push(
        <li key="rap">
          <Link to="/emf/rapprochement">{pluriel(rappelsRegistre.aRapprocher, 'journée')} à rapprocher ou à clôturer</Link>
        </li>,
      );
    if (rappelsRegistre.relevesAValider > 0)
      attention.push(
        <li key="com">
          <Link to="/emf/commissions">{pluriel(rappelsRegistre.relevesAValider, 'relevé')} de commissions à valider</Link>
        </li>,
      );
  }

  return (
    <section className="dashboard">
      <div className="entete-dashboard">
        <div>
          <h1>Bonjour{prenom ? ` ${prenom}` : ''}</h1>
          <p className="sous-titre">
            Portail {nomEmf} · données au {jourMois(jour)}/{jour.slice(0, 4)}
          </p>
        </div>
        <div className="actions-rapides">
          {roles?.some((r) => r === ROLES.GESTIONNAIRE_EMF || r === ROLES.CONFORMITE_EMF) && (
            <Link to="/emf/clients" className="btn btn-primaire">
              <UiIcon nom="users" taille={16} />
              <span>Clients et KYC</span>
            </Link>
          )}
          {roles?.includes(ROLES.GESTIONNAIRE_EMF) && (
            <Link to="/emf/rapprochement" className="btn btn-secondaire">
              <UiIcon nom="activity" taille={16} />
              <span>Rapprochement</span>
            </Link>
          )}
          {roles?.some((r) => r === ROLES.GESTIONNAIRE_EMF || r === ROLES.VALIDEUR_EMF) && (
            <Link to="/emf/validations" className="btn btn-secondaire">
              <UiIcon nom="shield" taille={16} />
              <span>Validations</span>
            </Link>
          )}
        </div>
      </div>
      {erreur && <p className="alerte alerte-erreur">Impossible de charger le tableau de bord.</p>}
      {!calc && !erreur && <p className="doux">Chargement…</p>}

      {calc && d && (
        <div className="pile">
          {attention.length > 0 ? (
            <div className="carte carte-attention">
              <h2 className="titre-avec-icone">
                <UiIcon nom="alert" taille={18} />
                <span>À traiter aujourd’hui</span>
              </h2>
              <ul>{attention}</ul>
            </div>
          ) : (
            <div className="carte carte-calme">
              <h2>Rien en attente</h2>
              <p className="doux">Aucun dossier, aucune signature ni aucune réclamation ne vous attend pour le moment.</p>
            </div>
          )}

          <div className="grille-indicateurs grille-indicateurs-larges">
            {d.clients && (
              <CarteIndicateur
                titre="Clients"
                icone="users"
                valeur={calc.clients.length.toLocaleString('fr-FR')}
                meta={`clients · ${calc.actifs} actifs, ${pluriel(calc.comptes, 'compte')} d’épargne`}
                principal
              />
            )}
            {d.clients && (
              <CarteIndicateur
                titre="Identité vérifiée"
                icone="shield"
                valeur={`${part(calc.verifies, calc.clients.length) ?? '—'} %`}
                meta={`identité vérifiée (${calc.verifies})`}
                iconeVerte
              />
            )}
            {d.validations && (
              <CarteIndicateur
                titre="Signatures"
                icone="clock"
                valeur={calc.enAttente.length}
                meta={`${s(calc.enAttente.length, 'demande', 'demandes')} en attente de signature, dont ${calc.aSigner.length} pour vous`}
                principal={!d.clients}
                alerte={calc.aSigner.length > 0}
              />
            )}
            {d.tontines && (
              <CarteIndicateur
                titre="Taux de défaut"
                icone="alert"
                valeur={calc.tauxDefaut === null ? '—' : `${calc.tauxDefaut} %`}
                meta={`taux de défaut · ${pluriel(calc.tontinesActives.length, 'tontine')} en cours, ${pluriel(calc.collectesOuvertes, 'collecte')} ${s(calc.collectesOuvertes, 'ouverte', 'ouvertes')}`}
                alerte={(calc.tauxDefaut ?? 0) > 0}
              />
            )}
            {d.alertes && (
              <CarteIndicateur
                titre="Anti-blanchiment"
                icone="shield"
                valeur={calc.alertesNouvelles + calc.alertesEnAnalyse}
                meta={`${s(calc.alertesNouvelles + calc.alertesEnAnalyse, 'alerte anti-blanchiment ouverte', 'alertes anti-blanchiment ouvertes')} · ${calc.alertesNouvelles} ${s(calc.alertesNouvelles, 'nouvelle', 'nouvelles')}, ${calc.alertesEnAnalyse} en analyse`}
                alerte={calc.alertesNouvelles > 0}
              />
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
                    detail: `Semaine du ${jourMois(s.semaine)} : ${pluriel(s.nombre, 'inscription')}`,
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
                    detail: `${LIBELLES_NIVEAU[n.niveau]} : ${pluriel(n.nombre, 'client')}`,
                  }))}
                />
              </div>
            </div>
          )}

          {roles?.includes(ROLES.GESTIONNAIRE_EMF) && emfId && <FinancesEmf emfId={emfId} />}
        </div>
      )}
    </section>
  );
}
