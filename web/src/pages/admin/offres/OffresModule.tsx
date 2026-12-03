import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../auth/AuthProvider';
import { aUnRole, ROLES } from '../../../auth/roles';
import { Champ, ChampCase, ChampNombre, ChampSelect } from '../../../components/Champ';
import { CarteEdition, PastilleActif, ouNull, ouVide } from '../../../components/Edition';
import { MessageModule, Onglets } from '../../../components/Onglets';
import { UiIcon } from '../../../components/UiIcon';
import { formaterFcfa } from '../../../lib/format';
import {
  LIBELLES_TYPE_COMMISSION,
  TYPES_COMMISSION,
  chevauchements,
  montantCommission,
  regleApplicable,
  type RegleCommission,
  type TypeCommission,
} from '../../../services/commissions';
import { listerEmf, messageErreurEcriture, type Emf } from '../../../services/emf';
import {
  CATALOGUE_DROITS,
  OFFRES_PRESENTATION,
  TAUX_TVA_PAR_DEFAUT,
  decrireDroit,
  droitAccorde,
  prixTtc,
  type Droits,
  type Offre,
} from '../../../services/offres';
import { enregistrerPlateforme, lireIdentiteSociete, lireParametresFiscaux, type IdentiteSociete } from '../../../services/plateforme';
import { aujourdhui, MOTIF_DATE, sansId } from '../../../services/referentielEmf';
import { OngletTontines } from './TontinesOnglet';
import { useCollectionPlateforme, useMessage, type Signaler } from '../plateforme/usePlateforme';

type Onglet = 'offres' | 'commissions' | 'tontines' | 'fiscalite';

function usePeutModifier() {
  const { session } = useAuth();
  return !!session && aUnRole(session.roles, [ROLES.SUPER_ADMIN, ROLES.ADMIN_NTEMO]);
}

/** Taux de TVA en vigueur (défaut 18,9 % tant qu'il n'est pas enregistré). */
function useTauxTva(version: number) {
  const [tva, setTva] = useState<{ taux_tva: number; defini: boolean } | null>(null);
  useEffect(() => {
    lireParametresFiscaux()
      .then(setTva)
      .catch(() => setTva({ taux_tva: TAUX_TVA_PAR_DEFAUT, defini: false }));
  }, [version]);
  return tva;
}

export function OffresModule() {
  const [onglet, setOnglet] = useState<Onglet>('offres');
  const { message, signaler, effacer } = useMessage();
  const peutModifier = usePeutModifier();
  const [versionTva, setVersionTva] = useState(0);
  const tva = useTauxTva(versionTva);

  return (
    <section>
      <h1>Offres et commissions</h1>
      <p className="sous-titre">
        Ce que paient les clients (abonnements) et ce qui est prélevé sur les tontines et les collectes (commissions).
      </p>
      <MessageModule message={message} />
      {!peutModifier && <p className="alerte alerte-info">Consultation seule : seuls les administrateurs NTÊMO modifient ces réglages.</p>}
      <Onglets
        onglets={[
          { id: 'offres', libelle: 'Offres d’abonnement' },
          { id: 'commissions', libelle: 'Commissions' },
          { id: 'tontines', libelle: 'Règles de tontine' },
          { id: 'fiscalite', libelle: 'TVA et facturation' },
        ]}
        actif={onglet}
        onChange={(o) => {
          setOnglet(o);
          effacer();
        }}
      />
      <div className="carte">
        {onglet === 'offres' && tva && <OngletOffres peutModifier={peutModifier} signaler={signaler} tauxTva={tva.taux_tva} />}
        {onglet === 'commissions' && <OngletCommissions peutModifier={peutModifier} signaler={signaler} />}
        {onglet === 'tontines' && <OngletTontines peutModifier={peutModifier} signaler={signaler} />}
        {onglet === 'fiscalite' && tva && (
          <OngletFiscalite
            key={versionTva}
            peutModifier={peutModifier}
            signaler={signaler}
            tva={tva}
            onEnregistre={() => setVersionTva((v) => v + 1)}
          />
        )}
      </div>
      {onglet === 'fiscalite' && <CarteIdentite peutModifier={peutModifier} signaler={signaler} />}
    </section>
  );
}

