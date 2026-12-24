import { useMemo } from 'react';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { formaterFcfa } from '../../../lib/format';
import { LIBELLES_FREQUENCE, type Tontine } from '../../../services/groupes';
import { etatCycle, garantiesARestituer, type Paiement, type StatutCotisation, type StatutTour } from '../../../services/moteurTontine';

const dateFr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

const CELLULE: Record<StatutCotisation, { symbole: string; classe: string; libelle: string }> = {
  PAYEE: { symbole: '✓', classe: 'cel-payee', libelle: 'Payée à temps' },
  PAYEE_EN_RETARD: { symbole: '✓', classe: 'cel-retard-payee', libelle: 'Payée en retard' },
  COUVERTE_GARANTIE: { symbole: 'G', classe: 'cel-garantie', libelle: 'Couverte par la garantie' },
  A_PAYER: { symbole: '…', classe: 'cel-a-payer', libelle: 'À payer (délai de grâce en cours)' },
  EN_RETARD: { symbole: '!', classe: 'cel-retard', libelle: 'En retard' },
  A_VENIR: { symbole: '', classe: 'cel-a-venir', libelle: 'À venir' },
  NON_DUE: { symbole: '–', classe: 'cel-non-due', libelle: 'Non due (membre sorti)' },
};

const LIBELLES_STATUT_TOUR: Record<StatutTour, string> = {
  A_VENIR: 'À venir',
  EN_COLLECTE: 'En collecte',
  EN_DEFAUT: 'En défaut',
  COMPLET: 'Complet, à verser',
  VERSE: 'Versé',
};
const CLASSES_STATUT_TOUR: Record<StatutTour, string> = {
  A_VENIR: '',
  EN_COLLECTE: 'pastille-info',
  EN_DEFAUT: 'pastille-off',
  COMPLET: 'pastille-avert',
  VERSE: 'pastille-ok',
};

/**
 * Tableau de bord d'une tontine [TON-08] : qui a payé, qui est en retard, qui a reçu son tour ;
 * garanties, fiabilité et risques. Calculé par le moteur (moteurTontine.ts) à partir des paiements.
 */
export function TableauCycle({ tontine, paiements, aujourdhui }: { tontine: Tontine; paiements: Paiement[]; aujourdhui: string }) {
  const debut = tontine.date_debut;
  if (!debut) {
    return <p>{tontine.statut === 'ANNULEE' ? 'Tontine annulée avant son démarrage : aucun tour n’a eu lieu.' : 'Le cycle n’a pas encore commencé.'}</p>;
  }
  return <TableauCycleDemarre tontine={{ ...tontine, date_debut: debut }} paiements={paiements} aujourdhui={aujourdhui} />;
}

