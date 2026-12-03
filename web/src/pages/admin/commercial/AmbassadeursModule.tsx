import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CarteIndicateur } from '../../../components/CarteIndicateur';
import { Champ, ChampNombre } from '../../../components/Champ';
import { CarteEdition } from '../../../components/Edition';
import { MessageModule } from '../../../components/Onglets';
import { formaterFcfa } from '../../../lib/format';
import { clientsParraines, enregistrerAmbassadeur, listerAmbassadeurs, type Ambassadeur } from '../../../services/ambassadeurs';
import { messageErreurEcriture } from '../../../services/emf';
import { inscritsSansParrain, proposerCode, statistiques, type ClientParraine } from '../../../services/parrainage';
import { aujourdhui } from '../../../services/referentielEmf';
import { useMessage } from '../plateforme/usePlateforme';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { BoutonIcone } from '../../../components/BoutonIcone';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../components/usePagination';
import { BarreFiltres, SelectFiltre } from '../../../components/Filtres';
import { enOptions } from '../../../components/filtresOutils';
import { Avatar } from '../../../components/Avatar';

/** Ambassadeurs et parrainage [KYC-09, ADM-05] : qui fait venir les clients, et avec quel résultat. */
export function AmbassadeursModule() {
  const { message, signaler } = useMessage();
  const [ambassadeurs, setAmbassadeurs] = useState<Ambassadeur[] | null>(null);
  const [clients, setClients] = useState<ClientParraine[]>([]);
  const [edition, setEdition] = useState<{ avant: Ambassadeur | null } | null>(null);
  const [version, setVersion] = useState(0);
  const [jour] = useState(aujourdhui);

  useEffect(() => {
    Promise.all([listerAmbassadeurs(), clientsParraines()])
      .then(([a, c]) => {
        setAmbassadeurs(a);
        setClients(c);
      })
      .catch((e) => {
        console.error(e);
        signaler('erreur', 'Impossible de charger les ambassadeurs.');
      });
  }, [version, signaler]);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  const lignes = useMemo(
    () =>
      (ambassadeurs ?? [])
        .map((a) => ({ a, s: statistiques(a.code, a.prime_par_client, clients, jour) }))
        .sort((x, y) => Number(y.a.statut === 'ACTIF') - Number(x.a.statut === 'ACTIF') || y.s.verifies - x.s.verifies || y.s.inscrits - x.s.inscrits),
    [ambassadeurs, clients, jour],
  );
  const [params] = useSearchParams();
  const [recherche, setRecherche] = useState(params.get('recherche') ?? '');
  const [statut, setStatut] = useState('');
  const affichees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return lignes
      .map((l, i) => ({ ...l, rang: i + 1 }))
      .filter(({ a }) => (!statut || a.statut === statut) && (!q || `${a.prenoms} ${a.nom} ${a.code} ${a.zone} ${a.telephone}`.toLowerCase().includes(q)));
  }, [lignes, recherche, statut]);
  const pagination = usePagination(affichees);
  const total = lignes.reduce(
    (t, { s }) => ({ inscrits: t.inscrits + s.inscrits, verifies: t.verifies + s.verifies, prime: t.prime + s.prime_due }),
    { inscrits: 0, verifies: 0, prime: 0 },
  );

  const enregistrer = async (a: Omit<Ambassadeur, 'created_at'>, avant: Ambassadeur | null, succes: string) => {
    try {
      await enregistrerAmbassadeur(a, avant);
      signaler('ok', succes);
      recharger();
      return true;
    } catch (e) {
      signaler('erreur', messageErreurEcriture(e));
      return false;
    }
  };

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>Ambassadeurs et parrainage</h1>
          <p className="sous-titre">
            Les ambassadeurs inscrivent et accompagnent les clients et les communautés. Un client parrainé compte pour la prime quand son
            identité est vérifiée (niveau 2) : on ne rémunère pas des inscriptions sans suite.
          </p>
        </div>
        {!edition && (
          <button type="button" className="btn btn-primaire" onClick={() => setEdition({ avant: null })}>
            + Nouvel ambassadeur
          </button>
        )}
      </div>
      <MessageModule message={message} />

      <div className="grille-indicateurs">
        <CarteIndicateur titre="Réseau actif" icone="users" valeur={lignes.filter((l) => l.a.statut === 'ACTIF').length} meta="ambassadeurs actifs" />
        <CarteIndicateur titre="Parrainages" icone="activity" valeur={total.inscrits} meta="clients parrainés" />
        <CarteIndicateur titre="Taux KYC" icone="shield" valeur={total.inscrits ? `${Math.round((total.verifies / total.inscrits) * 100)} %` : '—'} meta={`dont identité vérifiée (${total.verifies})`} />
        <CarteIndicateur titre="Direct" icone="layers" valeur={inscritsSansParrain(clients)} meta="clients venus sans parrain" />
        <CarteIndicateur titre="Primes" icone="wallet" valeur={formaterFcfa(total.prime)} meta="primes acquises" />
      </div>

      {edition && (
        <FormulaireAmbassadeur
          avant={edition.avant}
          codesExistants={(ambassadeurs ?? []).map((a) => a.code)}
          onAnnuler={() => setEdition(null)}
          onEnregistrer={(a) => enregistrer(a, edition.avant, edition.avant ? 'Ambassadeur modifié.' : `Ambassadeur ajouté : code ${a.code}.`)}
        />
      )}

      <BarreFiltres
        recherche={recherche}
        onRecherche={setRecherche}
        indice="Nom, code, zone, téléphone…"
        actif={recherche !== '' || statut !== ''}
        onReinitialiser={() => {
          setRecherche('');
          setStatut('');
        }}
      >
        <SelectFiltre libelle="Statut" tous="Tous les statuts" options={enOptions({ ACTIF: 'Actif', SUSPENDU: 'Suspendu' })} valeur={statut} onChange={setStatut} />
      </BarreFiltres>

      <div className="carte carte-tableau">
        <table className="tableau tableau-ambassadeurs">
          <thead>
            <tr>
              <th>Ambassadeur</th>
              <th>Code</th>
              <th>Parrainés</th>
              <th>Identité vérifiée</th>
              <th>30 jours</th>
              <th>Prime acquise</th>
              <th>Statut</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {pagination.visibles.map(({ a, s, rang }) => (
              <tr key={a.code} className={a.statut === 'ACTIF' ? '' : 'ligne-inactive'}>
                <td>
                  <div className="cellule-personne">
                    <Avatar nom={`${a.prenoms} ${a.nom}`} />
                    <div>
                  {a.statut === 'ACTIF' && rang <= 3 && s.verifies > 0 && <span className="rang">{rang}</span>}
                  <strong>
                    {a.prenoms} {a.nom}
                  </strong>
                  <div className="doux">
                    {a.zone} · {a.telephone}
                  </div>
                    </div>
                  </div>
                </td>
                <td>
                  <code className="code-parrainage">{a.code}</code>
                </td>
                <td>{s.inscrits}</td>
                <td>
                  {s.verifies}
                  {s.taux_verification !== null && <span className="doux"> ({s.taux_verification} %)</span>}
                </td>
                <td>{s.inscrits_30_jours}</td>
                <td className="nowrap">
                  {formaterFcfa(s.prime_due)}
                  <div className="doux">{formaterFcfa(a.prime_par_client)} / client vérifié</div>
                </td>
                <td>
                  <span className={`pastille ${a.statut === 'ACTIF' ? 'pastille-ok' : 'pastille-off'}`}>{a.statut === 'ACTIF' ? 'Actif' : 'Suspendu'}</span>
                </td>
                <td className="actions-ligne">
                  <BoutonIcone icone="edit" libelle="Modifier" onClick={() => setEdition({ avant: a })} />
                  <BoutonIcone icone={a.statut === 'ACTIF' ? 'ban' : 'check'} libelle={a.statut === 'ACTIF' ? 'Suspendre' : 'Réactiver'} ton={a.statut === 'ACTIF' ? 'danger' : 'succes'}
                    onClick={() =>
                      enregistrer(
                        { code: a.code, nom: a.nom, prenoms: a.prenoms, telephone: a.telephone, zone: a.zone, prime_par_client: a.prime_par_client, statut: a.statut === 'ACTIF' ? 'SUSPENDU' : 'ACTIF' },
                        a,
                        a.statut === 'ACTIF' ? 'Ambassadeur suspendu.' : 'Ambassadeur réactivé.',
                      )
                    } />
                </td>
              </tr>
            ))}
            {ambassadeurs && lignes.length > 0 && affichees.length === 0 && (
              <tr>
                <td colSpan={8} className="vide">
                  <EtatVide icone="search" titre="Aucun ambassadeur ne correspond aux filtres." />
                </td>
              </tr>
            )}
            {ambassadeurs && lignes.length === 0 && (
              <tr>
                <td colSpan={8} className="vide">
                  <EtatVide icone="users" titre="Aucun ambassadeur.">
                    Ajoutez un ambassadeur pour lui attribuer un code de parrainage.
                  </EtatVide>
                </td>
              </tr>
            )}
            {!ambassadeurs && (
              <tr>
                <td colSpan={8} className="vide"><Chargement /></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pagination} />
      <p className="doux">
        Le client saisit le code de son ambassadeur à l’inscription dans l’application, ou ouvre son lien de parrainage (KYC-09). Les primes
        affichées sont acquises ; leur versement relèvera de la comptabilité de NTÊMO.
      </p>
    </section>
  );
}

