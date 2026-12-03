import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UiIcon } from '../../../components/UiIcon';
import { CarteIndicateur, ChampRecherche } from '../../../components/CarteIndicateur';
import { Champ, ChampSelect } from '../../../components/Champ';
import { CarteEdition } from '../../../components/Edition';
import { MessageModule } from '../../../components/Onglets';
import { elementsDuNom, type TypeListe } from '../../../services/criblage';
import { messageErreurEcriture } from '../../../services/emf';
import { COLONNES_IMPORT, lireCsvListes, type EntreeImportee } from '../../../services/listesImport';
import { enregistrerEntree, importerEntrees, LIBELLES_LISTE, listerEntrees, type EntreeSurveillance } from '../../../services/listesSurveillance';
import { useMessage } from '../plateforme/usePlateforme';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { BoutonIcone } from '../../../components/BoutonIcone';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../components/usePagination';
import { Avatar } from '../../../components/Avatar';

const dateFr = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');

/**
 * Listes de sanctions et de personnes politiquement exposées [KYC-06].
 * NTÊMO les tient à jour ; le serveur y compare chaque nuit les clients de chaque EMF (et chaque
 * client à la validation de son identité) et crée des alertes dans l'espace conformité de l'EMF.
 */
export function ListesModule() {
  const { message, signaler } = useMessage();
  const [entrees, setEntrees] = useState<EntreeSurveillance[] | null>(null);
  const [edition, setEdition] = useState<{ avant: EntreeSurveillance | null } | null>(null);
  const [importOuvert, setImportOuvert] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState<'TOUTES' | TypeListe | 'INACTIVES'>('TOUTES');
  const [version, setVersion] = useState(0);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    listerEntrees()
      .then(setEntrees)
      .catch((e) => {
        console.error(e);
        signaler('erreur', 'Impossible de charger les listes.');
      });
  }, [version, signaler]);

  const visibles = useMemo(() => {
    const cherche = elementsDuNom(recherche);
    return (entrees ?? []).filter((e) => {
      if (filtre === 'INACTIVES' ? e.actif : !e.actif || (filtre !== 'TOUTES' && e.liste !== filtre)) return false;
      if (!cherche.length) return true;
      const tout = elementsDuNom([e.nom_complet, ...e.alias, e.reference ?? '', e.source].join(' ')).join(' ');
      return cherche.every((t) => tout.includes(t));
    });
  }, [entrees, recherche, filtre]);
  const pagination = usePagination(visibles);

  const actives = (entrees ?? []).filter((e) => e.actif);
  const sources = new Set(actives.map((e) => e.source));

  const enregistrer = async (e: Omit<EntreeSurveillance, 'id' | 'created_at'>, avant: EntreeSurveillance | null, succes: string) => {
    try {
      await enregistrerEntree(e, avant);
      signaler('ok', succes);
      recharger();
      return true;
    } catch (err) {
      signaler('erreur', messageErreurEcriture(err));
      return false;
    }
  };

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Listes de sanctions et PPE</h1>
          <p className="sous-titre">
            Personnes sous sanctions (ONU, UE, autorités nationales) et personnes politiquement exposées. Chaque nuit, et à chaque validation d’identité, le
            serveur y compare les clients de tous les EMF : une correspondance crée une alerte chez le responsable conformité de l’EMF concerné.
          </p>
        </div>
        <div className="entete-actions">
          <button type="button" className="btn btn-secondaire" aria-expanded={importOuvert} onClick={() => setImportOuvert((o) => !o)}>
            <UiIcon nom="download" taille={20} />
            <span>Importer un CSV</span>
          </button>
          {!edition && (
            <button type="button" className="btn btn-primaire" onClick={() => setEdition({ avant: null })}>
              + Nouvelle entrée
            </button>
          )}
        </div>
      </div>
      <MessageModule message={message} />

      <div className="grille-indicateurs">
        <CarteIndicateur
          titre="Sanctions"
          icone="alert"
          valeur={actives.filter((e) => e.liste === 'SANCTIONS').length}
          meta="personnes sous sanctions"
        />
        <CarteIndicateur titre="PPE" icone="shield" valeur={actives.filter((e) => e.liste === 'PPE').length} meta="personnes politiquement exposées" />
        <CarteIndicateur titre="Sources" icone="layers" valeur={sources.size} meta={[...sources].slice(0, 4).join(', ') || 'aucune'} />
        <CarteIndicateur titre="Retirées" icone="clock" valeur={(entrees ?? []).length - actives.length} meta="entrées désactivées (historique conservé)" />
      </div>

      {edition && (
        <FormulaireEntree
          avant={edition.avant}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(e) =>
            enregistrer(e, edition.avant, edition.avant ? 'Entrée modifiée.' : 'Entrée ajoutée. Les clients seront comparés lors de la prochaine analyse.')
          }
        />
      )}

      {importOuvert && <ImportCsv existantes={entrees ?? []} signaler={signaler} onImporte={recharger} />}

      <div className="barre-filtres">
        <ChampRecherche placeholder="nom, alias, référence, source" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <select aria-label="Afficher" value={filtre} onChange={(e) => setFiltre(e.target.value as typeof filtre)}>
          <option value="TOUTES">Toutes les entrées actives</option>
          <option value="SANCTIONS">Sanctions</option>
          <option value="PPE">PPE</option>
          <option value="INACTIVES">Entrées désactivées</option>
        </select>
      </div>

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Liste</th>
              <th>Né(e) le</th>
              <th>Source</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {pagination.visibles.map((e) => (
              <tr key={e.id} className={e.actif ? '' : 'ligne-inactive'}>
                <td>
                  <div className="cellule-personne">
                    <Avatar nom={e.nom_complet} />
                    <div>
                  <strong>{e.nom_complet}</strong>
                  {e.alias.length > 0 && <div className="doux">alias : {e.alias.join(', ')}</div>}
                  {(e.fonction || e.nationalite) && <div className="doux">{[e.fonction, e.nationalite].filter(Boolean).join(' · ')}</div>}
                    </div>
                  </div>
                </td>
                <td>
                  <span className={`pastille ${e.liste === 'SANCTIONS' ? 'pastille-erreur' : 'pastille-avert'}`}>
                    {e.liste === 'SANCTIONS' ? 'Sanctions' : 'PPE'}
                  </span>
                </td>
                <td className="nowrap">{dateFr(e.date_naissance)}</td>
                <td>
                  {e.source}
                  {e.reference && <div className="doux">réf. {e.reference}</div>}
                </td>
                <td className="actions-ligne">
                  <BoutonIcone icone="edit" libelle="Modifier" onClick={() => setEdition({ avant: e })} />
                  <BoutonIcone icone={e.actif ? 'ban' : 'check'} libelle={e.actif ? 'Désactiver' : 'Réactiver'} ton={e.actif ? 'danger' : 'succes'}
                    onClick={() =>
                      void enregistrer({ ...e, actif: !e.actif }, e, e.actif ? `${e.nom_complet} retiré(e) des listes.` : `${e.nom_complet} réactivé(e).`)
                    } />
                </td>
              </tr>
            ))}
            {entrees && visibles.length === 0 && (
              <tr>
                <td colSpan={5} className="vide">
                  {entrees.length === 0 ? (
                    <EtatVide icone="shield" titre="Aucune liste chargée">
                      Importez un fichier CSV ou ajoutez une entrée : sans liste, aucun client n’est comparé.
                    </EtatVide>
                  ) : (
                    <EtatVide icone="search" titre="Aucune entrée ne correspond." />
                  )}
                </td>
              </tr>
            )}
            {!entrees && (
              <tr>
                <td colSpan={5} className="vide"><Chargement /></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pagination} />
      <p className="doux">
        La comparaison tient compte des accents, de l’ordre des noms, des alias et d’une faute de frappe. Une date de naissance connue des deux côtés et
        différente écarte l’homonyme. Une entrée désactivée ne déclenche plus d’alerte ; les alertes déjà créées restent.
      </p>
    </section>
  );
}

