import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../auth/AuthProvider';
import { aUnRole, ROLES } from '../../../auth/roles';
import { Champ, ChampCase, ChampNombre, ChampSelect } from '../../../components/Champ';
import { CarteEdition } from '../../../components/Edition';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { formaterDateHeure, formaterFcfa } from '../../../lib/format';
import { messageErreurEcriture, lireEmf } from '../../../services/emf';
import { formaterDuree } from '../../../services/reclamationsRegles';
import { listerSousCollection, LIBELLES_OPERATEUR, type AvecId, type CompteMarchand } from '../../../services/referentielEmf';
import { demanderReapprovisionnement, LIBELLES_TYPE_VALIDATION, listerValidations, refuser, signer, type Validation } from '../../../services/validations';
import {
  MESSAGES_REFUS,
  minutesRestantes,
  peutRefuser,
  raisonDeNePasSigner,
  signaturesRestantes,
  statutAffiche,
  type DemandeValidation,
} from '../../../services/validationsRegles';
import { useMessage } from '../../admin/plateforme/usePlateforme';
import { Chargement } from '../../../components/EtatVide';

const LIBELLES_STATUT = { EN_ATTENTE: 'En attente', APPROUVEE: 'Approuvée', REJETEE: 'Refusée', EXECUTEE: 'Exécutée', EXPIREE: 'Expirée' } as const;
const CLASSES_STATUT = { EN_ATTENTE: 'pastille-avert', APPROUVEE: 'pastille-ok', REJETEE: 'pastille-off', EXECUTEE: 'pastille-ok', EXPIREE: 'pastille-off' } as const;

const versRegles = (v: Validation): DemandeValidation => ({ ...v, expire_le: v.expire_le.toDate() });

