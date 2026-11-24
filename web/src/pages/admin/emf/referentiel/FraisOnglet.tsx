import { useMemo, useState } from 'react';
import { ChampCase, ChampNombre, ChampSelect } from '../../../../components/Champ';
import { formaterFcfa } from '../../../../lib/format';
import {
  LIBELLES_PAYEUR,
  LIBELLES_TYPE_OPERATION,
  OPERATEURS_FRAIS,
  PAYEURS,
  TYPES_OPERATION_FRAIS,
  calculerFrais,
  controlerGrille,
  type LigneFrais,
  type TypeOperationFrais,
} from '../../../../services/frais';
import { sansId, validerLigneFrais, type AvecId } from '../../../../services/referentielEmf';
import { CarteEdition, PastilleActif, ouNull, ouVide, useSousCollection, type PropsOnglet } from './commun';

const LIBELLES_OPERATEUR_FRAIS = { MTN: 'MTN MoMo', AIRTEL: 'Airtel Money', TOUS: 'Tous les opérateurs' } as const;
/** « payés par … » : on ne met pas NTÊMO en minuscules. */
const PAYE_PAR = { CLIENT: 'le client', NTEMO: 'NTÊMO', EMF: 'l’EMF' } as const;
const LIBELLES_MODE = { FIXE: 'Montant fixe', POURCENTAGE: 'Pourcentage du montant' } as const;

const NOUVELLE: LigneFrais = {
  type_operation: 'RETRAIT_MM',
  operateur: 'TOUS',
  mode: 'FIXE',
  valeur: NaN,
  minimum: null,
  maximum: null,
  tranche_min: 1,
  tranche_max: null,
  payeur: 'CLIENT',
  actif: true,
};

function decrireFrais(l: LigneFrais): string {
  if (l.mode === 'FIXE') return formaterFcfa(l.valeur);
  const bornes = [l.minimum !== null && `min. ${formaterFcfa(l.minimum)}`, l.maximum !== null && `max. ${formaterFcfa(l.maximum)}`]
    .filter(Boolean)
    .join(', ');
  return `${l.valeur.toLocaleString('fr-FR')} %${bornes ? ` (${bornes})` : ''}`;
}

function decrireTranche(l: LigneFrais): string {
  return l.tranche_max === null
    ? `à partir de ${formaterFcfa(l.tranche_min)}`
    : `de ${formaterFcfa(l.tranche_min)} à ${formaterFcfa(l.tranche_max)}`;
}