function FormulaireEntree({
  avant,
  onAnnuler,
  onEnregistrer,
}: {
  avant: EntreeSurveillance | null;
  onAnnuler: () => void;
  onEnregistrer: (e: Omit<EntreeSurveillance, 'id' | 'created_at'>) => Promise<boolean>;
}) {
  const [liste, setListe] = useState<TypeListe>(avant?.liste ?? 'SANCTIONS');
  const [nom, setNom] = useState(avant?.nom_complet ?? '');
  const [alias, setAlias] = useState(avant?.alias.join(' | ') ?? '');
  const [naissance, setNaissance] = useState(avant?.date_naissance ?? '');
  const [nationalite, setNationalite] = useState(avant?.nationalite ?? '');
  const [fonction, setFonction] = useState(avant?.fonction ?? '');
  const [source, setSource] = useState(avant?.source ?? '');
  const [reference, setReference] = useState(avant?.reference ?? '');
  const [tentative, setTentative] = useState(false);

  const erreurs: Record<string, string> = {};
  if (elementsDuNom(nom).length === 0) erreurs.nom = 'Nom complet obligatoire.';
  if (source.trim().length < 2) erreurs.source = 'Obligatoire (ONU, UE, ANIF, liste nationale des PPE…).';
  const visibles = tentative ? erreurs : {};

  return (
    <CarteEdition
      titre={avant ? `Modifier ${avant.nom_complet}` : 'Nouvelle entrée'}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(erreurs).length) return false;
        return onEnregistrer({
          liste,
          nom_complet: nom,
          alias: alias
            .split('|')
            .map((a) => a.trim())
            .filter((a) => a.length >= 2)
            .slice(0, 20),
          date_naissance: naissance || null,
          nationalite: nationalite || null,
          fonction: fonction || null,
          source,
          reference: reference || null,
          actif: avant?.actif ?? true,
        });
      }}
    >
      <div className="grille-champs">
        <ChampSelect libelle="Liste" valeur={liste} options={['SANCTIONS', 'PPE'] as const} libelles={LIBELLES_LISTE} onChange={setListe} disabled={!!avant} />
        <Champ
          libelle="Nom complet"
          required
          valeur={nom}
          onChange={setNom}
          erreur={visibles.nom}
          disabled={!!avant}
          aide={avant ? 'Le nom identifie l’entrée : pour le changer, désactivez-la et créez-en une autre.' : undefined}
        />
        <Champ libelle="Alias" valeur={alias} onChange={setAlias} aide="Autres noms connus, séparés par « | »." />
        <Champ
          libelle="Date de naissance"
          type="date"
          valeur={naissance}
          onChange={setNaissance}
          disabled={!!avant}
          aide="Facultative ; elle permet d’écarter les homonymes."
        />
        <Champ libelle="Nationalité" valeur={nationalite} onChange={setNationalite} />
        {liste === 'PPE' && <Champ libelle="Fonction" valeur={fonction} onChange={setFonction} placeholder="ex. Député, ministre, maire…" />}
        <Champ libelle="Source" required valeur={source} onChange={setSource} erreur={visibles.source} placeholder="ONU, UE, ANIF…" />
        <Champ libelle="Référence" valeur={reference} onChange={setReference} placeholder="référence dans la liste source" />
      </div>
    </CarteEdition>
  );
}