/** Validations en attente du portail EMF : le principe des « quatre yeux » [EMF-11, SFD-05, RG-07]. */
export function ValidationsModule() {
  const { session } = useAuth();
  const emfId = session?.emfId ?? '';
  const uid = session?.utilisateur.uid ?? '';
  const monNom = session?.fiche ? `${session.fiche.prenoms} ${session.fiche.nom}` : (session?.utilisateur.email ?? 'EMF');
  const estValideur = !!session && aUnRole(session.roles, [ROLES.VALIDEUR_EMF, ROLES.GESTIONNAIRE_EMF]);
  const estGestionnaire = !!session && aUnRole(session.roles, [ROLES.GESTIONNAIRE_EMF]);
  const { message, signaler } = useMessage();
  const [demandes, setDemandes] = useState<Validation[] | null>(null);
  const [onglet, setOnglet] = useState<'a-traiter' | 'historique'>('a-traiter');
  const [version, setVersion] = useState(0);
  const [nouvelle, setNouvelle] = useState(false);
  const [maintenant, setMaintenant] = useState(() => new Date());
  const [seuil, setSeuil] = useState<number | null>(null);

  useEffect(() => {
    let actif = true;
    listerValidations(emfId)
      .then((l) => {
        if (!actif) return;
        setDemandes(l);
        setMaintenant(new Date());
      })
      .catch((e) => {
        console.error(e);
        if (actif) signaler('erreur', 'Impossible de charger les validations.');
      });
    lireEmf(emfId)
      .then((e) => actif && setSeuil(e?.parametres.seuil_retrait_double_validation ?? null))
      .catch(() => {});
    return () => {
      actif = false;
    };
  }, [emfId, version, signaler]);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  const { aTraiter, historique } = useMemo(() => {
    const liste = demandes ?? [];
    return {
      aTraiter: liste.filter((d) => statutAffiche(versRegles(d), maintenant) === 'EN_ATTENTE').sort((a, b) => a.expire_le.toMillis() - b.expire_le.toMillis()),
      historique: liste
        .filter((d) => statutAffiche(versRegles(d), maintenant) !== 'EN_ATTENTE')
        .sort((a, b) => (b.created_at?.toMillis() ?? 0) - (a.created_at?.toMillis() ?? 0)),
    };
  }, [demandes, maintenant]);
  const pourMoi = aTraiter.filter((d) => raisonDeNePasSigner(versRegles(d), uid, estValideur, maintenant) === null).length;

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Validations en attente</h1>
          <p className="sous-titre">
            Aucun mouvement important ne part sur la décision d’une seule personne : chaque demande exige la signature d’une ou deux
            autres personnes de l’EMF{seuil !== null ? ` (seuil actuel : ${formaterFcfa(seuil)})` : ''}. Une demande expire après 48 h.
          </p>
        </div>
        {estGestionnaire && !nouvelle && (
          <button type="button" className="btn btn-secondaire" onClick={() => setNouvelle(true)}>
            Demander un réapprovisionnement
          </button>
        )}
      </div>
      <MessageModule message={message} />
      {demandes && pourMoi > 0 && <p className="alerte alerte-avertissement">{pourMoi} demande(s) attendent votre signature.</p>}

      {nouvelle && (
        <FormulaireReappro
          emfId={emfId}
          onAnnuler={() => setNouvelle(false)}
          onEnvoyer={async (compte, montant, motif) => {
            try {
              await demanderReapprovisionnement(emfId, compte, montant, motif, monNom);
              signaler('ok', 'Demande de réapprovisionnement enregistrée : une autre personne de l’EMF doit la valider.');
              recharger();
              return true;
            } catch (e) {
              signaler('erreur', messageErreurEcriture(e));
              return false;
            }
          }}
        />
      )}

      <Onglets
        onglets={[
          { id: 'a-traiter', libelle: `À traiter (${aTraiter.length})` },
          { id: 'historique', libelle: `Historique (${historique.length})` },
        ]}
        actif={onglet}
        onChange={setOnglet}
      />
      {!demandes && <Chargement />}
      <div className="pile">
        {(onglet === 'a-traiter' ? aTraiter : historique).map((d) => (
          <CarteDemande
            key={d.id}
            demande={d}
            uid={uid}
            estValideur={estValideur}
            maintenant={maintenant}
            onSigner={async () => {
              try {
                await signer(d, monNom);
                signaler('ok', signaturesRestantes(versRegles(d)) <= 1 ? 'Demande approuvée.' : 'Signature enregistrée : une seconde personne doit encore signer.');
                recharger();
              } catch (e) {
                signaler('erreur', messageErreurEcriture(e));
              }
            }}
            onRefuser={async (motif) => {
              try {
                await refuser(d, motif, monNom);
                signaler('ok', 'Demande refusée.');
                recharger();
                return true;
              } catch (e) {
                signaler('erreur', messageErreurEcriture(e));
                return false;
              }
            }}
          />
        ))}
        {demandes && (onglet === 'a-traiter' ? aTraiter : historique).length === 0 && (
          <p className="vide doux">{onglet === 'a-traiter' ? 'Aucune demande en attente.' : 'Aucune demande traitée.'}</p>
        )}
      </div>
    </section>
  );
}

