import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../../auth/AuthProvider';
import { aUnRole, ROLES } from '../../../auth/roles';
import { CarteIndicateur, ChampRecherche } from '../../../components/CarteIndicateur';
import { formaterDateHeure } from '../../../lib/format';
import {
  LIBELLES_STATUT_EMF,
  PARAMETRES_PAR_DEFAUT,
  avecParDefaut,
  creerEmf,
  enregistrerPlafonds,
  lireEmf,
  lirePlafonds,
  listerEmf,
  messageErreurEcriture,
  modifierFiche,
  modifierParametres,
  type Emf,
  type NiveauKyc,
  type PlafondsKyc,
  type StatutEmf,
} from '../../../services/emf';
import { FicheEmfForm } from './FicheEmfForm';
import { ParametresEmfForm } from './ParametresEmfForm';
import { PlafondsKycForm } from './PlafondsKycForm';
import { FraisOnglet } from './referentiel/FraisOnglet';
import { AgencesOnglet } from './referentiel/AgencesOnglet';
import { ComptesOnglet } from './referentiel/ComptesOnglet';
import { ConventionOnglet } from './referentiel/ConventionOnglet';
import { Chargement, EtatVide } from '../../../components/EtatVide';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../components/usePagination';
import { Avatar } from '../../../components/Avatar';

const CLASSES_STATUT: Record<StatutEmf, string> = {
  EN_ONBOARDING: 'pastille-info',
  ACTIF: 'pastille-ok',
  SUSPENDU: 'pastille-avert',
  RESILIE: 'pastille-off',
};

function PastilleStatut({ statut }: { statut: StatutEmf }) {
  return <span className={`pastille ${CLASSES_STATUT[statut]}`}>{LIBELLES_STATUT_EMF[statut]}</span>;
}

/** Seuls le super admin et l'admin NTÊMO modifient (ADM-01) ; le reste du personnel NTÊMO consulte. */
function usePeutModifier() {
  const { session } = useAuth();
  return !!session && aUnRole(session.roles, [ROLES.SUPER_ADMIN, ROLES.ADMIN_NTEMO]);
}

/** Module « EMF partenaires » : /admin/emf, /admin/emf/nouveau, /admin/emf/:code */
export function EmfModule() {
  return (
    <Routes>
      <Route index element={<ListeEmf />} />
      <Route path="nouveau" element={<NouvelEmf />} />
      <Route path=":code" element={<DetailEmf />} />
    </Routes>
  );
}

// ---------- Liste ----------

