import { useState } from 'react';
import { Champ, ChampNombre, ChampSelect } from '../../../../components/Champ';
import { formaterFcfa } from '../../../../lib/format';
import {
  LIBELLES_MODE_LICENCE,
  LIBELLES_STATUT_CONVENTION,
  MODES_LICENCE,
  STATUTS_CONVENTION,
  aujourdhui,
  conventionEnVigueur,
  sansId,
  validerConvention,
  type Convention,
} from '../../../../services/referentielEmf';
import { CarteEdition, texteOuNull, useSousCollection, type PropsOnglet } from './commun';
import { Chargement } from '../../../../components/EtatVide';
import { BoutonIcone } from '../../../../components/BoutonIcone';

const CLASSES_STATUT = { BROUILLON: 'pastille-info', SIGNEE: 'pastille-ok', RESILIEE: 'pastille-off' } as const;

const dateFr = (d: string) => d.split('-').reverse().join('/');
const periode = (c: Convention) => (c.date_fin ? `du ${dateFr(c.date_debut)} au ${dateFr(c.date_fin)}` : `depuis le ${dateFr(c.date_debut)}`);

function licence(c: Convention): string {
  switch (c.licence_mode) {
    case 'AUCUNE':
      return 'Aucune';
    case 'FORFAIT':
      return `${formaterFcfa(c.licence_forfait_mensuel)} / mois`;
    case 'VOLUME':
      return `${formaterFcfa(c.licence_prix_par_client)} / client actif`;
    case 'MIXTE':
      return `${formaterFcfa(c.licence_forfait_mensuel)} / mois + ${formaterFcfa(c.licence_prix_par_client)} / client`;
  }
}