function FormulaireAmbassadeur({
  avant,
  codesExistants,
  onAnnuler,
  onEnregistrer,
}: {
  avant: Ambassadeur | null;
  codesExistants: string[];
  onAnnuler: () => void;
  onEnregistrer: (a: Omit<Ambassadeur, 'created_at'>) => Promise<boolean>;
}) {
  const [prenoms, setPrenoms] = useState(avant?.prenoms ?? '');
  const [nom, setNom] = useState(avant?.nom ?? '');
  const [telephone, setTelephone] = useState(avant?.telephone ?? '');
  const [zone, setZone] = useState(avant?.zone ?? '');
  const [prime, setPrime] = useState(avant?.prime_par_client ?? 500);
  const [code, setCode] = useState(avant?.code ?? '');
  const [codeManuel, setCodeManuel] = useState(!!avant);
  const [tentative, setTentative] = useState(false);
  const codeAffiche = codeManuel ? code : prenoms ? proposerCode(prenoms, codesExistants) : '';

  const erreurs: Record<string, string> = {};
  if (!prenoms.trim()) erreurs.prenoms = 'Obligatoire.';
  if (!nom.trim()) erreurs.nom = 'Obligatoire.';
  if (telephone.replace(/\D/g, '').length < 8) erreurs.telephone = 'Numéro de téléphone complet.';
  if (zone.trim().length < 2) erreurs.zone = 'Obligatoire (quartier, ville, communauté).';
  if (!Number.isInteger(prime) || prime < 0) erreurs.prime = 'Montant entier positif.';
  if (!/^[A-Z0-9]{4,12}$/.test(codeAffiche)) erreurs.code = '4 à 12 lettres majuscules ou chiffres.';
  else if (!avant && codesExistants.includes(codeAffiche)) erreurs.code = 'Ce code est déjà attribué.';
  const visibles = tentative ? erreurs : {};

  return (
    <CarteEdition
      titre={avant ? `Modifier ${avant.prenoms} ${avant.nom}` : 'Nouvel ambassadeur'}
      onAnnuler={onAnnuler}
      onValider={async () => {
        setTentative(true);
        if (Object.keys(erreurs).length) return false;
        return onEnregistrer({
          code: codeAffiche,
          prenoms: prenoms.trim(),
          nom: nom.trim().toUpperCase(),
          telephone: telephone.trim(),
          zone: zone.trim(),
          prime_par_client: prime,
          statut: avant?.statut ?? 'ACTIF',
        });
      }}
    >
      <div className="grille-champs">
        <Champ libelle="Prénoms" required valeur={prenoms} onChange={setPrenoms} erreur={visibles.prenoms} />
        <Champ libelle="Nom" required valeur={nom} onChange={setNom} erreur={visibles.nom} />
        <Champ libelle="Téléphone" required type="tel" valeur={telephone} onChange={setTelephone} erreur={visibles.telephone} placeholder="+242 …" />
        <Champ libelle="Zone" required valeur={zone} onChange={setZone} erreur={visibles.zone} placeholder="ex. Brazzaville Nord, paroisse Saint-Pierre" />
        <ChampNombre libelle="Prime par client vérifié" valeur={prime} onChange={setPrime} erreur={visibles.prime} suffixe="FCFA" />
        <Champ
          libelle="Code de parrainage"
          required
          valeur={codeAffiche}
          disabled={!!avant}
          onChange={(v) => {
            setCodeManuel(true);
            setCode(v.toUpperCase());
          }}
          erreur={visibles.code}
          aide={avant ? 'Le code ne change plus : les clients l’ont déjà utilisé.' : 'Proposé à partir du prénom ; définitif une fois enregistré.'}
        />
      </div>
    </CarteEdition>
  );
}
