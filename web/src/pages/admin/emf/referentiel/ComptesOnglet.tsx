import { useState } from 'react';
import { Champ, ChampCase, ChampNombre, ChampSelect } from '../../../../components/Champ';
import { formaterFcfa } from '../../../../lib/format';
import {
  LIBELLES_OPERATEUR,
  LIBELLES_STATUT_MARCHAND,
  OPERATEURS_MM,
  STATUTS_COMPTE_MARCHAND,
  sansId,
  validerCompteBancaire,
  validerCompteMarchand,
  type CompteBancaire,
  type CompteMarchand,
  type OperateurMm,
} from '../../../../services/referentielEmf';
import { CarteEdition, PastilleActif, texteOuNull, useSousCollection, type PropsOnglet } from './commun';
import { Chargement } from '../../../../components/EtatVide';
import { BoutonIcone } from '../../../../components/BoutonIcone';

const CLASSES_STATUT = { EN_ATTENTE_CONTRAT: 'pastille-info', ACTIF: 'pastille-ok', SUSPENDU: 'pastille-avert' } as const;

export function ComptesOnglet({ code, peutModifier, onMessage, nomEmf }: PropsOnglet & { nomEmf: string }) {
  const marchands = useSousCollection(code, 'comptes_marchands', onMessage);
  const bancaires = useSousCollection(code, 'comptes_bancaires', onMessage);
  const [editionMarchand, setEditionMarchand] = useState<{ operateur: OperateurMm; avant: CompteMarchand | null } | null>(null);
  const [editionBanque, setEditionBanque] = useState<{ id: string | null; avant: CompteBancaire | null } | null>(null);

  if (!marchands.elements || !bancaires.elements) return <Chargement />;
  const parOperateur = Object.fromEntries(marchands.elements.map((m) => [m.id, m])) as Partial<Record<OperateurMm, CompteMarchand>>;

  return (
    <div className="pile">
      <div className="alerte alerte-info">
        Ces comptes sont <strong>ouverts au nom de l’EMF</strong>, qui signe les contrats avec MTN et Airtel. NTÊMO ne
        dispose d’aucun droit de virement dessus (SFD-04). Les clés d’accès aux API ne sont <strong>jamais</strong>{' '}
        saisies ici : seule la référence du secret dans le coffre-fort est enregistrée (SFD-03).
      </div>

      <h3>Comptes marchands mobile money</h3>
      <div className="grille-cartes">
        {OPERATEURS_MM.map((op) => {
          const c = parOperateur[op];
          return (
            <div key={op} className="carte-compte">
              <div className="entete-section">
                <strong>{LIBELLES_OPERATEUR[op]}</strong>
                {c ? (
                  <span className={`pastille ${CLASSES_STATUT[c.statut]}`}>{LIBELLES_STATUT_MARCHAND[c.statut]}</span>
                ) : (
                  <span className="pastille pastille-off">Non configuré</span>
                )}
              </div>
              {c ? (
                <dl className="details">
                  <dt>N° marchand</dt>
                  <dd>{c.numero_marchand}</dd>
                  <dt>Titulaire</dt>
                  <dd>{c.nom_titulaire}</dd>
                  <dt title="En dessous : alerte de réapprovisionnement">Seuil bas</dt>
                  <dd>{formaterFcfa(c.seuil_liquidite_bas)}</dd>
                  <dt title="Au-dessus : remontée vers la banque">Seuil haut</dt>
                  <dd>{formaterFcfa(c.seuil_liquidite_haut)}</dd>
                  <dt>Secret</dt>
                  <dd>{c.ref_secret_coffre ? <code>{c.ref_secret_coffre}</code> : <span className="doux">non renseigné</span>}</dd>
                </dl>
              ) : (
                <p className="doux">Aucun compte marchand enregistré pour cet opérateur.</p>
              )}
              {peutModifier && !editionMarchand && (
                <button type="button" className="btn btn-secondaire" onClick={() => setEditionMarchand({ operateur: op, avant: c ?? null })}>
                  {c ? 'Modifier' : 'Configurer'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {editionMarchand && (
        <CompteMarchandForm
          initial={
            editionMarchand.avant ?? {
              operateur: editionMarchand.operateur,
              numero_marchand: '',
              nom_titulaire: nomEmf,
              ref_secret_coffre: null,
              seuil_liquidite_bas: NaN,
              seuil_liquidite_haut: NaN,
              statut: 'EN_ATTENTE_CONTRAT',
            }
          }
          onAnnuler={() => setEditionMarchand(null)}
          onEnregistrer={(c) =>
            marchands.enregistrer(
              c.operateur,
              c,
              editionMarchand.avant,
              `Compte marchand ${LIBELLES_OPERATEUR[c.operateur]} enregistré.`,
            )
          }
        />
      )}

      <div className="entete-section">
        <h3>Comptes bancaires de l’EMF</h3>
        {peutModifier && !editionBanque && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEditionBanque({ id: null, avant: null })}>
            + Ajouter un compte
          </button>
        )}
      </div>
      <p className="doux">Ils conservent l’essentiel des fonds ; les comptes marchands y remontent leur excédent chaque jour.</p>

      {editionBanque && (
        <CompteBancaireForm
          initial={editionBanque.avant ?? { banque: '', intitule: nomEmf, numero_compte: '', actif: true }}
          onAnnuler={() => setEditionBanque(null)}
          onEnregistrer={(c) => bancaires.enregistrer(editionBanque.id, c, editionBanque.avant, 'Compte bancaire enregistré.')}
        />
      )}

      <div className="carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Banque</th>
              <th>Intitulé</th>
              <th>N° de compte</th>
              <th>Statut</th>
              {peutModifier && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {bancaires.elements.map((c) => (
              <tr key={c.id} className={c.actif ? '' : 'ligne-inactive'}>
                <td>{c.banque}</td>
                <td>{c.intitule}</td>
                <td>
                  <code>{c.numero_compte}</code>
                </td>
                <td>
                  <PastilleActif actif={c.actif} />
                </td>
                {peutModifier && (
                  <td className="actions-ligne">
                    <BoutonIcone icone="edit" libelle="Modifier" onClick={() => setEditionBanque({ id: c.id, avant: sansId(c) })} />
                  </td>
                )}
              </tr>
            ))}
            {bancaires.elements.length === 0 && (
              <tr>
                <td colSpan={5} className="vide">Aucun compte bancaire.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CompteMarchandForm({
  initial,
  onAnnuler,
  onEnregistrer,
}: {
  initial: CompteMarchand;
  onAnnuler: () => void;
  onEnregistrer: (c: CompteMarchand) => Promise<boolean>;
}) {
  const [c, setC] = useState(initial);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof CompteMarchand>(k: K, v: CompteMarchand[K]) => setC((x) => ({ ...x, [k]: v }));
  const propre: CompteMarchand = {
    ...c,
    numero_marchand: c.numero_marchand.trim(),
    nom_titulaire: c.nom_titulaire.trim(),
    ref_secret_coffre: texteOuNull(c.ref_secret_coffre),
  };
  const erreurs = tentative ? validerCompteMarchand(propre) : {};

  return (
    <CarteEdition
      titre={`Compte marchand ${LIBELLES_OPERATEUR[c.operateur]}`}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(validerCompteMarchand(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="N° marchand" required valeur={c.numero_marchand} onChange={(v) => maj('numero_marchand', v)} erreur={erreurs.numero_marchand} />
        <Champ
          libelle="Titulaire du compte"
          required
          valeur={c.nom_titulaire}
          onChange={(v) => maj('nom_titulaire', v)}
          erreur={erreurs.nom_titulaire}
          aide="Toujours l’EMF, jamais NTÊMO."
        />
        <ChampNombre
          libelle="Seuil bas"
          valeur={c.seuil_liquidite_bas}
          onChange={(v) => maj('seuil_liquidite_bas', v)}
          erreur={erreurs.seuil_liquidite_bas}
          aide="FCFA. En dessous : alerte de réapprovisionnement."
        />
        <ChampNombre
          libelle="Seuil haut"
          valeur={c.seuil_liquidite_haut}
          onChange={(v) => maj('seuil_liquidite_haut', v)}
          erreur={erreurs.seuil_liquidite_haut}
          aide="FCFA. Au-dessus : remontée vers la banque chaque matin."
        />
        <Champ
          libelle="Référence du secret"
          valeur={c.ref_secret_coffre ?? ''}
          onChange={(v) => maj('ref_secret_coffre', v)}
          erreur={erreurs.ref_secret_coffre}
          placeholder="ex. projects/ntemo/secrets/emf-x-mtn"
          aide="Le NOM du secret dans le coffre-fort, jamais la clé elle-même."
          autoComplete="off"
        />
        <ChampSelect libelle="Statut" valeur={c.statut} options={STATUTS_COMPTE_MARCHAND} libelles={LIBELLES_STATUT_MARCHAND} onChange={(v) => maj('statut', v)} />
      </div>
    </CarteEdition>
  );
}

function CompteBancaireForm({
  initial,
  onAnnuler,
  onEnregistrer,
}: {
  initial: CompteBancaire;
  onAnnuler: () => void;
  onEnregistrer: (c: CompteBancaire) => Promise<boolean>;
}) {
  const [c, setC] = useState(initial);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof CompteBancaire>(k: K, v: CompteBancaire[K]) => setC((x) => ({ ...x, [k]: v }));
  const propre: CompteBancaire = { ...c, banque: c.banque.trim(), intitule: c.intitule.trim(), numero_compte: c.numero_compte.trim() };
  const erreurs = tentative ? validerCompteBancaire(propre) : {};

  return (
    <CarteEdition
      titre="Compte bancaire"
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(validerCompteBancaire(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Banque" required valeur={c.banque} onChange={(v) => maj('banque', v)} erreur={erreurs.banque} />
        <Champ libelle="Intitulé du compte" required valeur={c.intitule} onChange={(v) => maj('intitule', v)} erreur={erreurs.intitule} />
        <Champ libelle="N° de compte / RIB" required valeur={c.numero_compte} onChange={(v) => maj('numero_compte', v)} erreur={erreurs.numero_compte} />
        <ChampCase libelle="Compte actif" coche={c.actif} onChange={(v) => maj('actif', v)} />
      </div>
    </CarteEdition>
  );
}