/** Import d'un fichier CSV : aperçu (entrées lues, erreurs par ligne) avant l'enregistrement. */
function ImportCsv({
  existantes,
  signaler,
  onImporte,
}: {
  existantes: EntreeSurveillance[];
  signaler: (type: 'ok' | 'erreur', texte: string) => void;
  onImporte: () => void;
}) {
  const entree = useRef<HTMLInputElement>(null);
  const [lu, setLu] = useState<{ fichier: string; entrees: EntreeImportee[]; erreurs: { ligne: number; message: string }[] } | null>(null);
  const [fait, setFait] = useState<number | null>(null);

  const ids = new Set(existantes.map((e) => e.id));
  const nouvelles = lu ? lu.entrees.filter((e) => !ids.has(e.id)).length : 0;

  return (
    <div className="carte">
      <div className="entete-carte">
        <h2>Importer un fichier</h2>
        <button type="button" className="btn btn-secondaire" onClick={() => entree.current?.click()} disabled={fait !== null}>
          Choisir un fichier CSV
        </button>
      </div>
      <input
        ref={entree}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        aria-label="Fichier CSV des listes"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setLu({ fichier: f.name, ...lireCsvListes(await f.text()) });
        }}
      />
      <p className="doux">
        Colonnes : <code>{COLONNES_IMPORT.join(' ; ')}</code>. Une ligne par personne ; alias séparés par « | » ; date au format AAAA-MM-JJ ou JJ/MM/AAAA.
        Réimporter la même personne met son entrée à jour (et la réactive) au lieu d’en créer une autre.
      </p>
      {lu && (
        <div className="pile">
          <p>
            <strong>{lu.fichier}</strong> : {lu.entrees.length} entrée(s) lisible(s), dont {nouvelles} nouvelle(s) et {lu.entrees.length - nouvelles} mise(s) à
            jour
            {lu.erreurs.length > 0 && <span className="texte-erreur"> · {lu.erreurs.length} ligne(s) ignorée(s)</span>}.
          </p>
          {lu.erreurs.length > 0 && (
            <ul className="texte-erreur">
              {lu.erreurs.slice(0, 10).map((e) => (
                <li key={e.ligne}>
                  Ligne {e.ligne} : {e.message}
                </li>
              ))}
              {lu.erreurs.length > 10 && <li>… et {lu.erreurs.length - 10} autre(s).</li>}
            </ul>
          )}
          <div className="actions">
            <button
              type="button"
              className="btn btn-primaire"
              disabled={lu.entrees.length === 0 || fait !== null}
              onClick={async () => {
                setFait(0);
                try {
                  const n = await importerEntrees(lu.entrees, existantes, setFait);
                  signaler('ok', `${n} entrée(s) importée(s). Les clients seront comparés lors de la prochaine analyse.`);
                  setLu(null);
                  onImporte();
                } catch (err) {
                  signaler('erreur', messageErreurEcriture(err));
                } finally {
                  setFait(null);
                }
              }}
            >
              {fait !== null ? `Import… ${fait}/${lu.entrees.length}` : `Importer ${lu.entrees.length} entrée(s)`}
            </button>
            <button type="button" className="btn-lien" onClick={() => setLu(null)} disabled={fait !== null}>
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
