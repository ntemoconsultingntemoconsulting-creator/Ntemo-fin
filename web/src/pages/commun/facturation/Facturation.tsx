import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Champ, ChampNombre } from '../../../components/Champ';
import { MessageModule } from '../../../components/Onglets';
import { formaterFcfa } from '../../../lib/format';
import {
  annulerFacture,
  annulerReleve,
  CLASSES_STATUT_FACTURE,
  CLASSES_STATUT_RELEVE,
  dateCourte,
  deciderReleve,
  emettreAvoir,
  envoyerReleve,
  libelleMois,
  LIBELLES_STATUT_FACTURE,
  LIBELLES_STATUT_RELEVE,
  LIBELLES_TYPE_COMMISSION,
  lireAvoir,
  lireFacture,
  listerAvoirs,
  listerFactures,
  lireReleve,
  montantTvaAvoir,
  payerFacture,
  reglerAvoir,
  resteAPayer,
  resteARembourser,
  type Avoir,
  type DetailFacture,
  type DetailReleve,
  type Facture,
  type LigneReleve,
  type Releve,
} from '../../../services/facturation';
import { aujourdhui } from '../../../services/referentielEmf';
import { dateHeureRegistre, messageErreurRegistre } from '../../../services/registre';
import { useMessage } from '../../admin/plateforme/usePlateforme';

/** Côté NTÊMO (établit, envoie, encaisse), côté EMF (valide ou conteste) ou audit (lecture seule). */
export type Cote = 'ntemo' | 'emf' | 'audit';
export type Noms = Record<string, string>;

export function PastilleReleve({ statut }: { statut: Releve['statut'] }) {
  return <span className={`pastille ${CLASSES_STATUT_RELEVE[statut]}`}>{LIBELLES_STATUT_RELEVE[statut]}</span>;
}

export function PastilleFacture({ f }: { f: Pick<Facture, 'statut' | 'date_echeance'> }) {
  const enRetard = f.statut === 'EMISE' && f.date_echeance < aujourdhui();
  return (
    <span className={`pastille ${enRetard ? 'pastille-erreur' : CLASSES_STATUT_FACTURE[f.statut]}`}>
      {enRetard ? 'Échue, impayée' : LIBELLES_STATUT_FACTURE[f.statut]}
    </span>
  );
}

/** Saisie d'un motif (contestation, annulation) avant confirmation. */
function FormulaireMotif({
  titre,
  aide,
  min,
  bouton,
  onValider,
  onAnnuler,
}: {
  titre: string;
  aide: string;
  min: number;
  bouton: string;
  onValider: (m: string) => Promise<void>;
  onAnnuler: () => void;
}) {
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  return (
    <div className="carte carte-edition">
      <h2>{titre}</h2>
      <div className="ecart-formulaire">
        <label htmlFor="motif-facturation">
          {aide} ({min} caractères minimum)
        </label>
        <textarea id="motif-facturation" rows={3} value={motif} onChange={(e) => setMotif(e.target.value)} />
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn btn-primaire"
          disabled={motif.trim().length < min || envoi}
          onClick={async () => {
            setEnvoi(true);
            try {
              await onValider(motif);
            } finally {
              setEnvoi(false);
            }
          }}
        >
          {envoi ? 'Enregistrement…' : bouton}
        </button>
        <button type="button" className="btn-lien" onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </div>
  );
}

