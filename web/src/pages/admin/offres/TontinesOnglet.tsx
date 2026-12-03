import { useEffect, useState } from 'react';
import { ChampNombre } from '../../../components/Champ';
import { formaterFcfa } from '../../../lib/format';
import { messageErreurEcriture } from '../../../services/emf';
import { enregistrerPlateforme, lireReglesTontine } from '../../../services/plateforme';
import { erreursReglesTontine, penaliteRetard, REGLES_TONTINE_PAR_DEFAUT, type ReglesTontine } from '../../../services/reglesTontine';
import type { Signaler } from '../plateforme/usePlateforme';
import { Chargement } from '../../../components/EtatVide';

const COTISATION_EXEMPLE = 10_000;

/** Règles proposées à la création d'une tontine [TON-07]. */
export function OngletTontines({ peutModifier, signaler }: { peutModifier: boolean; signaler: Signaler }) {
  const [avant, setAvant] = useState<ReglesTontine | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  // Une lecture échouée ne doit pas passer pour « jamais enregistré » : on n'affiche pas le formulaire.
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    lireReglesTontine()
      .then(setAvant)
      .catch((e) => {
        console.error(e);
        setErreur(true);
      });
  }, [version]);
  if (erreur) {
    return (
      <p className="alerte alerte-erreur" role="alert">
        Impossible de charger les règles de tontine.
      </p>
    );
  }
  if (avant === undefined) return <Chargement />;
  return <Formulaire key={JSON.stringify(avant)} avant={avant} peutModifier={peutModifier} signaler={signaler} onEnregistre={() => setVersion((v) => v + 1)} />;
}

function Formulaire({
  avant,
  peutModifier,
  signaler,
  onEnregistre,
}: {
  avant: ReglesTontine | null;
  peutModifier: boolean;
  signaler: Signaler;
  onEnregistre: () => void;
}) {
  const [r, setR] = useState<ReglesTontine>(avant ?? REGLES_TONTINE_PAR_DEFAUT);
  const [envoi, setEnvoi] = useState(false);
  const maj = (k: keyof ReglesTontine) => (n: number) => setR({ ...r, [k]: n });
  const erreurs = erreursReglesTontine(r);
  const valide = Object.keys(erreurs).length === 0;
  const inchange = !!avant && (Object.keys(REGLES_TONTINE_PAR_DEFAUT) as (keyof ReglesTontine)[]).every((k) => avant[k] === r[k]);

  const enregistrer = async () => {
    setEnvoi(true);
    try {
      await enregistrerPlateforme('parametres_plateforme', 'tontine', r, avant);
      signaler('ok', 'Règles de tontine enregistrées.');
      onEnregistre();
    } catch (e) {
      signaler('erreur', messageErreurEcriture(e));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="pile">
      <p className="doux">
        Règles à proposer au créateur d’une nouvelle tontine dans l’application mobile (TON-07). Les tontines déjà créées gardent les règles acceptées
        par leurs membres.
      </p>
      {!avant && (
        <p className="alerte alerte-avertissement">Règles non encore enregistrées : les valeurs ci-dessous sont provisoires, à valider avec l’EMF.</p>
      )}
      <div className="grille-champs">
        <ChampNombre
          libelle="Pénalité de retard"
          valeur={r.penalite_retard_pct}
          onChange={maj('penalite_retard_pct')}
          suffixe="% de la cotisation, par retard"
          decimales
          max={20}
          erreur={erreurs.penalite_retard_pct}
          disabled={!peutModifier}
        />
        <ChampNombre
          libelle="Délai de grâce"
          valeur={r.delai_grace_jours}
          onChange={maj('delai_grace_jours')}
          suffixe="jours après l’échéance"
          max={6}
          erreur={erreurs.delai_grace_jours}
          disabled={!peutModifier}
        />
        <ChampNombre
          libelle="Retards avant exclusion"
          valeur={r.nb_retards_avant_exclusion}
          onChange={maj('nb_retards_avant_exclusion')}
          suffixe="retards : l’exclusion peut alors être proposée"
          max={12}
          erreur={erreurs.nb_retards_avant_exclusion}
          disabled={!peutModifier}
        />
      </div>
      {valide && (
        <p className="resultat-simulation" role="status">
          Exemple : pour une cotisation de {formaterFcfa(COTISATION_EXEMPLE)}, chaque retard coûte{' '}
          <strong>{formaterFcfa(penaliteRetard(r, COTISATION_EXEMPLE))}</strong> une fois le délai de {r.delai_grace_jours} jour(s) dépassé.
        </p>
      )}
      {peutModifier && (
        <div className="actions-formulaire">
          <button type="button" className="btn btn-primaire" disabled={!valide || envoi || inchange} onClick={() => void enregistrer()}>
            {envoi ? 'Enregistrement…' : 'Enregistrer les règles'}
          </button>
        </div>
      )}
    </div>
  );
}