export function FraisOnglet({ code, peutModifier, onMessage }: PropsOnglet) {
  const { elements, enregistrer } = useSousCollection(code, 'grilles_frais', onMessage);
  const [edition, setEdition] = useState<{ id: string | null; avant: LigneFrais | null } | null>(null);

  const lignes = useMemo(
    () =>
      [...(elements ?? [])].sort(
        (a, b) =>
          TYPES_OPERATION_FRAIS.indexOf(a.type_operation) - TYPES_OPERATION_FRAIS.indexOf(b.type_operation) ||
          a.operateur.localeCompare(b.operateur) ||
          a.tranche_min - b.tranche_min,
      ),
    [elements],
  );
  const problemes = useMemo(() => controlerGrille(lignes), [lignes]);

  if (!elements) return <p className="doux">Chargement…</p>;

  return (
    <div className="pile">
      <p className="doux">
        Les frais sont affichés au client avant chaque opération (CPT-04). Chaque ligne couvre une <strong>tranche de
        montant</strong> ; une ligne propre à un opérateur l’emporte sur une ligne « Tous les opérateurs ».
        Le <strong>payeur</strong> tranche la question de la présentation : qui supporte les frais de l’opérateur.
      </p>

      {problemes.length > 0 && (
        <div className="alerte alerte-avertissement">
          <strong>À corriger avant la mise en service :</strong>
          <ul>
            {problemes.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <Simulateur lignes={lignes} />

      <div className="entete-section">
        <h3>Grille de frais</h3>
        {peutModifier && !edition && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEdition({ id: null, avant: null })}>
            + Ajouter une ligne
          </button>
        )}
      </div>

      {edition && (
        <LigneFraisForm
          initiale={edition.avant ?? NOUVELLE}
          titre={edition.id ? 'Modifier la ligne de frais' : 'Nouvelle ligne de frais'}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(l) => enregistrer(edition.id, l, edition.avant, edition.id ? 'Ligne de frais modifiée.' : 'Ligne de frais ajoutée.')}
        />
      )}

      <div className="carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Opération</th>
              <th>Opérateur</th>
              <th>Tranche</th>
              <th>Frais</th>
              <th>Payé par</th>
              <th>Statut</th>
              {peutModifier && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l: AvecId<LigneFrais>) => (
              <tr key={l.id} className={l.actif ? '' : 'ligne-inactive'}>
                <td>{LIBELLES_TYPE_OPERATION[l.type_operation]}</td>
                <td>{LIBELLES_OPERATEUR_FRAIS[l.operateur]}</td>
                <td>{decrireTranche(l)}</td>
                <td className="nowrap">{decrireFrais(l)}</td>
                <td>{LIBELLES_PAYEUR[l.payeur]}</td>
                <td>
                  <PastilleActif actif={l.actif} />
                </td>
                {peutModifier && (
                  <td className="actions-ligne">
                    <button type="button" className="btn-lien" onClick={() => setEdition({ id: l.id, avant: sansId(l) })}>
                      Modifier
                    </button>
                    <button
                      type="button"
                      className="btn-lien"
                      onClick={() =>
                        enregistrer(l.id, { ...sansId(l), actif: !l.actif }, sansId(l), l.actif ? 'Ligne désactivée.' : 'Ligne réactivée.')
                      }
                    >
                      {l.actif ? 'Désactiver' : 'Réactiver'}
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {lignes.length === 0 && (
              <tr>
                <td colSpan={7} className="vide">Aucune ligne de frais.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LigneFraisForm({
  initiale,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: LigneFrais;
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (l: LigneFrais) => Promise<boolean>;
}) {
  // Les champs facultatifs vides sont représentés par NaN pendant la saisie.
  const [l, setL] = useState({
    ...initiale,
    minimum: ouVide(initiale.minimum),
    maximum: ouVide(initiale.maximum),
    tranche_max: ouVide(initiale.tranche_max),
  });
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof typeof l>(k: K, v: (typeof l)[K]) => setL((x) => ({ ...x, [k]: v }));

  const ligne: LigneFrais = { ...l, minimum: ouNull(l.minimum), maximum: ouNull(l.maximum), tranche_max: ouNull(l.tranche_max) };
  const erreurs = tentative ? validerLigneFrais(ligne) : {};

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(validerLigneFrais(ligne)).length > 0) return false;
        return onEnregistrer(ligne);
      }}
    >
      <div className="grille-champs">
        <ChampSelect
          libelle="Opération"
          valeur={l.type_operation}
          options={TYPES_OPERATION_FRAIS}
          libelles={LIBELLES_TYPE_OPERATION}
          onChange={(v) => maj('type_operation', v)}
        />
        <ChampSelect libelle="Opérateur" valeur={l.operateur} options={OPERATEURS_FRAIS} libelles={LIBELLES_OPERATEUR_FRAIS} onChange={(v) => maj('operateur', v)} />
        <ChampNombre libelle="Tranche : à partir de" valeur={l.tranche_min} onChange={(v) => maj('tranche_min', v)} erreur={erreurs.tranche_min} suffixe="FCFA (inclus)" />
        <ChampNombre
          libelle="Tranche : jusqu’à"
          valeur={l.tranche_max}
          onChange={(v) => maj('tranche_max', v)}
          erreur={erreurs.tranche_max}
          aide="FCFA (inclus). Laisser vide = sans limite."
        />
        <ChampSelect libelle="Mode de calcul" valeur={l.mode} options={['FIXE', 'POURCENTAGE'] as const} libelles={LIBELLES_MODE} onChange={(v) => maj('mode', v)} />
        <ChampNombre
          libelle={l.mode === 'FIXE' ? 'Frais' : 'Taux'}
          valeur={l.valeur}
          onChange={(v) => maj('valeur', v)}
          erreur={erreurs.valeur}
          decimales={l.mode === 'POURCENTAGE'}
          suffixe={l.mode === 'FIXE' ? 'FCFA' : '% du montant'}
        />
        <ChampNombre libelle="Frais minimum" valeur={l.minimum} onChange={(v) => maj('minimum', v)} erreur={erreurs.minimum} aide="FCFA, facultatif" />
        <ChampNombre libelle="Frais maximum" valeur={l.maximum} onChange={(v) => maj('maximum', v)} erreur={erreurs.maximum} aide="FCFA, facultatif" />
        <ChampSelect libelle="Payé par" valeur={l.payeur} options={PAYEURS} libelles={LIBELLES_PAYEUR} onChange={(v) => maj('payeur', v)} />
        <ChampCase libelle="Ligne active" coche={l.actif} onChange={(v) => maj('actif', v)} />
      </div>
    </CarteEdition>
  );
}

function Simulateur({ lignes }: { lignes: LigneFrais[] }) {
  const [type, setType] = useState<TypeOperationFrais>('RETRAIT_MM');
  const [operateur, setOperateur] = useState<'MTN' | 'AIRTEL'>('MTN');
  const [montant, setMontant] = useState(25_000);
  const resultat = calculerFrais(lignes, type, operateur, montant);

  return (
    <div className="carte-simulateur">
      <h3>Simulateur</h3>
      <div className="grille-champs">
        <ChampSelect libelle="Opération" valeur={type} options={TYPES_OPERATION_FRAIS} libelles={LIBELLES_TYPE_OPERATION} onChange={setType} />
        <ChampSelect libelle="Opérateur" valeur={operateur} options={['MTN', 'AIRTEL'] as const} libelles={{ MTN: 'MTN MoMo', AIRTEL: 'Airtel Money' }} onChange={setOperateur} />
        <ChampNombre libelle="Montant de l’opération" valeur={montant} onChange={setMontant} suffixe="FCFA" />
      </div>
      <p className="resultat-simulation" role="status">
        {!Number.isInteger(montant) || montant <= 0
          ? 'Saisissez un montant.'
          : resultat
            ? (
                <>
                  Frais : <strong>{formaterFcfa(resultat.frais)}</strong>, payés par <strong>{PAYE_PAR[resultat.payeur]}</strong>
                </>
              )
            : 'Aucune ligne ne couvre ce montant : l’opération serait refusée.'}
      </p>
    </div>
  );
}