export function ConventionOnglet({ code, peutModifier, onMessage }: PropsOnglet) {
  const { elements, enregistrer } = useSousCollection(code, 'conventions', onMessage);
  const [edition, setEdition] = useState<{ id: string | null; avant: Convention | null } | null>(null);

  if (!elements) return <Chargement />;
  const conventions = [...elements].sort((a, b) => b.date_debut.localeCompare(a.date_debut));
  const { active, conflit } = conventionEnVigueur(conventions);

  return (
    <div className="pile">
      <p className="doux">
        La convention fixe les rôles, la sous-traitance et surtout le <strong>partage des commissions</strong> prélevées sur
        les tontines et collectes (FAC-04), ainsi que la licence facturée à l’EMF (FAC-05).
      </p>

      {conflit && (
        <p className="alerte alerte-erreur" role="alert">
          Plusieurs conventions signées sont en vigueur aujourd’hui. Résiliez ou bornez les anciennes : le partage des
          commissions doit être sans ambiguïté.
        </p>
      )}
      {active ? (
        <div className="carte-resume">
          <span className="doux">Convention en vigueur</span>
          <span>
            <strong>{active.reference}</strong> · {periode(active)}
          </span>
          <div className="partage">
            <div style={{ flexBasis: `${active.part_ntemo_commission_pct}%` }} className="part-ntemo">
              NTÊMO {active.part_ntemo_commission_pct.toLocaleString('fr-FR')} %
            </div>
            <div style={{ flexBasis: `${100 - active.part_ntemo_commission_pct}%` }} className="part-emf">
              EMF {(100 - active.part_ntemo_commission_pct).toLocaleString('fr-FR')} %
            </div>
          </div>
          <span className="doux">Licence : {licence(active)}</span>
        </div>
      ) : (
        <p className="alerte alerte-avertissement">
          Aucune convention signée en vigueur : les commissions ne pourront pas être réparties ni facturées.
        </p>
      )}

      <div className="entete-section">
        <h3>Historique des conventions</h3>
        {peutModifier && !edition && (
          <button type="button" className="btn btn-secondaire" onClick={() => setEdition({ id: null, avant: null })}>
            + Nouvelle convention
          </button>
        )}
      </div>

      {edition && (
        <ConventionForm
          initiale={
            edition.avant ?? {
              reference: '',
              date_debut: aujourdhui(),
              date_fin: null,
              part_ntemo_commission_pct: NaN,
              licence_mode: 'AUCUNE',
              licence_forfait_mensuel: 0,
              licence_prix_par_client: 0,
              statut: 'BROUILLON',
              document_reference: null,
              notes: null,
            }
          }
          titre={edition.id ? 'Modifier la convention' : 'Nouvelle convention'}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(c) => enregistrer(edition.id, c, edition.avant, edition.id ? 'Convention modifiée.' : 'Convention ajoutée.')}
        />
      )}

      <div className="carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Référence</th>
              <th>Période</th>
              <th>Commissions NTÊMO / EMF</th>
              <th>Licence</th>
              <th>Statut</th>
              {peutModifier && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {conventions.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{c.reference}</strong>
                  {c.document_reference && <div className="doux">{c.document_reference}</div>}
                </td>
                <td>{periode(c)}</td>
                <td className="nowrap">
                  {c.part_ntemo_commission_pct.toLocaleString('fr-FR')} % / {(100 - c.part_ntemo_commission_pct).toLocaleString('fr-FR')} %
                </td>
                <td>{licence(c)}</td>
                <td>
                  <span className={`pastille ${CLASSES_STATUT[c.statut]}`}>{LIBELLES_STATUT_CONVENTION[c.statut]}</span>
                </td>
                {peutModifier && (
                  <td className="actions-ligne">
                    <BoutonIcone icone="edit" libelle="Modifier" onClick={() => setEdition({ id: c.id, avant: sansId(c) })} />
                  </td>
                )}
              </tr>
            ))}
            {conventions.length === 0 && (
              <tr>
                <td colSpan={6} className="vide">Aucune convention.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ConventionForm({
  initiale,
  titre,
  onAnnuler,
  onEnregistrer,
}: {
  initiale: Convention;
  titre: string;
  onAnnuler: () => void;
  onEnregistrer: (c: Convention) => Promise<boolean>;
}) {
  const [c, setC] = useState(initiale);
  const [tentative, setTentative] = useState(false);
  const maj = <K extends keyof Convention>(k: K, v: Convention[K]) => setC((x) => ({ ...x, [k]: v }));
  const avecForfait = c.licence_mode === 'FORFAIT' || c.licence_mode === 'MIXTE';
  const avecVolume = c.licence_mode === 'VOLUME' || c.licence_mode === 'MIXTE';
  const propre: Convention = {
    ...c,
    reference: c.reference.trim(),
    date_fin: c.date_fin || null,
    // Un montant de licence sans objet est remis à zéro pour éviter les incohérences.
    licence_forfait_mensuel: avecForfait ? c.licence_forfait_mensuel : 0,
    licence_prix_par_client: avecVolume ? c.licence_prix_par_client : 0,
    document_reference: texteOuNull(c.document_reference),
    notes: texteOuNull(c.notes),
  };
  const erreurs = tentative ? validerConvention(propre) : {};

  return (
    <CarteEdition
      titre={titre}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(validerConvention(propre)).length > 0) return false;
        return onEnregistrer(propre);
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Référence" required valeur={c.reference} onChange={(v) => maj('reference', v)} erreur={erreurs.reference} placeholder="ex. CONV-2026-01" />
        <Champ libelle="Date de début" required type="date" valeur={c.date_debut} onChange={(v) => maj('date_debut', v)} erreur={erreurs.date_debut} />
        <Champ libelle="Date de fin" type="date" valeur={c.date_fin ?? ''} onChange={(v) => maj('date_fin', v || null)} erreur={erreurs.date_fin} aide="Vide = durée indéterminée." />
        <ChampNombre
          libelle="Part NTÊMO des commissions"
          valeur={c.part_ntemo_commission_pct}
          onChange={(v) => maj('part_ntemo_commission_pct', v)}
          erreur={erreurs.part_ntemo_commission_pct}
          decimales
          max={100}
          aide={
            Number.isNaN(c.part_ntemo_commission_pct)
              ? '% ; le reste revient à l’EMF.'
              : `% ; l’EMF reçoit ${(100 - c.part_ntemo_commission_pct).toLocaleString('fr-FR')} %.`
          }
        />
        <ChampSelect libelle="Licence facturée à l’EMF" valeur={c.licence_mode} options={MODES_LICENCE} libelles={LIBELLES_MODE_LICENCE} onChange={(v) => maj('licence_mode', v)} />
        {avecForfait && (
          <ChampNombre libelle="Forfait mensuel" valeur={c.licence_forfait_mensuel} onChange={(v) => maj('licence_forfait_mensuel', v)} erreur={erreurs.licence_forfait_mensuel} suffixe="FCFA HT / mois" />
        )}
        {avecVolume && (
          <ChampNombre libelle="Prix par client actif" valeur={c.licence_prix_par_client} onChange={(v) => maj('licence_prix_par_client', v)} erreur={erreurs.licence_prix_par_client} suffixe="FCFA HT / client / mois" />
        )}
        <ChampSelect libelle="Statut" valeur={c.statut} options={STATUTS_CONVENTION} libelles={LIBELLES_STATUT_CONVENTION} onChange={(v) => maj('statut', v)} />
        <Champ libelle="Référence du document signé" valeur={c.document_reference ?? ''} onChange={(v) => maj('document_reference', v)} aide="Où trouver l’original (classeur, GED…)." />
        <Champ libelle="Notes" valeur={c.notes ?? ''} onChange={(v) => maj('notes', v)} />
      </div>
    </CarteEdition>
  );
}
