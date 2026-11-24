import { useState } from 'react';
import { Champ, ChampCase } from '../../../../components/Champ';
import { sansId, validerAgence, type Agence } from '../../../../services/referentielEmf';
import { CarteEdition, PastilleActif, texteOuNull, useSousCollection, type PropsOnglet } from './commun';

const NOUVELLE: Agence = { nom: '', ville: 'Brazzaville', adresse: null, telephone: null, actif: true };

export function AgencesOnglet({ code, peutModifier, onMessage }: PropsOnglet) {
  const { elements, enregistrer } = useSousCollection(code, 'agences', onMessage);
  const [edition, setEdition] = useState<{ id: string | null; avant: Agence | null } | null>(null);

  if (!elements) return <p className="doux">Chargement…</p>;
  const agences = [...elements].sort((a, b) => Number(b.actif) - Number(a.actif) || a.ville.localeCompare(b.ville, 'fr') || a.nom.localeCompare(b.nom, 'fr'));

  return (
    <div className="pile">
      <p className="doux">
        Les agences servent au rattachement des agents collecteurs (lot 2) et au retrait de l’épargne en agence si la
        plateforme s’arrête (garantie de continuité, § 7.5).
      </p>
      <div className="entete-section">
        <h3>Agences</h3>
        {peutModifier && !edition && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEdition({ id: null, avant: null })}>
            + Ajouter une agence
          </button>
        )}
      </div>

      {edition && (
        <AgenceForm
          initiale={edition.avant ?? NOUVELLE}
          titre={edition.id ? 'Modifier l’agence' : 'Nouvelle agence'}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(a) => enregistrer(edition.id, a, edition.avant, edition.id ? 'Agence modifiée.' : 'Agence ajoutée.')}
        />
      )}

      <div className="carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Agence</th>
              <th>Ville</th>
              <th>Adresse</th>
              <th>Téléphone</th>
              <th>Statut</th>
              {peutModifier && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {agences.map((a) => (
              <tr key={a.id} className={a.actif ? '' : 'ligne-inactive'}>
                <td>
                  <strong>{a.nom}</strong>
                </td>
                <td>{a.ville}</td>
                <td>{a.adresse ?? '—'}</td>
                <td className="nowrap">{a.telephone ?? '—'}</td>
                <td>
                  <PastilleActif actif={a.actif} />
                </td>
                {peutModifier && (
                  <td className="actions-ligne">
                    <button type="button" className="btn-lien" onClick={() => setEdition({ id: a.id, avant: sansId(a) })}>
                      Modifier
                    </button>
                    <button
                      type="button"
                      className="btn-lien"
                      onClick={() => enregistrer(a.id, { ...sansId(a), actif: !a.actif }, sansId(a), a.actif ? 'Agence fermée.' : 'Agence rouverte.')}
                    >
                      {a.actif ? 'Fermer' : 'Rouvrir'}
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {agences.length === 0 && (
              <tr>
                <td colSpan={6} className="vide">Aucune agence.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AgenceForm({
  initiale,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: Agence;
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (a: Agence) => Promise<boolean>;
}) {
  const [a, setA] = useState(initiale);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof Agence>(k: K, v: Agence[K]) => setA((x) => ({ ...x, [k]: v }));
  const propre: Agence = { ...a, nom: a.nom.trim(), ville: a.ville.trim(), adresse: texteOuNull(a.adresse), telephone: texteOuNull(a.telephone) };
  const erreurs = tentative ? validerAgence(propre) : {};

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(validerAgence(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Nom de l’agence" required valeur={a.nom} onChange={(v) => maj('nom', v)} erreur={erreurs.nom} />
        <Champ libelle="Ville" required valeur={a.ville} onChange={(v) => maj('ville', v)} erreur={erreurs.ville} />
        <Champ libelle="Adresse" valeur={a.adresse ?? ''} onChange={(v) => maj('adresse', v)} />
        <Champ libelle="Téléphone" type="tel" valeur={a.telephone ?? ''} onChange={(v) => maj('telephone', v)} placeholder="+242 …" />
        <ChampCase libelle="Agence ouverte" coche={a.actif} onChange={(v) => maj('actif', v)} />
      </div>
    </CarteEdition>
  );
}
