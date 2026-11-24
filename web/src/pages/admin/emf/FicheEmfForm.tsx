import { useState, type FormEvent } from 'react';
import { Champ } from '../../../components/Champ';
import {
  LIBELLES_STATUT_EMF,
  STATUTS_EMF,
  proposerCode,
  validerFiche,
  type FicheEmf,
  type StatutEmf,
} from '../../../services/emf';

interface Props {
  initiale: FicheEmf;
  mode: 'creation' | 'edition';
  lectureSeule?: boolean;
  onEnregistrer: (fiche: FicheEmf) => Promise<void>;
  onAnnuler?: () => void;
}

export function FicheEmfForm({ initiale, mode, lectureSeule, onEnregistrer, onAnnuler }: Props) {
  const [fiche, setFiche] = useState<FicheEmf>(initiale);
  // En création, le code suit le sigle tant qu'on ne l'a pas modifié à la main.
  const [codeManuel, setCodeManuel] = useState(mode === 'edition');
  const [tentative, setTentative] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const erreurs = validerFiche(fiche);
  const visibles = tentative ? erreurs : {};
  const modifie = JSON.stringify(fiche) !== JSON.stringify(initiale);

  function maj<K extends keyof FicheEmf>(cle: K, valeur: FicheEmf[K]) {
    setFiche((f) => {
      const suivante = { ...f, [cle]: valeur };
      if (cle === 'sigle' && !codeManuel) suivante.code = proposerCode(String(valeur));
      return suivante;
    });
  }

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setTentative(true);
    if (Object.keys(erreurs).length > 0) return;
    setEnvoi(true);
    try {
      await onEnregistrer(fiche);
    } finally {
      setEnvoi(false);
    }
  }

  const desactive = lectureSeule || envoi;

  return (
    <form className="formulaire" onSubmit={soumettre} noValidate>
      <fieldset disabled={desactive}>
        <legend>Identification</legend>
        <div className="grille-champs">
          <Champ libelle="Raison sociale" required valeur={fiche.raison_sociale} onChange={(v) => maj('raison_sociale', v)} erreur={visibles.raison_sociale} />
          <Champ libelle="Sigle" required valeur={fiche.sigle} onChange={(v) => maj('sigle', v)} erreur={visibles.sigle} />
          <Champ
            libelle="Code (identifiant)"
            required
            valeur={fiche.code}
            disabled={mode === 'edition' || desactive}
            onChange={(v) => {
              setCodeManuel(true);
              maj('code', v.toLowerCase());
            }}
            erreur={visibles.code}
            aide={
              mode === 'edition'
                ? 'Le code ne peut plus changer : il est lié aux droits du personnel de l’EMF.'
                : 'Définitif après création. Rattache le personnel EMF à cet établissement.'
            }
          />
          <Champ
            libelle="N° d’agrément COBAC"
            required
            valeur={fiche.numero_agrement_cobac}
            onChange={(v) => maj('numero_agrement_cobac', v)}
            erreur={visibles.numero_agrement_cobac}
          />
        </div>
      </fieldset>

      <fieldset disabled={desactive}>
        <legend>Coordonnées</legend>
        <div className="grille-champs">
          <Champ libelle="Ville" required valeur={fiche.ville} onChange={(v) => maj('ville', v)} erreur={visibles.ville} />
          <Champ libelle="Adresse" valeur={fiche.adresse ?? ''} onChange={(v) => maj('adresse', v)} />
          <Champ libelle="Téléphone" type="tel" valeur={fiche.telephone ?? ''} onChange={(v) => maj('telephone', v)} placeholder="+242 …" />
          <Champ libelle="E-mail" type="email" valeur={fiche.email ?? ''} onChange={(v) => maj('email', v)} erreur={visibles.email} />
        </div>
      </fieldset>

      <fieldset disabled={desactive}>
        <legend>Statut du partenariat</legend>
        <div className="choix-statut" role="radiogroup" aria-label="Statut">
          {STATUTS_EMF.map((s) => (
            <label key={s} className={`option-statut ${fiche.statut === s ? 'choisie' : ''}`}>
              <input type="radio" name="statut" value={s} checked={fiche.statut === s} onChange={() => maj('statut', s as StatutEmf)} />
              {LIBELLES_STATUT_EMF[s]}
            </label>
          ))}
        </div>
      </fieldset>

      {!lectureSeule && (
        <div className="actions-formulaire">
          {onAnnuler && (
            <button type="button" className="btn btn-secondaire" onClick={onAnnuler} disabled={envoi}>
              Annuler
            </button>
          )}
          <button type="submit" className="btn btn-primaire" disabled={envoi || (mode === 'edition' && !modifie)}>
            {envoi ? 'Enregistrement…' : mode === 'creation' ? 'Créer l’EMF' : 'Enregistrer'}
          </button>
        </div>
      )}
    </form>
  );
}
