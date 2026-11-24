import { useState, type FormEvent } from 'react';
import { formaterFcfa } from '../../../lib/format';
import {
  CHAMPS_PLAFONDS,
  DESCRIPTION_NIVEAUX,
  NIVEAUX_KYC,
  avertissementsPlafonds,
  validerPlafonds,
  type ChampPlafond,
  type NiveauKyc,
  type PlafondsKyc,
} from '../../../services/emf';

const LIBELLES: Record<ChampPlafond, { libelle: string; montant: boolean }> = {
  solde_max: { libelle: 'Solde maximum', montant: true },
  depot_max_operation: { libelle: 'Dépôt maximum par opération', montant: true },
  retrait_max_operation: { libelle: 'Retrait maximum par opération', montant: true },
  cumul_max_jour: { libelle: 'Cumul maximum par jour', montant: true },
  cumul_max_mois: { libelle: 'Cumul maximum par mois', montant: true },
  nb_operations_max_jour: { libelle: 'Nombre d’opérations par jour', montant: false },
};

function vide(niveau: NiveauKyc): PlafondsKyc {
  return {
    niveau,
    solde_max: NaN,
    depot_max_operation: NaN,
    retrait_max_operation: NaN,
    cumul_max_jour: NaN,
    cumul_max_mois: NaN,
    nb_operations_max_jour: NaN,
  };
}

interface Props {
  initiaux: Partial<Record<NiveauKyc, PlafondsKyc>>;
  lectureSeule?: boolean;
  onEnregistrer: (plafonds: PlafondsKyc[]) => Promise<void>;
}

export function PlafondsKycForm({ initiaux, lectureSeule, onEnregistrer }: Props) {
  const depart = NIVEAUX_KYC.map((n) => initiaux[n] ?? vide(n));
  const [plafonds, setPlafonds] = useState<PlafondsKyc[]>(depart);
  const [tentative, setTentative] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const erreurs = validerPlafonds(plafonds);
  const avertissements = avertissementsPlafonds(plafonds.filter((p) => CHAMPS_PLAFONDS.every((c) => !Number.isNaN(p[c]))));
  const modifie = JSON.stringify(plafonds) !== JSON.stringify(depart);
  const jamaisDefinis = NIVEAUX_KYC.every((n) => !initiaux[n]);

  function maj(niveau: NiveauKyc, champ: ChampPlafond, texte: string) {
    const v = texte === '' ? NaN : Number(texte);
    setPlafonds((ps) => ps.map((p) => (p.niveau === niveau ? { ...p, [champ]: v } : p)));
  }

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setTentative(true);
    if (Object.keys(erreurs).length > 0) return;
    setEnvoi(true);
    try {
      await onEnregistrer(plafonds);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form className="formulaire" onSubmit={soumettre} noValidate>
      <p className="doux">
        Les plafonds limitent le solde et les opérations d’un client selon son niveau de vérification d’identité
        (KYC-04, RG-03). Ils sont <strong>fixés par l’EMF</strong> : saisissez les montants convenus avec lui, en FCFA.
      </p>
      {jamaisDefinis && (
        <p className="alerte alerte-avertissement">
          Aucun plafond défini : tant qu’ils ne le sont pas, les clients de cet EMF ne pourront faire aucune opération.
        </p>
      )}

      <fieldset disabled={lectureSeule || envoi}>
        <legend className="sr-only">Plafonds par niveau</legend>
        <div className="carte-tableau">
          <table className="tableau tableau-saisie">
            <thead>
              <tr>
                <th scope="col">Plafond</th>
                {NIVEAUX_KYC.map((n) => (
                  <th key={n} scope="col">
                    Niveau {n}
                    <div className="doux normal">{DESCRIPTION_NIVEAUX[n]}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CHAMPS_PLAFONDS.map((c) => (
                <tr key={c}>
                  <th scope="row">{LIBELLES[c].libelle}</th>
                  {plafonds.map((p) => {
                    const cle = `${p.niveau}.${c}`;
                    const erreur = tentative ? erreurs[cle] : undefined;
                    return (
                      <td key={cle}>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={1}
                          aria-label={`${LIBELLES[c].libelle}, niveau ${p.niveau}`}
                          aria-invalid={erreur ? true : undefined}
                          value={Number.isNaN(p[c]) ? '' : p[c]}
                          onChange={(e) => maj(p.niveau, c, e.target.value)}
                        />
                        {erreur ? (
                          <span className="champ-message erreur">{erreur}</span>
                        ) : (
                          LIBELLES[c].montant &&
                          !Number.isNaN(p[c]) && <span className="champ-message">{formaterFcfa(p[c])}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>

      {avertissements.length > 0 && (
        <div className="alerte alerte-avertissement">
          <strong>À vérifier (non bloquant) :</strong>
          <ul>
            {avertissements.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
      {tentative && Object.keys(erreurs).length > 0 && (
        <p className="alerte alerte-erreur" role="alert">
          Complétez toutes les cases avec des nombres entiers positifs.
        </p>
      )}

      {!lectureSeule && (
        <div className="actions-formulaire">
          <button type="button" className="btn btn-secondaire" onClick={() => setPlafonds(depart)} disabled={!modifie || envoi}>
            Annuler les changements
          </button>
          <button type="submit" className="btn btn-primaire" disabled={!modifie || envoi}>
            {envoi ? 'Enregistrement…' : 'Enregistrer les plafonds'}
          </button>
        </div>
      )}
    </form>
  );
}