// ---------- Offres ----------

const COULEURS_OFFRE: Record<string, string> = {
  GRATUIT: 'offre-gratuit',
  STANDARD: 'offre-standard',
  PREMIUM: 'offre-premium',
  COMMUNAUTES: 'offre-communautes',
};

function OngletOffres({ peutModifier, signaler, tauxTva }: { peutModifier: boolean; signaler: Signaler; tauxTva: number }) {
  const { elements, enregistrer, recharger } = useCollectionPlateforme('offres', signaler);
  const [edition, setEdition] = useState<Offre | null>(null);
  const [initialisation, setInitialisation] = useState(false);

  if (!elements) return <p className="doux">Chargement…</p>;
  const offres = [...elements].sort((a, b) => a.ordre - b.ordre);

  async function initialiser() {
    setInitialisation(true);
    try {
      // Une écriture (et une entrée de journal) par offre : le journal vise le code de l'offre.
      for (const o of OFFRES_PRESENTATION) {
        if (!elements?.some((e) => e.id === o.code)) await enregistrerPlateforme('offres', o.code, o, null);
      }
      signaler('ok', 'Les 4 offres de la présentation ont été créées. Vérifiez les limites proposées.');
      recharger();
    } catch (e) {
      signaler('erreur', messageErreurEcriture(e));
    } finally {
      setInitialisation(false);
    }
  }

  const actives = offres.filter((o) => o.actif).length;

  return (
    <div className="pile">
      <div className="grille-indicateurs grille-indicateurs-larges">
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Offres actives</span>
            <span className="indicateur-icone">
              <UiIcon nom="layers" taille={18} />
            </span>
          </div>
          <strong>{actives}</strong>
          <span className="indicateur-meta">sur {offres.length} formule(s) configurée(s)</span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">TVA appliquée</span>
            <span className="indicateur-icone">
              <UiIcon nom="wallet" taille={18} />
            </span>
          </div>
          <strong>{(tauxTva * 100).toLocaleString('fr-FR')} %</strong>
          <span className="indicateur-meta">calcul automatique du prix TTC</span>
        </div>
        <div className="carte indicateur">
          <div className="indicateur-entete">
            <span className="indicateur-titre">Commission standard</span>
            <span className="indicateur-icone indicateur-icone-vert">
              <UiIcon nom="activity" taille={18} />
            </span>
          </div>
          <strong>1 %</strong>
          <span className="indicateur-meta">sur chaque tour de tontine et collecte</span>
        </div>
      </div>

      <p className="doux titre-avec-icone note-offres">
        <UiIcon nom="info" taille={16} />
        <span>
          Prix saisis <strong>hors taxes</strong> ; le prix TTC inclut la TVA de {(tauxTva * 100).toLocaleString('fr-FR')} %. Les
          droits de chaque offre sont ajustables sans redéveloppement.
        </span>
      </p>

      {offres.length === 0 && (
        <div className="alerte alerte-info">
          <p>Aucune offre n’est encore définie.</p>
          {peutModifier && (
            <button type="button" className="btn btn-primaire" onClick={initialiser} disabled={initialisation}>
              {initialisation ? 'Création…' : 'Créer les 4 offres de la présentation'}
            </button>
          )}
        </div>
      )}

      {edition && (
        <OffreForm
          initiale={edition}
          tauxTva={tauxTva}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(o) => {
            const avant = elements.find((e) => e.id === o.code);
            return enregistrer(o.code, o, avant ? sansId(avant) : null, `Offre ${o.nom} enregistrée.`);
          }}
        />
      )}

      <div className="grille-offres">
        {offres.map((o) => (
          <article key={o.id} className={`carte-offre ${COULEURS_OFFRE[o.code] ?? ''} ${o.actif ? '' : 'inactive'}`}>
            <header>
              <span className="offre-cible">{o.cible === 'COMMUNAUTE' ? 'Communautés' : 'Particuliers'}</span>
              <h3>{o.nom}</h3>
              <span className="prix">{o.prix_mensuel_ht === 0 ? (o.code === 'GRATUIT' ? '0 FCFA' : 'Prix à fixer') : `${formaterFcfa(o.prix_mensuel_ht)} HT / mois`}</span>
              {o.prix_mensuel_ht > 0 && <span className="prix-ttc">{formaterFcfa(prixTtc(o.prix_mensuel_ht, tauxTva))} TTC</span>}
            </header>
            <div className="corps-offre">
              <p className="offre-description">{o.description}</p>
              <ul className="liste-droits">
                {CATALOGUE_DROITS.filter((d) => droitAccorde(d, o.droits[d.code])).map((d) => (
                  <li key={d.code}>
                    <span className="droit-coche" aria-hidden="true">✓</span>
                    <span>
                      {d.libelle}
                      {d.type === 'limite' && <strong> : {decrireDroit(d, o.droits[d.code])}</strong>}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="pied-offre">
                <PastilleActif actif={o.actif} />
                {peutModifier && !edition && (
                  <button type="button" className="btn btn-secondaire btn-petit" onClick={() => setEdition(sansId(o))}>
                    Modifier
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {offres.length > 0 && <TableauComparatif offres={offres} />}
    </div>
  );
}

function TableauComparatif({ offres }: { offres: Offre[] }) {
  return (
    <div className="pile">
      <h3>Comparatif des droits</h3>
      <div className="carte-tableau">
        <table className="tableau tableau-compact">
          <thead>
            <tr>
              <th>Droit</th>
              {offres.map((o) => (
                <th key={o.code}>{o.nom}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CATALOGUE_DROITS.map((d) => (
              <tr key={d.code}>
                <td>{d.libelle}</td>
                {offres.map((o) => {
                  const texte = decrireDroit(d, o.droits[d.code]);
                  return (
                    <td key={o.code}>
                      {texte === 'Oui' ? (
                        <span className="texte-ok" aria-label="Inclus">✓</span>
                      ) : texte === 'Illimité' ? (
                        <span className="comparatif-illimite">Illimité</span>
                      ) : texte === 'Non' ? (
                        <span className="doux">—</span>
                      ) : (
                        <strong>{texte}</strong>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OffreForm({
  initiale,
  tauxTva,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: Offre;
  tauxTva: number;
  onAnnuler: () => void;
  onEnregistrer: (o: Offre) => Promise<boolean>;
}) {
  const [o, setO] = useState(initiale);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof Offre>(k: K, v: Offre[K]) => setO((x) => ({ ...x, [k]: v }));
  const majDroit = (code: string, v: Droits[string]) => setO((x) => ({ ...x, droits: { ...x.droits, [code]: v } }));

  const erreurs: Record<string, string> = {};
  if (tentative) {
    if (o.nom.trim().length < 2) erreurs.nom = 'Obligatoire.';
    if (!Number.isInteger(o.prix_mensuel_ht) || o.prix_mensuel_ht < 0) erreurs.prix = 'Montant entier positif en FCFA.';
    for (const d of CATALOGUE_DROITS) {
      const v = o.droits[d.code];
      if (d.type === 'limite' && typeof v === 'number' && (!Number.isInteger(v) || v < 0)) erreurs[d.code] = 'Entier positif.';
    }
  }

  const groupes = [...new Set(CATALOGUE_DROITS.map((d) => d.groupe))];

  return (
    <CarteEdition
      titre={`Offre ${initiale.nom}`}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        const propre: Offre = { ...o, nom: o.nom.trim(), description: o.description.trim() };
        if (propre.nom.length < 2 || !Number.isInteger(propre.prix_mensuel_ht) || propre.prix_mensuel_ht < 0) return false;
        if (CATALOGUE_DROITS.some((d) => d.type === 'limite' && typeof propre.droits[d.code] === 'number' && !(Number.isInteger(propre.droits[d.code]) && (propre.droits[d.code] as number) >= 0))) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Nom" required valeur={o.nom} onChange={(v) => maj('nom', v)} erreur={erreurs.nom} />
        <ChampNombre
          libelle="Prix mensuel HT"
          valeur={o.prix_mensuel_ht}
          onChange={(v) => maj('prix_mensuel_ht', v)}
          erreur={erreurs.prix}
          aide={Number.isInteger(o.prix_mensuel_ht) ? `FCFA HT, soit ${formaterFcfa(prixTtc(o.prix_mensuel_ht, tauxTva))} TTC` : 'FCFA HT'}
        />
        <ChampSelect libelle="Destinée aux" valeur={o.cible} options={['PARTICULIER', 'COMMUNAUTE'] as const} libelles={{ PARTICULIER: 'Particuliers', COMMUNAUTE: 'Communautés' }} onChange={(v) => maj('cible', v)} />
        <ChampCase libelle="Offre proposée aux clients" coche={o.actif} onChange={(v) => maj('actif', v)} aide="Décochée : invisible dans l’application." />
      </div>
      <Champ libelle="Description" valeur={o.description} onChange={(v) => maj('description', v)} maxLength={500} />

      {groupes.map((g) => (
        <fieldset key={g} className="groupe-droits">
          <legend>{g}</legend>
          <div className="grille-champs">
            {CATALOGUE_DROITS.filter((d) => d.groupe === g).map((d) =>
              d.type === 'booleen' ? (
                <ChampCase key={d.code} libelle={d.libelle} coche={o.droits[d.code] === true} onChange={(v) => majDroit(d.code, v)} />
              ) : (
                <ChampLimite key={d.code} libelle={d.libelle} valeur={o.droits[d.code]} onChange={(v) => majDroit(d.code, v)} erreur={erreurs[d.code]} />
              ),
            )}
          </div>
        </fieldset>
      ))}
    </CarteEdition>
  );
}

/** Limite : un nombre (0 = non autorisé) ou « illimité » (null). */
function ChampLimite({
  libelle,
  valeur,
  onChange,
  erreur,
}: {
  libelle: string;
  valeur: Droits[string] | undefined;
  onChange: (v: number | null) => void;
  erreur?: string;
}) {
  const illimite = valeur === null;
  const nombre = typeof valeur === 'number' ? valeur : 0;
  return (
    <div className="champ-limite">
      <ChampNombre libelle={libelle} valeur={illimite ? NaN : nombre} onChange={(v) => onChange(Number.isNaN(v) ? 0 : v)} disabled={illimite} erreur={erreur} aide="0 = non autorisé" />
      <ChampCase libelle="Illimité" coche={illimite} onChange={(v) => onChange(v ? null : 0)} />
    </div>
  );
}

// ---------- Commissions ----------

const NOUVELLE_REGLE: RegleCommission = {
  emf_id: null,
  type: 'TOUR_TONTINE',
  taux: 1,
  minimum: null,
  maximum: null,
  date_effet: '',
  date_fin: null,
  actif: true,
};

function OngletCommissions({ peutModifier, signaler }: { peutModifier: boolean; signaler: Signaler }) {
  const { elements, enregistrer, recharger } = useCollectionPlateforme('regles_commission', signaler);
  const [emfs, setEmfs] = useState<Emf[]>([]);
  const [edition, setEdition] = useState<{ id: string | null; avant: RegleCommission | null } | null>(null);
  const [initialisation, setInitialisation] = useState(false);

  useEffect(() => {
    listerEmf()
      .then(setEmfs)
      .catch(() => setEmfs([]));
  }, []);

  const regles = useMemo(
    () =>
      [...(elements ?? [])].sort(
        (a, b) => (a.emf_id ?? '').localeCompare(b.emf_id ?? '') || a.type.localeCompare(b.type) || b.date_effet.localeCompare(a.date_effet),
      ),
    [elements],
  );
  const problemes = useMemo(() => chevauchements(regles), [regles]);
  const nomEmf = (code: string | null) => (code === null ? 'Tous les EMF (règle générale)' : (emfs.find((e) => e.code === code)?.sigle ?? code));

  if (!elements) return <p className="doux">Chargement…</p>;

  async function initialiser() {
    setInitialisation(true);
    try {
      for (const type of TYPES_COMMISSION) {
        await enregistrerPlateforme('regles_commission', null, { ...NOUVELLE_REGLE, type, date_effet: aujourdhui() }, null);
      }
      signaler('ok', 'Règles générales créées : 1 % sur chaque tour de tontine et chaque retrait de collecte.');
      recharger();
    } catch (e) {
      signaler('erreur', messageErreurEcriture(e));
    } finally {
      setInitialisation(false);
    }
  }

  return (
    <div className="pile">
      <p className="doux">
        La commission d’une tontine est prélevée sur <strong>chaque tour versé</strong> ; celle d’une collecte, sur{' '}
        <strong>chaque retrait</strong> (RG-05). Une règle propre à un EMF remplace la règle générale pour cet EMF. Le montant
        est ensuite partagé entre NTÊMO et l’EMF selon leur convention.
      </p>

      {regles.length === 0 && (
        <div className="alerte alerte-avertissement">
          <p>Aucune règle de commission : les tours de tontine et les retraits de collecte ne seraient pas commissionnés.</p>
          {peutModifier && (
            <button type="button" className="btn btn-primaire" onClick={initialiser} disabled={initialisation}>
              {initialisation ? 'Création…' : 'Créer les règles de la présentation (1 %)'}
            </button>
          )}
        </div>
      )}
      {problemes.length > 0 && (
        <div className="alerte alerte-avertissement">
          <ul>
            {problemes.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {regles.length > 0 && <SimulateurCommission regles={regles} emfs={emfs} />}

      <div className="entete-section">
        <h3>Règles de commission</h3>
        {peutModifier && !edition && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEdition({ id: null, avant: null })}>
            + Ajouter une règle
          </button>
        )}
      </div>

      {edition && (
        <RegleForm
          initiale={edition.avant ?? { ...NOUVELLE_REGLE, date_effet: aujourdhui() }}
          emfs={emfs}
          titre={edition.id ? 'Modifier la règle' : 'Nouvelle règle de commission'}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(r) => enregistrer(edition.id, r, edition.avant, edition.id ? 'Règle modifiée.' : 'Règle ajoutée.')}
        />
      )}

      <div className="carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Portée</th>
              <th>Prélevée sur</th>
              <th>Taux</th>
              <th>Bornes</th>
              <th>Période</th>
              <th>Statut</th>
              {peutModifier && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {regles.map((r) => (
              <tr key={r.id} className={r.actif ? '' : 'ligne-inactive'}>
                <td>{nomEmf(r.emf_id)}</td>
                <td>{LIBELLES_TYPE_COMMISSION[r.type]}</td>
                <td className="nowrap">{r.taux.toLocaleString('fr-FR')} %</td>
                <td className="nowrap">
                  {r.minimum === null && r.maximum === null
                    ? '—'
                    : [r.minimum !== null && `min. ${formaterFcfa(r.minimum)}`, r.maximum !== null && `max. ${formaterFcfa(r.maximum)}`].filter(Boolean).join(', ')}
                </td>
                <td className="nowrap">
                  {r.date_fin ? `${dateFr(r.date_effet)} → ${dateFr(r.date_fin)}` : `depuis le ${dateFr(r.date_effet)}`}
                </td>
                <td>
                  <PastilleActif actif={r.actif} />
                </td>
                {peutModifier && (
                  <td className="actions-ligne">
                    <button type="button" className="btn-lien" onClick={() => setEdition({ id: r.id, avant: sansId(r) })}>
                      Modifier
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const dateFr = (d: string) => d.split('-').reverse().join('/');

function SimulateurCommission({ regles, emfs }: { regles: RegleCommission[]; emfs: Emf[] }) {
  const [type, setType] = useState<TypeCommission>('TOUR_TONTINE');
  const [emf, setEmf] = useState(emfs[0]?.code ?? '');
  const [montant, setMontant] = useState(50_000);
  const emfChoisi = emf || emfs[0]?.code || '';
  const regle = emfChoisi ? regleApplicable(regles, type, emfChoisi, aujourdhui()) : null;

  return (
    <div className="carte-simulateur">
      <h3>Simulateur</h3>
      <div className="grille-champs">
        <ChampSelect libelle="Opération" valeur={type} options={TYPES_COMMISSION} libelles={LIBELLES_TYPE_COMMISSION} onChange={setType} />
        {emfs.length > 0 && (
          <ChampSelect
            libelle="EMF"
            valeur={emfChoisi}
            options={emfs.map((e) => e.code)}
            libelles={Object.fromEntries(emfs.map((e) => [e.code, e.sigle]))}
            onChange={setEmf}
          />
        )}
        <ChampNombre libelle="Montant" valeur={montant} onChange={setMontant} suffixe="FCFA (tour versé ou retrait)" />
      </div>
      <p className="resultat-simulation" role="status">
        {!emfChoisi
          ? 'Créez d’abord un EMF pour simuler.'
          : !Number.isInteger(montant) || montant <= 0
            ? 'Saisissez un montant.'
            : regle
              ? (
                  <>
                    Commission : <strong>{formaterFcfa(montantCommission(regle, montant))}</strong> ({regle.taux.toLocaleString('fr-FR')} %,{' '}
                    {regle.emf_id ? 'règle propre à l’EMF' : 'règle générale'}) · le bénéficiaire reçoit{' '}
                    <strong>{formaterFcfa(montant - montantCommission(regle, montant))}</strong>
                  </>
                )
              : 'Aucune règle en vigueur aujourd’hui : pas de commission.'}
      </p>
    </div>
  );
}

function RegleForm({
  initiale,
  emfs,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: RegleCommission;
  emfs: Emf[];
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (r: RegleCommission) => Promise<boolean>;
}) {
  const [r, setR] = useState({ ...initiale, minimum: ouVide(initiale.minimum), maximum: ouVide(initiale.maximum) });
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof typeof r>(k: K, v: (typeof r)[K]) => setR((x) => ({ ...x, [k]: v }));
  const regle: RegleCommission = { ...r, minimum: ouNull(r.minimum), maximum: ouNull(r.maximum), date_fin: r.date_fin || null };

  const valider = (x: RegleCommission) => {
    const e: Record<string, string> = {};
    if (!(x.taux >= 0 && x.taux <= 100)) e.taux = 'Entre 0 et 100 %.';
    if (x.minimum !== null && !(Number.isInteger(x.minimum) && x.minimum >= 0)) e.minimum = 'Entier positif ou vide.';
    if (x.maximum !== null && !(Number.isInteger(x.maximum) && x.maximum >= 0)) e.maximum = 'Entier positif ou vide.';
    if (x.minimum !== null && x.maximum !== null && x.minimum > x.maximum) e.maximum = 'Doit être ≥ au minimum.';
    if (!MOTIF_DATE.test(x.date_effet)) e.date_effet = 'Date obligatoire.';
    if (x.date_fin && !(MOTIF_DATE.test(x.date_fin) && x.date_fin > x.date_effet)) e.date_fin = 'Doit être après la date d’effet.';
    return e;
  };
  const erreurs = tentative ? valider(regle) : {};
  const TOUS = '__TOUS__';

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(valider(regle)).length > 0) return false;
        return onEnregistrer(regle);
      }}
    >
      <div className="grille-champs">
        <ChampSelect
          libelle="Portée"
          valeur={r.emf_id ?? TOUS}
          options={[TOUS, ...emfs.map((e) => e.code)]}
          libelles={{ [TOUS]: 'Tous les EMF (règle générale)', ...Object.fromEntries(emfs.map((e) => [e.code, e.sigle])) }}
          onChange={(v) => maj('emf_id', v === TOUS ? null : v)}
        />
        <ChampSelect libelle="Prélevée sur" valeur={r.type} options={TYPES_COMMISSION} libelles={LIBELLES_TYPE_COMMISSION} onChange={(v) => maj('type', v)} />
        <ChampNombre libelle="Taux" valeur={r.taux} onChange={(v) => maj('taux', v)} erreur={erreurs.taux} decimales max={100} suffixe="% du montant" />
        <ChampNombre libelle="Commission minimum" valeur={r.minimum} onChange={(v) => maj('minimum', v)} erreur={erreurs.minimum} aide="FCFA, facultatif" />
        <ChampNombre libelle="Commission maximum" valeur={r.maximum} onChange={(v) => maj('maximum', v)} erreur={erreurs.maximum} aide="FCFA, facultatif" />
        <Champ libelle="Date d’effet" required type="date" valeur={r.date_effet} onChange={(v) => maj('date_effet', v)} erreur={erreurs.date_effet} />
        <Champ libelle="Date de fin" type="date" valeur={r.date_fin ?? ''} onChange={(v) => maj('date_fin', v || null)} erreur={erreurs.date_fin} aide="Vide = sans fin." />
        <ChampCase libelle="Règle active" coche={r.actif} onChange={(v) => maj('actif', v)} />
      </div>
    </CarteEdition>
  );
}

// ---------- TVA ----------

function OngletFiscalite({
  peutModifier,
  signaler,
  tva,
  onEnregistre,
}: {
  peutModifier: boolean;
  signaler: Signaler;
  tva: { taux_tva: number; defini: boolean };
  onEnregistre: () => void;
}) {
  const [taux, setTaux] = useState(Math.round(tva.taux_tva * 1000) / 10);
  const [envoi, setEnvoi] = useState(false);
  const valide = taux >= 0 && taux < 100;

  return (
    <div className="pile">
      <p className="doux">
        Taux appliqué aux abonnements et aux factures (FAC-06). Au Congo : TVA de 18 % majorée des centimes additionnels
        (5 % de la TVA), soit <strong>18,9 %</strong>. À confirmer avec le fiscaliste (feuille de route, phase 1).
      </p>
      {!tva.defini && <p className="alerte alerte-avertissement">Taux non encore enregistré : 18,9 % est utilisé par défaut.</p>}
      <div className="grille-champs">
        <ChampNombre libelle="Taux de TVA" valeur={taux} onChange={setTaux} decimales max={99} suffixe="%" disabled={!peutModifier} erreur={valide ? undefined : 'Entre 0 et 99 %.'} />
      </div>
      {peutModifier && (
        <div className="actions-formulaire">
          <button
            type="button"
            className="btn btn-primaire"
            disabled={!valide || envoi || (tva.defini && Math.round(taux * 10) === Math.round(tva.taux_tva * 1000))}
            onClick={async () => {
              setEnvoi(true);
              try {
                await enregistrerPlateforme(
                  'parametres_plateforme',
                  'fiscalite',
                  { taux_tva: Math.round(taux * 10) / 1000 },
                  tva.defini ? { taux_tva: tva.taux_tva } : null,
                );
                signaler('ok', 'Taux de TVA enregistré.');
                onEnregistre();
              } catch (e) {
                signaler('erreur', messageErreurEcriture(e));
              } finally {
                setEnvoi(false);
              }
            }}
          >
            {envoi ? 'Enregistrement…' : 'Enregistrer le taux'}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Identité de NTÊMO sur les factures ----------

/** Mentions légales et conditions de paiement imprimées sur chaque facture aux EMF [FAC-05]. */
function CarteIdentite({ peutModifier, signaler }: { peutModifier: boolean; signaler: Signaler }) {
  const [avant, setAvant] = useState<IdentiteSociete | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    lireIdentiteSociete()
      .then(setAvant)
      .catch(() => setAvant(null));
  }, [version]);
  if (avant === undefined) return null;
  return <FormulaireIdentite key={version} avant={avant} peutModifier={peutModifier} signaler={signaler} onEnregistre={() => setVersion((v) => v + 1)} />;
}

function FormulaireIdentite({
  avant,
  peutModifier,
  signaler,
  onEnregistre,
}: {
  avant: IdentiteSociete | null;
  peutModifier: boolean;
  signaler: Signaler;
  onEnregistre: () => void;
}) {
  const [v, setV] = useState<IdentiteSociete>(
    avant ?? { raison_sociale: '', forme_juridique: null, adresse: '', ville: 'Brazzaville', rccm: '', niu: '', telephone: null, email: null, coordonnees_bancaires: null, delai_paiement_jours: 30 },
  );
  const [tentative, setTentative] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const maj = (k: keyof IdentiteSociete) => (x: string) => setV({ ...v, [k]: x });
  const erreurs: Partial<Record<keyof IdentiteSociete, string>> = {};
  if (v.raison_sociale.trim().length < 2) erreurs.raison_sociale = 'Obligatoire.';
  if (v.adresse.trim().length < 3) erreurs.adresse = 'Obligatoire.';
  if (v.ville.trim().length < 2) erreurs.ville = 'Obligatoire.';
  if (v.rccm.trim().length < 3) erreurs.rccm = 'Obligatoire sur une facture.';
  if (v.niu.trim().length < 3) erreurs.niu = 'Obligatoire sur une facture.';
  if (!Number.isInteger(v.delai_paiement_jours) || v.delai_paiement_jours < 0 || v.delai_paiement_jours > 120) erreurs.delai_paiement_jours = 'Entre 0 et 120 jours.';
  const visibles = tentative ? erreurs : {};

  return (
    <div className="carte">
      <h2>Identité de NTÊMO sur les factures</h2>
      <p className="doux">
        Ces mentions sont reprises sur chaque facture émise aux EMF. Une facture déjà émise garde les mentions du jour de son émission.
      </p>
      {!avant && <p className="alerte alerte-avertissement">Non renseignée : les EMF ne peuvent pas encore valider de relevé (aucune facture ne peut être émise).</p>}
      <div className="grille-champs">
        <Champ libelle="Raison sociale" required valeur={v.raison_sociale} onChange={maj('raison_sociale')} erreur={visibles.raison_sociale} disabled={!peutModifier} />
        <Champ libelle="Forme juridique" valeur={v.forme_juridique ?? ''} onChange={maj('forme_juridique')} placeholder="SA, SAS, SARL…" disabled={!peutModifier} />
        <Champ libelle="Adresse" required valeur={v.adresse} onChange={maj('adresse')} erreur={visibles.adresse} disabled={!peutModifier} />
        <Champ libelle="Ville" required valeur={v.ville} onChange={maj('ville')} erreur={visibles.ville} disabled={!peutModifier} />
        <Champ libelle="RCCM" required valeur={v.rccm} onChange={maj('rccm')} erreur={visibles.rccm} disabled={!peutModifier} />
        <Champ libelle="NIU (numéro d’identification unique)" required valeur={v.niu} onChange={maj('niu')} erreur={visibles.niu} disabled={!peutModifier} />
        <Champ libelle="Téléphone" type="tel" valeur={v.telephone ?? ''} onChange={maj('telephone')} disabled={!peutModifier} />
        <Champ libelle="E-mail de facturation" type="email" valeur={v.email ?? ''} onChange={maj('email')} disabled={!peutModifier} />
        <Champ libelle="Coordonnées bancaires (pour le règlement)" valeur={v.coordonnees_bancaires ?? ''} onChange={maj('coordonnees_bancaires')} disabled={!peutModifier} />
        <ChampNombre
          libelle="Délai de paiement"
          valeur={v.delai_paiement_jours}
          onChange={(n) => setV({ ...v, delai_paiement_jours: n })}
          suffixe="jours après émission"
          max={120}
          erreur={visibles.delai_paiement_jours}
          disabled={!peutModifier}
        />
      </div>
      {peutModifier && (
        <div className="actions-formulaire">
          <button
            type="button"
            className="btn btn-primaire"
            disabled={envoi}
            onClick={async () => {
              setTentative(true);
              if (Object.keys(erreurs).length) return;
              setEnvoi(true);
              try {
                const net = (x: string | null) => (x && x.trim() ? x.trim() : null);
                await enregistrerPlateforme(
                  'parametres_plateforme',
                  'societe',
                  {
                    raison_sociale: v.raison_sociale.trim(),
                    forme_juridique: net(v.forme_juridique),
                    adresse: v.adresse.trim(),
                    ville: v.ville.trim(),
                    rccm: v.rccm.trim(),
                    niu: v.niu.trim(),
                    telephone: net(v.telephone),
                    email: net(v.email),
                    coordonnees_bancaires: net(v.coordonnees_bancaires),
                    delai_paiement_jours: v.delai_paiement_jours,
                  },
                  avant,
                );
                signaler('ok', 'Identité de NTÊMO enregistrée.');
                onEnregistre();
              } catch (e) {
                signaler('erreur', messageErreurEcriture(e));
              } finally {
                setEnvoi(false);
              }
            }}
          >
            {envoi ? 'Enregistrement…' : 'Enregistrer l’identité'}
          </button>
        </div>
      )}
    </div>
  );
}
