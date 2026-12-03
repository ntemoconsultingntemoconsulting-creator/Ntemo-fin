import { Link } from 'react-router';
import { aUnRole, type Role } from '../../../auth/roles';
import { UiIcon, type NomUiIcon } from '../../../components/UiIcon';
import { useSource } from '../../../components/useSource';
import { MENUS } from '../../../layouts/navigation';
import { listerAmbassadeurs } from '../../../services/ambassadeurs';
import type { Emf } from '../../../services/emf';
import { libelleMois, type Facture } from '../../../services/facturation';
import { listerPersonnel } from '../../../services/personnel';
import { LIBELLES_STATUT, type Reclamation } from '../../../services/reclamations';
import { contient } from '../../../services/tableauDeBord';

/** Nombre de résultats montrés par groupe ; le reste se trouve dans la page du module. */
const MAX = 5;

interface Resultat {
  cle: string;
  titre: string;
  detail: string;
  vers: string;
}

/**
 * Résultats de la recherche globale du tableau de bord, groupés par module. Elle ne porte que sur ce que le rôle
 * peut lire et ouvrir, et respecte l'EMF choisi. Les opérations sont cherchées par le serveur, sur leur page.
 */
export function ResultatsRecherche({
  q,
  jour,
  emf,
  roles,
  emfs,
  reclamations,
  factures,
}: {
  q: string;
  jour: string;
  emf: string;
  roles: readonly Role[];
  emfs: Emf[];
  reclamations: Reclamation[];
  factures: Facture[];
}) {
  const pages = MENUS.admin.filter((e) => e.chemin && (!e.roles || aUnRole(roles, e.roles)));
  const ouvre = (chemin: string) => pages.some((e) => e.chemin === chemin);
  const ambassadeurs = useSource(ouvre('commercial') ? listerAmbassadeurs : null, jour);
  const personnel = useSource(ouvre('personnel') ? listerPersonnel : null, jour);
  const recherche = (module: string, texte: string) => `/admin/${module}?recherche=${encodeURIComponent(texte)}`;

  const groupes: { titre: string; icone: NomUiIcon; resultats: Resultat[] }[] = [
    {
      titre: 'Pages',
      icone: 'layers',
      resultats: pages.filter((e) => contient(q, e.libelle)).map((e) => ({ cle: e.chemin, titre: e.libelle, detail: e.groupe ?? '', vers: `/admin/${e.chemin}` })),
    },
    {
      titre: 'EMF partenaires',
      icone: 'building',
      resultats: ouvre('emf')
        ? emfs
            .filter((e) => contient(q, e.sigle, e.raison_sociale, e.code))
            .map((e) => ({ cle: e.code, titre: e.sigle, detail: e.raison_sociale, vers: `/admin/emf/${e.code}` }))
        : [],
    },
    {
      titre: 'Réclamations',
      icone: 'message',
      resultats: reclamations
        .filter((r) => contient(q, r.numero, r.client_nom, r.client_telephone, r.objet))
        .map((r) => ({ cle: r.id, titre: r.objet, detail: `${r.client_nom} · ${LIBELLES_STATUT[r.statut]}`, vers: `/admin/reclamations/${r.id}` })),
    },
    {
      titre: 'Factures',
      icone: 'wallet',
      resultats: factures
        .filter((f) => contient(q, f.numero, libelleMois(f.periode)))
        .map((f) => ({ cle: f.id, titre: f.numero, detail: libelleMois(f.periode), vers: `/admin/facturation/facture/${f.id}` })),
    },
    {
      titre: 'Ambassadeurs',
      icone: 'users',
      resultats: (ambassadeurs ?? [])
        .filter((a) => contient(q, `${a.prenoms} ${a.nom}`, a.code, a.zone, a.telephone))
        .map((a) => ({ cle: a.code, titre: `${a.prenoms} ${a.nom}`, detail: `${a.code} · ${a.zone}`, vers: recherche('commercial', a.code) })),
    },
    {
      titre: 'Personnel',
      icone: 'key',
      resultats: (personnel ?? [])
        .filter((m) => (!emf || m.emf_id === emf) && m.statut !== 'DESACTIVE' && contient(q, `${m.prenoms} ${m.nom}`, m.email))
        .map((m) => ({ cle: m.uid, titre: `${m.prenoms} ${m.nom}`, detail: m.email, vers: recherche('personnel', m.email) })),
    },
  ];
  const trouves = groupes.filter((g) => g.resultats.length > 0);
  const total = trouves.reduce((n, g) => n + g.resultats.length, 0);

  return (
    <section className="carte recherche-globale" aria-label="Résultats de la recherche">
      <p className="doux" role="status">
        {total === 0 ? `Aucun résultat pour « ${q} ».` : `${total} résultat${total > 1 ? 's' : ''} pour « ${q} »`}
      </p>
      <div className="groupes-recherche">
        {trouves.map((g) => (
          <div key={g.titre}>
            <h3>
              <UiIcon nom={g.icone} taille={18} />
              {g.titre}
              <span className="pastille pastille-compte">{g.resultats.length}</span>
            </h3>
            <ul>
              {g.resultats.slice(0, MAX).map((r) => (
                <li key={r.cle}>
                  <Link to={r.vers}>
                    <strong>{r.titre}</strong>
                    <span>{r.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {g.resultats.length > MAX && <p className="doux">{g.resultats.length - MAX} de plus : précisez la recherche.</p>}
          </div>
        ))}
      </div>
      {ouvre('operations') && (
        <Link className="btn btn-secondaire" to={`/admin/operations?onglet=operations&recherche=${encodeURIComponent(q)}`}>
          <UiIcon nom="activity" taille={18} />
          <span>Chercher « {q} » dans les opérations</span>
        </Link>
      )}
    </section>
  );
}