function CarteDemande({
  demande: d,
  uid,
  estValideur,
  maintenant,
  onSigner,
  onRefuser,
}: {
  demande: Validation;
  uid: string;
  estValideur: boolean;
  maintenant: Date;
  onSigner: () => Promise<void>;
  onRefuser: (motif: string) => Promise<boolean>;
}) {
  const regles = versRegles(d);
  const statut = statutAffiche(regles, maintenant);
  const raison = raisonDeNePasSigner(regles, uid, estValideur, maintenant);
  const [verifie, setVerifie] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState(false);
  const restant = minutesRestantes(regles, maintenant);
  const signatures = d.approbateurs.map((u) => ({ uid: u, ...d.signatures[u] }));

  return (
    <article className={`carte carte-validation ${statut === 'EN_ATTENTE' ? 'en-attente' : ''}`}>
      <div className="entete-section">
        <div>
          <span className="doux">{LIBELLES_TYPE_VALIDATION[d.type]}</span>
          <h3 className="montant-validation">{formaterFcfa(d.montant)}</h3>
        </div>
        <div className="statut-validation">
          <span className={`pastille ${CLASSES_STATUT[statut]}`}>{LIBELLES_STATUT[statut]}</span>
          {statut === 'EN_ATTENTE' && <span className={restant < 6 * 60 ? 'texte-erreur' : 'doux'}>expire dans {formaterDuree(restant)}</span>}
        </div>
      </div>

      <dl className="details">
        {d.objet.client_nom && (
          <>
            <dt>Client</dt>
            <dd>{d.objet.client_nom}</dd>
          </>
        )}
        {d.objet.numero_mobile_money && (
          <>
            <dt>Vers</dt>
            <dd>
              {d.objet.operateur ? LIBELLES_OPERATEUR[d.objet.operateur] : ''} {d.objet.numero_mobile_money}
            </dd>
          </>
        )}
        {d.objet.collecte_titre && (
          <>
            <dt>Collecte</dt>
            <dd>{d.objet.collecte_titre}</dd>
          </>
        )}
        {d.objet.validations_groupe && (
          <>
            <dt>Déjà validé par le groupe</dt>
            <dd>{d.objet.validations_groupe.join(', ')}</dd>
          </>
        )}
        {d.objet.beneficiaire && (
          <>
            <dt>Bénéficiaire</dt>
            <dd>{d.objet.beneficiaire}</dd>
          </>
        )}
        {d.objet.compte && (
          <>
            <dt>Compte marchand</dt>
            <dd>{LIBELLES_OPERATEUR[d.objet.compte]}</dd>
          </>
        )}
        {d.objet.motif && (
          <>
            <dt>Motif</dt>
            <dd>{d.objet.motif}</dd>
          </>
        )}
        <dt>Demandé par</dt>
        <dd>
          {d.demandeur.nom} <span className="doux">({d.demandeur.type === 'CLIENT' ? 'client' : d.demandeur.type === 'PERSONNEL' ? 'EMF' : 'plateforme'}), le {formaterDateHeure(d.created_at)}</span>
        </dd>
        <dt>Signatures</dt>
        <dd>
          {signatures.length === 0 && <span className="doux">aucune</span>}
          {signatures.map((s) => (
            <div key={s.uid}>
              ✓ {s.nom} <span className="doux">le {formaterDateHeure(s.le)}</span>
            </div>
          ))}
          {statut === 'EN_ATTENTE' && (
            <div className="doux">
              {signaturesRestantes(regles)} signature(s) encore nécessaire(s) sur {d.signatures_requises}
            </div>
          )}
        </dd>
        {d.statut === 'REJETEE' && (
          <>
            <dt>Refusée par</dt>
            <dd>
              {d.rejete_nom} <span className="doux">le {formaterDateHeure(d.rejete_le)}</span> : {d.motif_rejet}
            </dd>
          </>
        )}
        {d.statut === 'APPROUVEE' && (
          <>
            <dt>Suite</dt>
            <dd className="doux">
              {d.execution?.statut === 'EXECUTE' && 'Exécutée dans le registre financier.'}
              {d.execution?.statut === 'EN_ATTENTE_OPERATEUR' && 'Fonds réservés dans le registre : en attente de l’opérateur.'}
              {d.execution?.statut === 'ECHEC' && (
                <span className="texte-alerte">Échec d’exécution : {d.execution.message ?? 'erreur registre'}</span>
              )}
              {!d.execution && 'Exécution par la plateforme (ordre de paiement envoyé à l’opérateur).'}
            </dd>
          </>
        )}
      </dl>

      {statut === 'EN_ATTENTE' &&
        (refus ? (
          <FormulaireRefus onAnnuler={() => setRefus(false)} onRefuser={onRefuser} />
        ) : (
          <div className="pile decision-validation">
            {raison === null ? (
              <>
                <ChampCase
                  libelle="J’ai vérifié le montant, le bénéficiaire et la cohérence de cette demande avec l’activité du client."
                  coche={verifie}
                  onChange={setVerifie}
                />
                <div className="actions-formulaire">
                  {peutRefuser(regles, estValideur, maintenant) && (
                    <button type="button" className="btn btn-secondaire" onClick={() => setRefus(true)} disabled={envoi}>
                      Refuser
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primaire"
                    disabled={!verifie || envoi}
                    onClick={async () => {
                      setEnvoi(true);
                      try {
                        await onSigner();
                      } finally {
                        setEnvoi(false);
                      }
                    }}
                  >
                    {envoi ? 'Signature…' : signaturesRestantes(regles) > 1 ? 'Signer (1re signature)' : 'Signer et approuver'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="alerte alerte-info">{MESSAGES_REFUS[raison]}</p>
                {peutRefuser(regles, estValideur, maintenant) && (
                  <div className="actions-formulaire">
                    <button type="button" className="btn btn-secondaire" onClick={() => setRefus(true)}>
                      {d.demandeur.uid === uid ? 'Annuler ma demande' : 'Refuser'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}
    </article>
  );
}

function FormulaireRefus({ onAnnuler, onRefuser }: { onAnnuler: () => void; onRefuser: (motif: string) => Promise<boolean> }) {
  const [motif, setMotif] = useState('');
  const [tentative, setTentative] = useState(false);
  return (
    <CarteEdition
      titre="Refuser la demande"
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (motif.trim().length < 5) return false;
        return onRefuser(motif);
      }}
    >
      <Champ libelle="Motif du refus" required valeur={motif} onChange={setMotif} erreur={tentative && motif.trim().length < 5 ? '5 caractères minimum.' : undefined} maxLength={500} />
    </CarteEdition>
  );
}

function FormulaireReappro({
  emfId,
  onAnnuler,
  onEnvoyer,
}: {
  emfId: string;
  onAnnuler: () => void;
  onEnvoyer: (compte: 'MTN' | 'AIRTEL', montant: number, motif: string) => Promise<boolean>;
}) {
  const [comptes, setComptes] = useState<AvecId<CompteMarchand>[]>([]);
  const [compte, setCompte] = useState<'MTN' | 'AIRTEL'>('MTN');
  const [montant, setMontant] = useState(NaN);
  const [motif, setMotif] = useState('');
  const [tentative, setTentative] = useState(false);

  useEffect(() => {
    listerSousCollection(emfId, 'comptes_marchands')
      .then(setComptes)
      .catch(() => setComptes([]));
  }, [emfId]);
  const infos = comptes.find((c) => c.operateur === compte);
  const erreurs = {
    montant: !Number.isInteger(montant) || montant <= 0 ? 'Montant entier positif en FCFA.' : undefined,
    motif: motif.trim().length < 5 ? '5 caractères minimum.' : undefined,
  };

  return (
    <CarteEdition
      titre="Réapprovisionnement d’un compte marchand"
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (erreurs.montant || erreurs.motif) return false;
        return onEnvoyer(compte, montant, motif);
      }}
    >
      <p className="doux">
        Virement de la banque de l’EMF vers le compte marchand, pour pouvoir payer les retraits des clients (SFD-07). Une autre personne de
        l’EMF devra signer avant toute exécution.
      </p>
      <div className="grille-champs">
        <ChampSelect libelle="Compte marchand" valeur={compte} options={['MTN', 'AIRTEL'] as const} libelles={LIBELLES_OPERATEUR} onChange={setCompte} aide={infos ? `N° ${infos.numero_marchand} · seuil bas ${formaterFcfa(infos.seuil_liquidite_bas)}` : 'Compte non configuré dans le référentiel.'} />
        <ChampNombre libelle="Montant" valeur={montant} onChange={setMontant} erreur={tentative ? erreurs.montant : undefined} suffixe="FCFA" />
      </div>
      <Champ libelle="Motif" required valeur={motif} onChange={setMotif} erreur={tentative ? erreurs.motif : undefined} maxLength={500} placeholder="ex. Solde sous le seuil bas, nombreux retraits prévus en fin de mois" />
    </CarteEdition>
  );
}