export function TableLignes({
  lignes,
  totalHt,
  sansTotal = false,
}: {
  lignes: (Omit<LigneReleve, 'detail' | 'rang'> & { detail?: string | null })[];
  totalHt: number;
  /** Sur la facture, le total figure dans le bloc des totaux (HT, TVA, TTC). */
  sansTotal?: boolean;
}) {
  return (
    <div className="defilement-x">
      <table className="tableau tableau-compact">
        <thead>
          <tr>
            <th>Désignation</th>
            <th className="num">Quantité</th>
            <th className="num">Prix unitaire HT</th>
            <th className="num">Montant HT</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i}>
              <td>
                {l.libelle}
                {l.detail && <div className="doux">{l.detail}</div>}
              </td>
              <td className="num">{l.quantite.toLocaleString('fr-FR')}</td>
              <td className="num nowrap">{formaterFcfa(l.prix_unitaire_ht)}</td>
              <td className="num nowrap">{formaterFcfa(l.montant_ht)}</td>
            </tr>
          ))}
          {lignes.length === 0 && (
            <tr>
              <td colSpan={4} className="vide">
                Rien à facturer ce mois-ci.
              </td>
            </tr>
          )}
        </tbody>
        {!sansTotal && (
          <tfoot>
            <tr>
              <th colSpan={3}>Total hors taxes</th>
              <th className="num nowrap">{formaterFcfa(totalHt)}</th>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- Relevé

export function PageReleve({ base, retour, cote, noms }: { base: string; retour?: string; cote: Cote; noms: Noms }) {
  const { id = '' } = useParams();
  const { message, signaler } = useMessage();
  const [d, setD] = useState<DetailReleve | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [saisie, setSaisie] = useState<'contester' | 'annuler' | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    lireReleve(id)
      .then((r) => {
        setD(r);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [id, version]);

  /** `succes` : message fixe, ou calculé à partir du résultat de l'action. */
  const agir = async <T,>(action: () => Promise<T>, succes: string | ((r: T) => string)) => {
    setEnvoi(true);
    try {
      const resultat = await action();
      signaler('ok', typeof succes === 'string' ? succes : succes(resultat));
      setSaisie(null);
      recharger();
    } catch (e) {
      signaler('erreur', messageErreurRegistre(e));
    } finally {
      setEnvoi(false);
    }
  };

  const r = d?.releve;
  return (
    <section>
      <Link to={retour ?? base} className="retour">
        ← Retour
      </Link>
      <MessageModule message={message} />
      {erreur && (
        <p className="alerte alerte-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!d && !erreur && <p className="doux">Chargement…</p>}
      {d && r && (
        <div className="pile">
          <div className="entete-page">
            <div>
              <h1>
                Relevé de commissions · {libelleMois(r.periode)} <PastilleReleve statut={r.statut} />
              </h1>
              <p className="sous-titre">
                {noms[r.emf_id] ?? r.emf_id} · convention {r.convention_reference} · part NTÊMO des commissions{' '}
                {r.part_ntemo_pct.toLocaleString('fr-FR')} %
              </p>
            </div>
            <div className="actions">
              {cote === 'ntemo' && r.statut === 'BROUILLON' && (
                <button
                  type="button"
                  className="btn btn-primaire"
                  disabled={envoi}
                  onClick={() => void agir(() => envoyerReleve(r.id), 'Relevé envoyé à l’EMF.')}
                >
                  Envoyer à l’EMF
                </button>
              )}
              {cote === 'ntemo' && ['BROUILLON', 'ENVOYE', 'CONTESTE'].includes(r.statut) && (
                <button type="button" className="btn btn-secondaire" onClick={() => setSaisie('annuler')}>
                  Annuler le relevé
                </button>
              )}
              {cote === 'emf' && r.statut === 'ENVOYE' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primaire"
                    disabled={envoi}
                    onClick={() =>
                      void agir(
                        () => deciderReleve(r.id, true),
                        (x) => `Relevé validé : facture ${x.facture?.numero} émise (${formaterFcfa(x.facture?.montant_ttc ?? 0)} TTC).`,
                      )
                    }
                  >
                    Valider le relevé
                  </button>
                  <button type="button" className="btn btn-secondaire" onClick={() => setSaisie('contester')}>
                    Contester
                  </button>
                </>
              )}
              {r.facture_id && (
                <Link to={`${base}/facture/${r.facture_id}`} className="btn btn-secondaire">
                  Voir la facture {r.facture_numero}
                </Link>
              )}
            </div>
          </div>

          {cote === 'emf' && r.statut === 'ENVOYE' && (
            <p className="alerte alerte-info">
              Vérifiez le détail ci-dessous. En validant, vous acceptez ce montant : la facture est émise immédiatement. En cas de désaccord,
              contestez en expliquant pourquoi ; NTÊMO établira un relevé corrigé.
            </p>
          )}
          {saisie === 'contester' && (
            <FormulaireMotif
              titre="Contester le relevé"
              aide="Ce qui est inexact et ce que vous attendez"
              min={20}
              bouton="Envoyer la contestation"
              onAnnuler={() => setSaisie(null)}
              onValider={(m) => agir(() => deciderReleve(r.id, false, m), 'Contestation envoyée à NTÊMO.')}
            />
          )}
          {saisie === 'annuler' && (
            <FormulaireMotif
              titre="Annuler le relevé"
              aide="Raison de l’annulation (les opérations redeviennent facturables dans un nouveau relevé)"
              min={10}
              bouton="Annuler le relevé"
              onAnnuler={() => setSaisie(null)}
              onValider={(m) => agir(() => annulerReleve(r.id, m), 'Relevé annulé.')}
            />
          )}
          {r.motif_contestation && (
            <p className="alerte alerte-erreur">
              <strong>Contesté</strong> par {r.decide_par_nom} le {dateHeureRegistre(r.decide_le)} : {r.motif_contestation}
            </p>
          )}
          {r.motif_annulation && <p className="alerte alerte-avertissement">Annulé : {r.motif_annulation}</p>}

          <div className="carte">
            <h2>Montant</h2>
            <TableLignes lignes={d.lignes} totalHt={r.montant_ht} />
            <p className="doux">La TVA s’ajoute sur la facture, émise à la validation par l’EMF.</p>
          </div>

          <div className="carte carte-tableau">
            <table className="tableau">
              <caption className="legende-tableau">
                Commissions prélevées dans le mois ({d.commissions.length}) : {formaterFcfa(r.total_commissions)}, dont {formaterFcfa(r.part_ntemo)}{' '}
                pour NTÊMO
              </caption>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Opération</th>
                  <th>Groupe</th>
                  <th className="num">Montant versé</th>
                  <th className="num">Commission</th>
                  <th className="num">Part NTÊMO</th>
                </tr>
              </thead>
              <tbody>
                {d.commissions.map((k) => (
                  <tr key={k.operation_id}>
                    <td className="nowrap">{dateHeureRegistre(k.terminee_le)}</td>
                    <td>{LIBELLES_TYPE_COMMISSION[k.type]}</td>
                    <td>{(k.contexte_id && noms[k.contexte_id]) ?? k.contexte_id ?? '—'}</td>
                    <td className="num nowrap">{formaterFcfa(k.montant_base)}</td>
                    <td className="num nowrap">{formaterFcfa(k.commission)}</td>
                    <td className="num nowrap">{formaterFcfa(k.part_ntemo)}</td>
                  </tr>
                ))}
                {d.commissions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="vide">
                      Aucune commission prélevée ce mois-ci.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="carte">
            <h2>Historique</h2>
            <ul className="liste-simple">
              <li>
                Établi par {r.etabli_par_nom} le {dateHeureRegistre(r.etabli_le)}
              </li>
              {r.envoye_le && <li>Envoyé à l’EMF le {dateHeureRegistre(r.envoye_le)}</li>}
              {r.decide_le && (
                <li>
                  {r.statut === 'CONTESTE' || r.motif_contestation ? 'Contesté' : 'Validé'} par {r.decide_par_nom} le {dateHeureRegistre(r.decide_le)}
                </li>
              )}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Facture

const champ = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'string' && o[k] ? (o[k] as string) : null);

export function PageFacture({ base, retour, cote }: { base: string; retour?: string; cote: Cote }) {
  const { id = '' } = useParams();
  const { message, signaler } = useMessage();
  const [d, setD] = useState<DetailFacture | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [saisie, setSaisie] = useState<'payer' | 'annuler' | 'avoir' | null>(null);
  const [payeeLe, setPayeeLe] = useState(aujourdhui);
  const [reference, setReference] = useState('');
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    lireFacture(id)
      .then((r) => {
        setD(r);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [id, version]);

  const agir = async (action: () => Promise<unknown>, succes: string) => {
    setEnvoi(true);
    try {
      await action();
      if (succes) signaler('ok', succes);
      setSaisie(null);
      setVersion((v) => v + 1);
    } catch (e) {
      signaler('erreur', messageErreurRegistre(e));
    } finally {
      setEnvoi(false);
    }
  };

  const f = d?.facture;
  const e = f?.emetteur ?? {};
  const dest = f?.destinataire ?? {};
  const resteHt = f ? f.montant_ht - f.avoirs_ht : 0;
  // Avoir possible : facture émise ou payée non entièrement couverte, ou facture annulée avant l'existence des avoirs (régularisation).
  const avoirPossible = !!f && ((f.statut !== 'ANNULEE' && resteHt > 0) || (f.statut === 'ANNULEE' && f.avoirs_ht === 0));
  return (
    <section>
      <div className="sans-impression">
        <Link to={retour ?? base} className="retour">
          ← Retour
        </Link>
        <MessageModule message={message} />
        {erreur && (
          <p className="alerte alerte-erreur" role="alert">
            {erreur}
          </p>
        )}
        {!d && !erreur && <p className="doux">Chargement…</p>}
      </div>
      {d && f && (
        <div className="pile">
          <div className="actions sans-impression">
            <button type="button" className="btn btn-secondaire" onClick={() => window.print()}>
              Imprimer ou enregistrer en PDF
            </button>
            {cote === 'ntemo' && f.statut === 'EMISE' && (
              <button type="button" className="btn btn-primaire" onClick={() => setSaisie('payer')}>
                Enregistrer le paiement
              </button>
            )}
            {cote === 'ntemo' && f.statut === 'EMISE' && f.avoirs_ht === 0 && f.deductions_ttc === 0 && (
              <button type="button" className="btn btn-secondaire" onClick={() => setSaisie('annuler')}>
                Annuler la facture
              </button>
            )}
            {cote === 'ntemo' && avoirPossible && (
              <button type="button" className="btn btn-secondaire" onClick={() => setSaisie('avoir')}>
                {f.statut === 'ANNULEE' ? 'Établir l’avoir de régularisation' : 'Établir un avoir'}
              </button>
            )}
          </div>
          {saisie === 'payer' && (
            <div className="carte carte-edition sans-impression">
              <h2>Enregistrer le paiement</h2>
              <div className="grille-champs">
                <Champ libelle="Payée le" type="date" valeur={payeeLe} max={aujourdhui()} min={f.date_emission} onChange={setPayeeLe} />
                <Champ libelle="Référence du paiement" valeur={reference} onChange={setReference} placeholder="n° de virement, de chèque…" />
              </div>
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-primaire"
                  disabled={envoi || reference.trim().length < 3 || !payeeLe}
                  onClick={() => void agir(() => payerFacture(f.id, payeeLe, reference), `Facture ${f.numero} marquée payée.`)}
                >
                  Enregistrer
                </button>
                <button type="button" className="btn-lien" onClick={() => setSaisie(null)}>
                  Annuler
                </button>
              </div>
            </div>
          )}
          {saisie === 'annuler' && (
            <FormulaireMotif
              titre={`Annuler la facture ${f.numero}`}
              aide="Raison de l’annulation. Un avoir total est émis automatiquement ; le numéro de la facture reste attribué."
              min={20}
              bouton="Annuler la facture"
              onAnnuler={() => setSaisie(null)}
              onValider={(m) => agir(() => annulerFacture(f.id, m), `Facture ${f.numero} annulée par avoir total.`)}
            />
          )}
          {saisie === 'avoir' && (
            <FormulaireAvoir
              facture={f}
              resteHt={resteHt}
              envoi={envoi}
              onAnnuler={() => setSaisie(null)}
              onValider={(ht, motif) =>
                agir(async () => {
                  const r = await emettreAvoir(f.id, ht, motif);
                  signaler('ok', `Avoir ${r.numero} émis (${formaterFcfa(r.montant_ttc)} TTC)${r.a_rembourser ? ' : somme à rembourser à l’EMF.' : '.'}`);
                }, '')
              }
            />
          )}
          {(d.avoirs.length > 0 || d.deductions.length > 0) && (
            <div className="carte sans-impression">
              <h2>Avoirs sur cette facture</h2>
              {d.avoirs.length > 0 && <TableAvoirs base={base} avoirs={d.avoirs} noms={{}} afficherEmf={false} sansCarte />}
              {d.deductions.map((x) => (
                <p key={x.avoir_id}>
                  Avoir d’une autre facture déduit ici : <Link to={`${base}/avoir/${x.avoir_id}`}>{x.numero}</Link>, {formaterFcfa(x.montant_ttc)} TTC.
                </p>
              ))}
              {f.statut === 'EMISE' && (
                <p>
                  Reste à payer par l’EMF : <strong>{formaterFcfa(resteAPayer(f))}</strong> TTC (sur {formaterFcfa(f.montant_ttc)}).
                </p>
              )}
            </div>
          )}

          <article className="carte facture" aria-label={`Facture ${f.numero}`}>
            {f.statut !== 'EMISE' && (
              <div className={`tampon tampon-${f.statut.toLowerCase()}`}>
                {f.statut === 'PAYEE' ? `Payée le ${dateCourte(f.payee_le)}` : 'Annulée'}
              </div>
            )}
            <header className="facture-entete">
              <div>
                <strong className="facture-emetteur">{champ(e, 'raison_sociale')}</strong>
                <div>{[champ(e, 'forme_juridique'), champ(e, 'adresse')].filter(Boolean).join(' · ')}</div>
                <div>{champ(e, 'ville')}</div>
                <div className="doux">
                  RCCM {champ(e, 'rccm')} · NIU {champ(e, 'niu')}
                </div>
                <div className="doux">{[champ(e, 'telephone'), champ(e, 'email')].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="facture-titre">
                <h1>Facture</h1>
                <div>
                  <strong>{f.numero}</strong>
                </div>
                <div>Émise le {dateCourte(f.date_emission)}</div>
                <div>Échéance : {dateCourte(f.date_echeance)}</div>
              </div>
            </header>
            <div className="facture-destinataire">
              <span className="doux">Facturé à</span>
              <strong>{champ(dest, 'raison_sociale')}</strong>
              <span>
                {champ(dest, 'sigle')}
                {champ(dest, 'numero_agrement_cobac') && ` · agrément COBAC ${champ(dest, 'numero_agrement_cobac')}`}
              </span>
              <span>{[champ(dest, 'adresse'), champ(dest, 'ville')].filter(Boolean).join(', ')}</span>
            </div>
            <p>
              Objet : commissions et licence de la plateforme NTÊMO Fin, <strong>{libelleMois(f.periode)}</strong>, selon le relevé validé par
              l’établissement.
            </p>
            <TableLignes lignes={d.lignes} totalHt={f.montant_ht} sansTotal />
            <table className="tableau tableau-compact facture-totaux">
              <tbody>
                <tr>
                  <td>Total HT</td>
                  <td className="num nowrap">{formaterFcfa(f.montant_ht)}</td>
                </tr>
                <tr>
                  <td>TVA ({(f.taux_tva * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %)</td>
                  <td className="num nowrap">{formaterFcfa(f.montant_tva)}</td>
                </tr>
                <tr className="facture-ttc">
                  <td>Total TTC</td>
                  <td className="num nowrap">{formaterFcfa(f.montant_ttc)}</td>
                </tr>
              </tbody>
            </table>
            <footer className="facture-pied doux">
              <p>
                Paiement à {typeof e.delai_paiement_jours === 'number' ? `${e.delai_paiement_jours} jours` : 'réception'}, au plus tard le{' '}
                {dateCourte(f.date_echeance)}.{champ(e, 'coordonnees_bancaires') && ` Règlement par virement : ${champ(e, 'coordonnees_bancaires')}.`}
              </p>
              {f.statut === 'PAYEE' && (
                <p>
                  Réglée le {dateCourte(f.payee_le)} (réf. {f.reference_paiement}).
                </p>
              )}
              {f.statut === 'ANNULEE' && <p>Facture annulée : {f.motif_annulation}</p>}
              {d.avoirs.length > 0 && (
                <p>
                  Avoir{d.avoirs.length > 1 ? 's' : ''} émis : {d.avoirs.map((a) => `${a.numero} (${formaterFcfa(a.montant_ttc)} TTC)`).join(', ')}.
                </p>
              )}
              {d.deductions.length > 0 && (
                <p>Déduit de cette facture : {d.deductions.map((x) => `${x.numero} (${formaterFcfa(x.montant_ttc)} TTC)`).join(', ')}.</p>
              )}
              {f.statut === 'EMISE' && resteAPayer(f) < f.montant_ttc && <p>Reste à payer : {formaterFcfa(resteAPayer(f))} TTC.</p>}
            </footer>
          </article>
        </div>
      )}
    </section>
  );
}

/** Saisie d'un avoir : total ou partiel (montant HT), motif obligatoire ; TVA indicative, recalculée par le serveur. */
function FormulaireAvoir({
  facture: f,
  resteHt,
  envoi,
  onAnnuler,
  onValider,
}: {
  facture: Facture;
  resteHt: number;
  envoi: boolean;
  onAnnuler: () => void;
  onValider: (montantHt: number | null, motif: string) => void;
}) {
  // Avoir total possible seulement si aucun avoir n'existe encore (sinon on solde par un partiel).
  const totalPossible = f.avoirs_ht === 0;
  const [total, setTotal] = useState(totalPossible);
  const [ht, setHt] = useState(NaN);
  const [motif, setMotif] = useState('');
  const montant = total ? f.montant_ht : ht;
  const valide = Number.isSafeInteger(montant) && montant > 0 && montant <= resteHt;
  const tva = valide ? montantTvaAvoir(f, montant) : 0;
  return (
    <div className="carte carte-edition sans-impression">
      <h2>Établir un avoir sur la facture {f.numero}</h2>
      <p className="doux">
        {f.statut === 'PAYEE'
          ? 'Cette facture est payée : le montant de l’avoir sera dû à l’EMF (remboursement ou déduction d’une prochaine facture).'
          : f.statut === 'ANNULEE'
            ? 'Cette facture a été annulée avant l’existence des avoirs : l’avoir total de régularisation complète la comptabilité.'
            : f.deductions_ttc > 0
              ? 'L’avoir réduit ce que l’EMF doit payer. S’il couvre exactement le reste, la facture est soldée.'
              : 'L’avoir réduit ce que l’EMF doit payer. S’il couvre tout le reste, la facture est annulée.'}{' '}
        Un avoir émis ne se modifie plus.
      </p>
      {totalPossible && f.statut !== 'ANNULEE' && (
        <fieldset className="choix-radio">
          <legend>Montant</legend>
          <label>
            <input type="radio" checked={total} onChange={() => setTotal(true)} /> Avoir total ({formaterFcfa(f.montant_ht)} HT)
          </label>
          <label>
            <input type="radio" checked={!total} onChange={() => setTotal(false)} /> Avoir partiel
          </label>
        </fieldset>
      )}
      <div className="grille-champs">
        {!total && (
          <ChampNombre
            libelle="Montant hors taxes"
            valeur={ht}
            onChange={setHt}
            max={resteHt}
            suffixe={`FCFA HT, au plus ${formaterFcfa(resteHt)}`}
            erreur={Number.isFinite(ht) && ht > resteHt ? `Au plus ${formaterFcfa(resteHt)} HT.` : undefined}
          />
        )}
        <Champ libelle="Motif" valeur={motif} onChange={setMotif} aide="20 caractères minimum ; il figure sur l’avoir." />
      </div>
      {valide && (
        <p>
          Avoir de <strong>{formaterFcfa(montant + tva)}</strong> TTC ({formaterFcfa(montant)} HT + TVA {formaterFcfa(tva)}).
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn btn-primaire" disabled={envoi || !valide || motif.trim().length < 20} onClick={() => onValider(total ? null : ht, motif)}>
          {envoi ? 'Émission…' : 'Émettre l’avoir'}
        </button>
        <button type="button" className="btn-lien" onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </div>
  );
}

/** Avoir imprimable (même présentation que la facture). */
export function PageAvoir({ base, retour, reglable }: { base: string; retour?: string; reglable?: boolean }) {
  const { id = '' } = useParams();
  const { message, signaler } = useMessage();
  const [version, setVersion] = useState(0);
  const [a, setA] = useState<Avoir | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    lireAvoir(id)
      .then(setA)
      .catch((e) => setErreur(messageErreurRegistre(e)));
  }, [id, version]);
  const e = a?.emetteur ?? {};
  const dest = a?.destinataire ?? {};
  return (
    <section>
      <div className="sans-impression">
        <Link to={retour ?? (a ? `${base}/facture/${a.facture_id}` : base)} className="retour">
          ← Retour
        </Link>
        <MessageModule message={message} />
        {erreur && (
          <p className="alerte alerte-erreur" role="alert">
            {erreur}
          </p>
        )}
        {!a && !erreur && <p className="doux">Chargement…</p>}
      </div>
      {a && (
        <div className="pile">
          <div className="actions sans-impression">
            <button type="button" className="btn btn-secondaire" onClick={() => window.print()}>
              Imprimer ou enregistrer en PDF
            </button>
          </div>
          {reglable && resteARembourser(a) && (
            <FormulaireReglement
              avoir={a}
              onRegle={(texte) => {
                signaler('ok', texte);
                setVersion((v) => v + 1);
              }}
              onErreur={(texte) => signaler('erreur', texte)}
            />
          )}
          <article className="carte facture" aria-label={`Avoir ${a.numero}`}>
            <header className="facture-entete">
              <div>
                <strong className="facture-emetteur">{champ(e, 'raison_sociale')}</strong>
                <div>{[champ(e, 'forme_juridique'), champ(e, 'adresse')].filter(Boolean).join(' · ')}</div>
                <div>{champ(e, 'ville')}</div>
                <div className="doux">
                  RCCM {champ(e, 'rccm')} · NIU {champ(e, 'niu')}
                </div>
              </div>
              <div className="facture-titre">
                <h1>Avoir</h1>
                <div>
                  <strong>{a.numero}</strong>
                </div>
                <div>Émis le {dateCourte(a.date_emission)}</div>
                <div>
                  Sur la facture{' '}
                  <Link to={`${base}/facture/${a.facture_id}`}>
                    <strong>{a.facture_numero}</strong>
                  </Link>
                </div>
              </div>
            </header>
            <div className="facture-destinataire">
              <span className="doux">Au bénéfice de</span>
              <strong>{champ(dest, 'raison_sociale')}</strong>
              <span>
                {champ(dest, 'sigle')}
                {champ(dest, 'numero_agrement_cobac') && ` · agrément COBAC ${champ(dest, 'numero_agrement_cobac')}`}
              </span>
            </div>
            <p>
              Objet : {a.total ? 'annulation totale' : 'rectification partielle'} de la facture {a.facture_numero}.
            </p>
            <p>
              <strong>Motif :</strong> {a.motif}
            </p>
            <table className="tableau tableau-compact facture-totaux">
              <tbody>
                <tr>
                  <td>Montant HT</td>
                  <td className="num nowrap">{formaterFcfa(a.montant_ht)}</td>
                </tr>
                <tr>
                  <td>TVA ({(a.taux_tva * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %)</td>
                  <td className="num nowrap">{formaterFcfa(a.montant_tva)}</td>
                </tr>
                <tr className="facture-ttc">
                  <td>Total de l’avoir TTC</td>
                  <td className="num nowrap">{formaterFcfa(a.montant_ttc)}</td>
                </tr>
              </tbody>
            </table>
            <footer className="facture-pied doux">
              <p>
                {a.reglement_mode === 'REMBOURSEMENT'
                  ? `Montant remboursé à l’établissement le ${dateCourte(a.regle_le)} (réf. ${a.reglement_reference}).`
                  : a.reglement_mode === 'DEDUCTION'
                    ? `Montant déduit de la facture ${a.deduit_facture_numero} le ${dateCourte(a.regle_le)}.`
                    : a.a_rembourser
                      ? 'La facture ayant été réglée, ce montant est dû à l’établissement : il lui sera remboursé ou déduit d’une prochaine facture.'
                      : 'Ce montant est déduit de la somme due au titre de la facture.'}
              </p>
              <p>Établi par {a.emis_par_nom}.</p>
            </footer>
          </article>
        </div>
      )}
    </section>
  );
}

/** Règlement d'un avoir à rembourser : virement déjà fait à l'EMF, ou déduction d'une facture à payer. */
function FormulaireReglement({ avoir: a, onRegle, onErreur }: { avoir: Avoir; onRegle: (texte: string) => void; onErreur: (texte: string) => void }) {
  const [mode, setMode] = useState<'REMBOURSEMENT' | 'DEDUCTION'>('REMBOURSEMENT');
  const [regleLe, setRegleLe] = useState(aujourdhui);
  const [reference, setReference] = useState('');
  const [factures, setFactures] = useState<Facture[] | null>(null);
  const [factureId, setFactureId] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    listerFactures(a.emf_id)
      .then((l) => setFactures(l.filter((f) => resteAPayer(f) >= a.montant_ttc)))
      .catch(() => setFactures([]));
  }, [a.emf_id, a.montant_ttc]);
  const valide = mode === 'REMBOURSEMENT' ? !!regleLe && reference.trim().length >= 3 : !!factureId;

  const valider = async () => {
    setEnvoi(true);
    try {
      const r = await reglerAvoir(a.id, mode === 'REMBOURSEMENT' ? { mode, regleLe, reference } : { mode, factureId });
      const numero = factures?.find((f) => f.id === factureId)?.numero;
      onRegle(
        mode === 'REMBOURSEMENT'
          ? `Remboursement de l’avoir ${a.numero} enregistré.`
          : `Avoir ${a.numero} déduit de la facture ${numero}${r.facture_soldee ? ', qui est soldée.' : '.'}`,
      );
    } catch (e) {
      onErreur(messageErreurRegistre(e));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="carte carte-edition sans-impression">
      <h2>Régler cet avoir : {formaterFcfa(a.montant_ttc)} dus à l’EMF</h2>
      <div className="choix-statut" role="radiogroup" aria-label="Mode de règlement">
        {(
          [
            ['REMBOURSEMENT', 'Remboursement versé'],
            ['DEDUCTION', 'Déduire d’une facture à payer'],
          ] as const
        ).map(([v, l]) => (
          <label key={v} className={`option-statut ${mode === v ? 'choisie' : ''}`}>
            <input type="radio" name="mode-reglement" checked={mode === v} onChange={() => setMode(v)} />
            {l}
          </label>
        ))}
      </div>
      {mode === 'REMBOURSEMENT' ? (
        <div className="grille-champs">
          <Champ libelle="Remboursé le" type="date" valeur={regleLe} min={a.date_emission} max={aujourdhui()} onChange={setRegleLe} />
          <Champ libelle="Référence du remboursement" valeur={reference} onChange={setReference} maxLength={80} placeholder="n° de virement, de chèque…" />
        </div>
      ) : factures && factures.length > 0 ? (
        <div className="champ">
          <label htmlFor="facture-deduction">Facture à réduire</label>
          <select id="facture-deduction" value={factureId} onChange={(e) => setFactureId(e.target.value)}>
            <option value="">— Choisir —</option>
            {factures.map((f) => (
              <option key={f.id} value={f.id}>
                {f.numero} · {libelleMois(f.periode)} · reste {formaterFcfa(resteAPayer(f))}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="doux">
          {factures ? 'Aucune facture à payer de cet EMF n’a un reste suffisant : un avoir se déduit en une seule fois.' : 'Chargement des factures…'}
        </p>
      )}
      <p className="doux">Le règlement porte sur le montant entier et ne se modifie plus une fois enregistré.</p>
      <div className="actions">
        <button type="button" className="btn btn-primaire" disabled={envoi || !valide} onClick={() => void valider()}>
          {envoi ? 'Enregistrement…' : 'Enregistrer le règlement'}
        </button>
      </div>
    </div>
  );
}

const effetAvoir = (a: Avoir) =>
  a.reglement_mode === 'REMBOURSEMENT'
    ? 'Remboursé'
    : a.reglement_mode === 'DEDUCTION'
      ? `Déduit de ${a.deduit_facture_numero}`
      : a.a_rembourser
        ? 'À rembourser'
        : a.total
          ? 'Annulation'
          : 'Déduit';

export function TableAvoirs({
  base,
  avoirs,
  noms,
  afficherEmf,
  sansCarte,
}: {
  base: string;
  avoirs: Avoir[];
  noms: Noms;
  afficherEmf: boolean;
  sansCarte?: boolean;
}) {
  const table = (
    <table className="tableau">
      <thead>
        <tr>
          <th>Avoir</th>
          {afficherEmf && <th>EMF</th>}
          <th>Facture</th>
          <th>Émis le</th>
          <th>Motif</th>
          <th className="num">Total TTC</th>
          <th>Effet</th>
        </tr>
      </thead>
      <tbody>
        {avoirs.map((a) => (
          <tr key={a.id}>
            <td>
              <Link to={`${base}/avoir/${a.id}`}>
                <strong>{a.numero}</strong>
              </Link>
            </td>
            {afficherEmf && <td>{noms[a.emf_id] ?? a.emf_id}</td>}
            <td>
              <Link to={`${base}/facture/${a.facture_id}`}>{a.facture_numero}</Link>
            </td>
            <td className="nowrap">{dateCourte(a.date_emission)}</td>
            <td>{a.motif}</td>
            <td className="num nowrap">{formaterFcfa(a.montant_ttc)}</td>
            <td>
              <span className={`pastille ${resteARembourser(a) ? 'pastille-avert' : a.reglement_mode ? 'pastille-ok' : 'pastille-neutre'}`}>{effetAvoir(a)}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return sansCarte ? <div className="defilement-x">{table}</div> : <div className="carte carte-tableau">{table}</div>;
}

/** Liste des avoirs du périmètre (chargée à part), affichée seulement s'il y en a. */
export function ListeAvoirs({ base, noms, afficherEmf }: { base: string; noms: Noms; afficherEmf: boolean }) {
  const [avoirs, setAvoirs] = useState<Avoir[]>([]);
  useEffect(() => {
    listerAvoirs()
      .then(setAvoirs)
      .catch(console.error);
  }, []);
  if (avoirs.length === 0) return null;
  const aRembourser = avoirs.filter(resteARembourser).reduce((s, a) => s + a.montant_ttc, 0);
  return (
    <>
      <h2>Avoirs</h2>
      {aRembourser > 0 && (
        <p className="doux">
          Dont <strong>{formaterFcfa(aRembourser)}</strong> sur des factures déjà payées (à rembourser ou à déduire d’une prochaine facture).
        </p>
      )}
      <TableAvoirs base={base} avoirs={avoirs} noms={noms} afficherEmf={afficherEmf} />
    </>
  );
}

// ---------------------------------------------------------------- Listes

export function TableFactures({ base, factures, noms, afficherEmf }: { base: string; factures: Facture[]; noms: Noms; afficherEmf: boolean }) {
  return (
    <div className="carte carte-tableau">
      <table className="tableau">
        <thead>
          <tr>
            <th>Facture</th>
            {afficherEmf && <th>EMF</th>}
            <th>Période</th>
            <th>Émise le</th>
            <th>Échéance</th>
            <th className="num">Total TTC</th>
            <th>Statut</th>
          </tr>
        </thead>
        <tbody>
          {factures.map((f) => (
            <tr key={f.id}>
              <td>
                <Link to={`${base}/facture/${f.id}`}>
                  <strong>{f.numero}</strong>
                </Link>
              </td>
              {afficherEmf && <td>{noms[f.emf_id] ?? f.emf_id}</td>}
              <td className="premiere-majuscule">{libelleMois(f.periode)}</td>
              <td className="nowrap">{dateCourte(f.date_emission)}</td>
              <td className="nowrap">{dateCourte(f.date_echeance)}</td>
              <td className="num nowrap">
                {formaterFcfa(f.montant_ttc)}
                {f.avoirs_ttc > 0 && <div className="doux">avoirs {formaterFcfa(f.avoirs_ttc)}</div>}
                {f.deductions_ttc > 0 && <div className="doux">déductions {formaterFcfa(f.deductions_ttc)}</div>}
              </td>
              <td>
                <PastilleFacture f={f} />
              </td>
            </tr>
          ))}
          {factures.length === 0 && (
            <tr>
              <td colSpan={afficherEmf ? 7 : 6} className="vide">
                Aucune facture.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function TableReleves({ base, releves, noms, afficherEmf }: { base: string; releves: Releve[]; noms: Noms; afficherEmf: boolean }) {
  return (
    <div className="carte carte-tableau">
      <table className="tableau">
        <thead>
          <tr>
            <th>Période</th>
            {afficherEmf && <th>EMF</th>}
            <th className="num">Commissions prélevées</th>
            <th className="num">Montant HT</th>
            <th>Statut</th>
            <th>Facture</th>
          </tr>
        </thead>
        <tbody>
          {releves.map((r) => (
            <tr key={r.id} className={r.statut === 'ANNULE' ? 'ligne-inactive' : ''}>
              <td>
                <Link to={`${base}/releve/${r.id}`} className="premiere-majuscule">
                  {libelleMois(r.periode)}
                </Link>
              </td>
              {afficherEmf && <td>{noms[r.emf_id] ?? r.emf_id}</td>}
              <td className="num nowrap">{formaterFcfa(r.total_commissions)}</td>
              <td className="num nowrap">{formaterFcfa(r.montant_ht)}</td>
              <td>
                <PastilleReleve statut={r.statut} />
              </td>
              <td>{r.facture_id ? <Link to={`${base}/facture/${r.facture_id}`}>{r.facture_numero}</Link> : '—'}</td>
            </tr>
          ))}
          {releves.length === 0 && (
            <tr>
              <td colSpan={afficherEmf ? 6 : 5} className="vide">
                Aucun relevé.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
