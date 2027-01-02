import { useState, type FormEvent } from 'react';
import { Champ, ChampNombre } from '../../../components/Champ';
import { formaterFcfa } from '../../../lib/format';
import { validerParametres, type ParametresEmf } from '../../../services/emf';

interface Props {
  initiaux: ParametresEmf;
  lectureSeule?: boolean;
  onEnregistrer: (p: ParametresEmf) => Promise<void>;
}

export function ParametresEmfForm({ initiaux, lectureSeule, onEnregistrer }: Props) {
  const [p, setP] = useState<ParametresEmf>(initiaux);
  const [envoi, setEnvoi] = useState(false);
  const erreurs = validerParametres(p);
  const modifie = JSON.stringify(p) !== JSON.stringify(initiaux);

  const maj = <K extends keyof ParametresEmf>(cle: K, v: ParametresEmf[K]) => setP((x) => ({ ...x, [cle]: v }));

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    if (Object.keys(erreurs).length > 0) return;
    setEnvoi(true);
    try {
      await onEnregistrer(p);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form className="formulaire" onSubmit={soumettre} noValidate>
      <fieldset disabled={lectureSeule || envoi}>
        <legend>Retraits</legend>
        <div className="grille-champs">
          <ChampNombre
            libelle="Seuil de double validation"
            valeur={p.seuil_retrait_double_validation}
            onChange={(v) => maj('seuil_retrait_double_validation', v)}
            erreur={erreurs.seuil_retrait_double_validation}
            aide={
              Number.isNaN(p.seuil_retrait_double_validation)
                ? 'FCFA'
                : `Au-delà de ${formaterFcfa(p.seuil_retrait_double_validation)}, deux personnes de l’EMF valident le retrait (EMF-11).`
            }
          />
        </div>
      </fieldset>

      <fieldset disabled={lectureSeule || envoi}>
        <legend>Déblocage anticipé d’un coffre (RG-08)</legend>
        <div className="grille-champs">
          <ChampNombre
            libelle="Délai avant mise à disposition"
            valeur={p.delai_retrait_anticipe_jours}
            onChange={(v) => maj('delai_retrait_anticipe_jours', v)}
            erreur={erreurs.delai_retrait_anticipe_jours}
            max={365}
            suffixe="jours"
          />
          <ChampNombre
            libelle="Frais de retrait anticipé"
            valeur={p.frais_retrait_anticipe_pct}
            onChange={(v) => maj('frais_retrait_anticipe_pct', v)}
            erreur={erreurs.frais_retrait_anticipe_pct}
            max={100}
            decimales
            suffixe="% du montant retiré"
          />
        </div>
      </fieldset>

      <fieldset disabled={lectureSeule || envoi}>
        <legend>Rémunération des coffres bloqués (COF-06)</legend>
        <div className="grille-champs">
          <ChampNombre
            libelle="Taux annuel"
            valeur={p.taux_remuneration_coffre_bloque}
            onChange={(v) => maj('taux_remuneration_coffre_bloque', v)}
            erreur={erreurs.taux_remuneration_coffre_bloque}
            max={20}
            decimales
            suffixe="% par an"
            aide="0 : pas de rémunération. Le taux est figé à la création de chaque coffre bloqué ; un changement ne vaut que pour les nouveaux coffres. Intérêts calculés chaque jour, versés dans le coffre au début de chaque mois et à la date de déblocage."
          />
        </div>
      </fieldset>

      <fieldset disabled={lectureSeule || envoi}>
        <legend>Clôture de journée (RG-04)</legend>
        <div className="grille-champs">
          <Champ
            libelle="Heure de clôture et de rapprochement"
            type="time"
            valeur={p.heure_cloture_journee}
            onChange={(v) => maj('heure_cloture_journee', v)}
            erreur={erreurs.heure_cloture_journee}
            aide="Heure de Brazzaville. La clôture est bloquée tant qu’un écart n’est pas justifié."
          />
        </div>
      </fieldset>

      {!lectureSeule && (
        <div className="actions-formulaire">
          <button type="button" className="btn btn-secondaire" onClick={() => setP(initiaux)} disabled={!modifie || envoi}>
            Annuler les changements
          </button>
          <button type="submit" className="btn btn-primaire" disabled={!modifie || envoi || Object.keys(erreurs).length > 0}>
            {envoi ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      )}
    </form>
  );
}