function ListeEmf() {
  const peutModifier = usePeutModifier();
  const [emfs, setEmfs] = useState<Emf[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [statut, setStatut] = useState<StatutEmf | ''>('');

  useEffect(() => {
    listerEmf()
      .then(setEmfs)
      .catch((e) => {
        console.error(e);
        setErreur('Impossible de charger les EMF.');
      });
  }, []);

  const filtres = useMemo(() => {
    const r = recherche.trim().toLowerCase();
    return (emfs ?? []).filter(
      (e) => (!statut || e.statut === statut) && (!r || [e.raison_sociale, e.sigle, e.code, e.ville, e.numero_agrement_cobac].some((v) => v.toLowerCase().includes(r))),
    );
  }, [emfs, recherche, statut]);
  const nombre = (x: StatutEmf) => (emfs ?? []).filter((e) => e.statut === x).length;
  const pagination = usePagination(filtres);

  return (
    <section>
      <div className="entete-page">
        <div>
          <h1>EMF partenaires</h1>
          <p className="sous-titre">
            Les établissements de microfinance qui détiennent les fonds des clients. NTÊMO ne détient jamais l’argent.
          </p>
        </div>
        {peutModifier && (
          <Link to="nouveau" className="btn btn-primaire">
            + Nouvel EMF
          </Link>
        )}
      </div>

      <div className="grille-indicateurs">
        <CarteIndicateur titre="EMF actifs" icone="building" valeur={nombre('ACTIF')} meta={`sur ${(emfs ?? []).length} enregistré(s)`} />
        <CarteIndicateur titre="En intégration" icone="clock" valeur={nombre('EN_ONBOARDING')} meta="paramétrage à terminer" />
        <CarteIndicateur titre="Suspendus ou résiliés" icone="ban" valeur={nombre('SUSPENDU') + nombre('RESILIE')} meta="sans nouvelle activité" />
      </div>

      <div className="barre-filtres">
        <ChampRecherche
          placeholder="Rechercher un nom, un sigle, une ville, un agrément…"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
        />
        <select aria-label="Filtrer par statut" value={statut} onChange={(e) => setStatut(e.target.value as StatutEmf | '')}>
          <option value="">Tous les statuts</option>
          {(Object.keys(LIBELLES_STATUT_EMF) as StatutEmf[]).map((x) => (
            <option key={x} value={x}>
              {LIBELLES_STATUT_EMF[x]}
            </option>
          ))}
        </select>
      </div>

      {erreur && <p className="alerte alerte-erreur" role="alert">{erreur}</p>}

      <div className="carte carte-tableau">
        <table className="tableau">
          <thead>
            <tr>
              <th>Établissement</th>
              <th>Code</th>
              <th>Ville</th>
              <th>Agrément COBAC</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {pagination.visibles.map((e) => (
              <tr key={e.code} className="ligne-cliquable">
                <td>
                  <div className="cellule-personne">
                    <Avatar nom={e.sigle} />
                    <div>
                  <Link to={e.code}>
                    <strong>{e.sigle}</strong>
                  </Link>
                  <div className="doux">{e.raison_sociale}</div>
                    </div>
                  </div>
                </td>
                <td>
                  <code>{e.code}</code>
                </td>
                <td>{e.ville}</td>
                <td>{e.numero_agrement_cobac}</td>
                <td>
                  <PastilleStatut statut={e.statut} />
                </td>
              </tr>
            ))}
            {emfs && filtres.length === 0 && (
              <tr>
                <td colSpan={5} className="vide">
                  {emfs.length === 0 ? (
                    <EtatVide
                      icone="building"
                      titre="Aucun EMF enregistré pour l’instant."
                      action={
                        peutModifier && (
                          <Link to="nouveau" className="btn btn-secondaire">
                            Enregistrer le premier EMF
                          </Link>
                        )
                      }
                    >
                      Un EMF doit exister avant d’inscrire des clients, d’ouvrir des tontines ou d’établir une facture.
                    </EtatVide>
                  ) : (
                    <EtatVide icone="search" titre="Aucun EMF ne correspond." />
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pagination} />
      {emfs === null && !erreur && <Chargement />}
    </section>
  );
}

// ---------- Création ----------

function NouvelEmf() {
  const navigate = useNavigate();
  const peutModifier = usePeutModifier();
  const [erreur, setErreur] = useState<string | null>(null);

  if (!peutModifier) {
    return <p className="alerte alerte-erreur">Vous n’avez pas le droit de créer un EMF.</p>;
  }

  return (
    <section>
      <Link to=".." relative="path" className="retour">← EMF partenaires</Link>
      <h1>Nouvel EMF partenaire</h1>
      <p className="sous-titre">
        Les paramètres reçoivent des valeurs par défaut, à ajuster ensuite avec l’EMF. Les plafonds KYC sont à saisir
        après la création.
      </p>
      {erreur && <p className="alerte alerte-erreur" role="alert">{erreur}</p>}
      <div className="carte">
        <FicheEmfForm
          mode="creation"
          initiale={{
            code: '',
            raison_sociale: '',
            sigle: '',
            numero_agrement_cobac: '',
            ville: 'Brazzaville',
            adresse: null,
            telephone: null,
            email: null,
            statut: 'EN_ONBOARDING',
          }}
          onAnnuler={() => navigate('..', { relative: 'path' })}
          onEnregistrer={async (fiche) => {
            setErreur(null);
            try {
              await creerEmf(fiche, PARAMETRES_PAR_DEFAUT);
              navigate(`../${fiche.code}`, { relative: 'path', state: { message: 'EMF créé. Complétez ses plafonds KYC.' } });
            } catch (e) {
              setErreur(messageErreurEcriture(e));
            }
          }}
        />
      </div>
    </section>
  );
}

// ---------- Détail ----------

type Onglet = 'fiche' | 'parametres' | 'plafonds' | 'frais' | 'agences' | 'comptes' | 'convention';

const ONGLETS: { id: Onglet; libelle: string }[] = [
  { id: 'fiche', libelle: 'Fiche' },
  { id: 'parametres', libelle: 'Paramètres' },
  { id: 'plafonds', libelle: 'Plafonds KYC' },
  { id: 'frais', libelle: 'Frais' },
  { id: 'agences', libelle: 'Agences' },
  { id: 'comptes', libelle: 'Comptes' },
  { id: 'convention', libelle: 'Convention' },
];

function DetailEmf() {
  const { code = '' } = useParams();
  const location = useLocation();
  const peutModifier = usePeutModifier();
  const [emf, setEmf] = useState<Emf | null | undefined>(undefined);
  const [plafonds, setPlafonds] = useState<Partial<Record<NiveauKyc, PlafondsKyc>> | null>(null);
  const [onglet, setOnglet] = useState<Onglet>('fiche');
  const [message, setMessage] = useState<{ type: 'ok' | 'erreur'; texte: string } | null>(() => {
    const etat = location.state as { message?: string } | null;
    return etat?.message ? { type: 'ok', texte: etat.message } : null;
  });
  // Change à chaque rechargement : remonte les formulaires sur les nouvelles valeurs.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    Promise.all([lireEmf(code), lirePlafonds(code)])
      .then(([e, p]) => {
        if (!actif) return;
        setEmf(e);
        setPlafonds(p);
      })
      .catch((err) => {
        console.error(err);
        if (actif) setMessage({ type: 'erreur', texte: 'Impossible de charger cet EMF.' });
      });
    return () => {
      actif = false;
    };
  }, [code, version]);

  // Stable : les onglets du référentiel l'utilisent dans leurs effets.
  const signaler = useCallback((type: 'ok' | 'erreur', texte: string) => setMessage({ type, texte }), []);

  async function executer(action: () => Promise<void>, succes: string) {
    setMessage(null);
    try {
      await action();
      setMessage({ type: 'ok', texte: succes });
      setVersion((v) => v + 1);
    } catch (e) {
      setMessage({ type: 'erreur', texte: messageErreurEcriture(e) });
    }
  }

  if (emf === undefined && !message) return <Chargement />;
  if (emf === null) {
    return (
      <section>
        <Link to=".." relative="path" className="retour">← EMF partenaires</Link>
        <p className="alerte alerte-erreur">Aucun EMF avec le code « {code} ».</p>
      </section>
    );
  }

  return (
    <section>
      <Link to=".." relative="path" className="retour">← EMF partenaires</Link>
      {emf && (
        <div className="entete-page">
          <div>
            <h1>
              {emf.sigle} <PastilleStatut statut={emf.statut} />
            </h1>
            <p className="sous-titre">
              {emf.raison_sociale} · <code>{emf.code}</code> · modifié le {formaterDateHeure(emf.updated_at)}
            </p>
          </div>
        </div>
      )}

      {message && (
        <p className={`alerte ${message.type === 'ok' ? 'alerte-succes' : 'alerte-erreur'}`} role={message.type === 'ok' ? 'status' : 'alert'}>
          {message.texte}
        </p>
      )}
      {!peutModifier && <p className="alerte alerte-info">Consultation seule : seuls les administrateurs NTÊMO modifient un EMF.</p>}

      <div className="onglets" role="tablist">
        {ONGLETS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={onglet === o.id}
            className={onglet === o.id ? 'actif' : ''}
            onClick={() => {
              setOnglet(o.id);
              setMessage(null);
            }}
          >
            {o.libelle}
          </button>
        ))}
      </div>

      {emf && (
        <div className="carte" role="tabpanel">
          {onglet === 'fiche' && (
            <FicheEmfForm
              key={version}
              mode="edition"
              initiale={{
                code: emf.code,
                raison_sociale: emf.raison_sociale,
                sigle: emf.sigle,
                numero_agrement_cobac: emf.numero_agrement_cobac,
                ville: emf.ville,
                adresse: emf.adresse,
                telephone: emf.telephone,
                email: emf.email,
                statut: emf.statut,
              }}
              lectureSeule={!peutModifier}
              onEnregistrer={(fiche) => executer(() => modifierFiche(emf, fiche), 'Fiche enregistrée.')}
            />
          )}
          {onglet === 'parametres' && (
            <ParametresEmfForm
              key={version}
              initiaux={avecParDefaut(emf.parametres)}
              lectureSeule={!peutModifier}
              onEnregistrer={(p) => executer(() => modifierParametres(emf, p), 'Paramètres enregistrés.')}
            />
          )}
          {onglet === 'plafonds' && plafonds && (
            <PlafondsKycForm
              key={version}
              initiaux={plafonds}
              lectureSeule={!peutModifier}
              onEnregistrer={(p) => executer(() => enregistrerPlafonds(emf.code, plafonds, p), 'Plafonds enregistrés.')}
            />
          )}
          {onglet === 'frais' && <FraisOnglet code={emf.code} peutModifier={peutModifier} onMessage={signaler} />}
          {onglet === 'agences' && <AgencesOnglet code={emf.code} peutModifier={peutModifier} onMessage={signaler} />}
          {onglet === 'comptes' && (
            <ComptesOnglet code={emf.code} peutModifier={peutModifier} onMessage={signaler} nomEmf={emf.raison_sociale} />
          )}
          {onglet === 'convention' && <ConventionOnglet code={emf.code} peutModifier={peutModifier} onMessage={signaler} />}
        </div>
      )}
    </section>
  );
}