function TableauCycleDemarre({ tontine, paiements, aujourdhui }: { tontine: Tontine & { date_debut: string }; paiements: Paiement[]; aujourdhui: string }) {
  const etat = useMemo(() => etatCycle(tontine, paiements, aujourdhui), [tontine, paiements, aujourdhui]);
  const nom = (uid: string | null) => tontine.membres.find((m) => m.uid === uid)?.nom ?? '—';
  const aRisque = etat.membres.filter((m) => m.risque_eleve);
  const enRetard = etat.membres.filter((m) => m.retards > 0);
  const restitutions = garantiesARestituer(etat);
  const tourCourant = etat.tours.find((t) => t.numero === etat.tour_courant);
  // Cagnotte du tour en cours (ou du dernier) : elle diminue quand un membre est exclu.
  const tourAffiche = tourCourant ?? etat.tours[etat.tours.length - 1];
  const cagnotte = tourAffiche?.cagnotte ?? 0;
  const casEmf = tontine.cas_emf ?? [];
  const prelevement = new Set(tontine.prelevement_auto_uids ?? []);

  return (
    <div className="pile">
      <div className="grille-indicateurs">
        <CarteIndicateur titre="Cotisation" icone="wallet" valeur={formaterFcfa(tontine.montant_cotisation)} meta={`cotisation ${LIBELLES_FREQUENCE[tontine.frequence].toLowerCase()}`} />
        <CarteIndicateur
          titre="Cagnotte"
          icone="layers"
          valeur={formaterFcfa(cagnotte)}
          meta={`par tour, dont ${formaterFcfa(tourAffiche?.commission ?? 0)} de commission (${tontine.taux_commission.toLocaleString('fr-FR')} %)`}
        />
        <CarteIndicateur
          titre="Avancement"
          icone="clock"
          valeur={etat.termine ? 'Terminé' : `Tour ${etat.tour_courant} / ${etat.tours.length}`}
          meta={tourCourant ? `${dateFr(tourCourant.date)} · pour ${nom(tourCourant.beneficiaire_uid)}` : 'cycle achevé'}
        />
        <CarteIndicateur
          titre="Taux de défaut"
          icone="alert"
          valeur={etat.taux_defaut === null ? '—' : `${etat.taux_defaut} %`}
          meta="cotisations échues non payées à temps"
          alerte={(etat.taux_defaut ?? 0) > 0}
        />
      </div>

      {aRisque.map((m) => {
        // La garantie couvre en priorité les retards (RG-06) : suffit-elle pour ce membre ?
        const du = m.retards * tontine.montant_cotisation;
        const couvert = m.garantie.solde >= du;
        return (
          <div key={m.membre.uid} className="alerte alerte-erreur" role="alert">
            <strong>Risque élevé :</strong> {m.membre.nom} a déjà reçu son tour et ne paie plus ({m.retards} cotisation
            {m.retards > 1 ? 's' : ''} en retard, {formaterFcfa(du)}).{' '}
            {couvert
              ? `Sa garantie (${formaterFcfa(m.garantie.solde)}) peut couvrir ce retard (RG-06) : à mobiliser.`
              : m.garantie.solde > 0
                ? `Sa garantie (${formaterFcfa(m.garantie.solde)}) ne couvre qu’une partie du retard : le reste (${formaterFcfa(du - m.garantie.solde)}) retomberait sur le groupe.`
                : 'Aucune garantie disponible pour couvrir ce retard : la perte retomberait sur le groupe. Relance et recouvrement à engager.'}
          </div>
        );
      })}
      {casEmf.map((c) => (
        <div key={c.uid} className="alerte alerte-erreur" role="alert">
          <strong>Signalé à l’établissement le {dateFr(c.le)} :</strong> {c.nom} cumule {c.incidents} retards alors qu’il a déjà reçu sa
          cagnotte (ou a créé la tontine). Il ne peut pas être exclu du cycle : relance et recouvrement relèvent de l’EMF.
        </div>
      ))}
      {enRetard.length > 0 && aRisque.length < enRetard.length && (
        <p className="alerte alerte-avertissement">
          En retard : {enRetard.filter((m) => !m.risque_eleve).map((m) => `${m.membre.nom} (${m.retards})`).join(', ')}.
        </p>
      )}

      <h3>Qui a payé, qui a reçu</h3>
      <div className="carte-tableau">
        <table className="tableau tableau-cycle">
          <thead>
            <tr>
              <th scope="col">Membre</th>
              {etat.tours.map((t) => (
                <th key={t.numero} scope="col" className={t.numero === etat.tour_courant ? 'tour-courant' : ''}>
                  T{t.numero}
                  <div className="doux normal">{dateFr(t.date).slice(0, 5)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {etat.membres.map((m) => (
              <tr key={m.membre.uid} className={m.risque_eleve ? 'ligne-risque' : ''}>
                <th scope="row">
                  <span className="rang">{m.membre.rang}</span> {m.membre.nom}
                  {m.membre.statut !== 'ACTIF' && (
                    <span className="pastille pastille-off" title={m.membre.exclu_au_tour ? `Exclu à partir du tour ${m.membre.exclu_au_tour} : son tour est retiré` : undefined}>
                      {m.membre.statut === 'EXCLU' ? 'Exclu' : 'Sorti'}
                    </span>
                  )}
                  {casEmf.some((c) => c.uid === m.membre.uid) && <span className="pastille pastille-erreur">Signalé EMF</span>}
                  {prelevement.has(m.membre.uid) && m.membre.statut === 'ACTIF' && <span className="pastille pastille-neutre">Prélèvement auto</span>}
                </th>
                {etat.tours.map((t) => {
                  const c = etat.cotisations.find((x) => x.tour === t.numero && x.membre_uid === m.membre.uid)!;
                  const def = CELLULE[c.statut];
                  const beneficiaire = t.beneficiaire_uid === m.membre.uid;
                  return (
                    <td
                      key={t.numero}
                      className={`cel ${def.classe} ${beneficiaire ? 'cel-beneficiaire' : ''}`}
                      title={`${def.libelle}${c.paye_le ? ` le ${dateFr(c.paye_le)}` : ''}${beneficiaire ? ` · bénéficiaire du tour ${t.numero}` : ''}`}
                    >
                      <span aria-hidden="true">{def.symbole}</span>
                      <span className="sr-only">{def.libelle}</span>
                      {beneficiaire && <span className="badge-beneficiaire" aria-hidden="true">★</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="legende-cycle doux">
        <span className="cel cel-payee">✓</span> à temps · <span className="cel cel-retard-payee">✓</span> en retard ·{' '}
        <span className="cel cel-garantie">G</span> garantie · <span className="cel cel-a-payer">…</span> délai de grâce ·{' '}
        <span className="cel cel-retard">!</span> en retard · ★ cadre vert : bénéficiaire du tour
      </p>

      <h3>Tours</h3>
      <div className="carte-tableau">
        <table className="tableau tableau-compact">
          <thead>
            <tr>
              <th>Tour</th>
              <th>Date</th>
              <th>Bénéficiaire</th>
              <th>Collecté</th>
              <th>Net à verser</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {etat.tours.map((t) => (
              <tr key={t.numero}>
                <td>{t.numero}</td>
                <td className="nowrap">{dateFr(t.date)}</td>
                <td>{nom(t.beneficiaire_uid)}</td>
                <td className="nowrap">
                  {formaterFcfa(t.collecte)} / {formaterFcfa(t.cagnotte)}
                </td>
                <td className="nowrap">{formaterFcfa(t.net)}</td>
                <td>
                  <span className={`pastille ${CLASSES_STATUT_TOUR[t.statut]}`}>{LIBELLES_STATUT_TOUR[t.statut]}</span>
                  {t.verse_le && <div className="doux">le {dateFr(t.verse_le)}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Garanties et fiabilité</h3>
      <div className="carte-tableau">
        <table className="tableau tableau-compact">
          <thead>
            <tr>
              <th>Membre</th>
              <th>Garantie versée</th>
              <th>Utilisée</th>
              <th>Reste bloqué</th>
              <th>Fiabilité</th>
              <th>Pénalités dues</th>
            </tr>
          </thead>
          <tbody>
            {etat.membres.map((m) => (
              <tr key={m.membre.uid}>
                <td>
                  {m.membre.nom}
                  {m.a_recu_son_tour && <div className="doux">a reçu son tour</div>}
                </td>
                <td className="nowrap">{m.garantie.deposee ? formaterFcfa(m.garantie.deposee) : <span className="texte-erreur">non versée</span>}</td>
                <td className="nowrap">{m.garantie.mobilisee ? formaterFcfa(m.garantie.mobilisee) : '—'}</td>
                <td className="nowrap">{formaterFcfa(m.garantie.solde)}</td>
                <td>
                  {m.fiabilite === null ? (
                    '—'
                  ) : (
                    <span className={m.fiabilite < 80 ? 'texte-erreur' : ''}>{m.fiabilite} %</span>
                  )}
                </td>
                <td className="nowrap">{m.penalites_dues ? formaterFcfa(m.penalites_dues) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="doux">
        Les garanties sont restituées en fin de cycle, déduction faite de ce qui a couvert des retards et des pénalités dues (TON-04,
        RG-06).
        {etat.termine && restitutions.length > 0 && ` À restituer : ${restitutions.map((r) => `${nom(r.membre_uid)} ${formaterFcfa(r.montant)}`).join(', ')}.`}
      </p>

      <h3>Ordre de passage</h3>
      {tontine.mode_ordre === 'TIRAGE' ? (
        <p>
          Tiré au sort par l’application, de façon <strong>vérifiable</strong> : à partir de la graine{' '}
          <code>{tontine.graine_tirage}</code> et de la liste des membres, n’importe qui peut refaire le tirage et obtenir le même ordre
          (TON-02).
        </p>
      ) : (
        <p>Fixé par le créateur de la tontine, {tontine.createur_nom} (TON-02).</p>
      )}
    </div>
  );
}
