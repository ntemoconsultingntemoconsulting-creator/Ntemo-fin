import { useState } from 'react';
import { Champ } from '../../components/Champ';
import { UiIcon } from '../../components/UiIcon';
import { nomFichier, versCsv } from '../../services/csv';
import { aujourdhui } from '../../services/referentielEmf';
import { journaliserExportRapport, produireRapport, type CodeRapport } from '../../services/rapports';

const RAPPORTS: {
  code: CodeRapport;
  fichier: string;
  titre: string;
  description: string;
}[] = [
  {
    code: 'journal',
    fichier: 'journal-audit',
    titre: 'Journal d’audit',
    description: 'Toutes les actions sensibles de la période (NTÊMO et EMF), avec les valeurs avant et après chaque modification.',
  },
  {
    code: 'alertes',
    fichier: 'alertes-anti-blanchiment',
    titre: 'Alertes anti-blanchiment',
    description: 'Alertes levées par le moteur de détection, leur traitement et le motif de chaque classement sans suite.',
  },
  {
    code: 'declarations',
    fichier: 'declarations-soupcon',
    titre: 'Déclarations de soupçon',
    description: 'Déclarations rédigées par la conformité des EMF, avec la date de transmission et la référence ANIF.',
  },
  {
    code: 'reclamations',
    fichier: 'reclamations',
    titre: 'Réclamations',
    description: 'Réclamations reçues sur la période, leur escalade éventuelle à l’EMF et le respect du délai de 48 h.',
  },
];

/** Premier jour du mois en cours (AAAA-MM-01). */
const debutDuMois = (jour: string) => `${jour.slice(0, 8)}01`;
/** Minuit à Brazzaville (UTC+1, sans heure d'été). */
const minuitBrazzaville = (jour: string, decalageJours = 0) => {
  const d = new Date(`${jour}T00:00:00+01:00`);
  d.setUTCDate(d.getUTCDate() + decalageJours);
  return d;
};

function telecharger(contenu: string, nom: string) {
  const url = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Rapports de l'auditeur [ADM-06] : exports CSV sur une période, ouvrables dans Excel. */
export function RapportsAudit() {
  const [jour] = useState(aujourdhui);
  const [du, setDu] = useState(() => debutDuMois(jour));
  const [au, setAu] = useState(jour);
  const [enCours, setEnCours] = useState<CodeRapport | null>(null);
  const [resultats, setResultats] = useState<Partial<Record<CodeRapport, { etat: 'ok' | 'vide' | 'erreur'; texte: string }>>>({});

  const periodeValide = /^\d{4}-\d{2}-\d{2}$/.test(du) && /^\d{4}-\d{2}-\d{2}$/.test(au) && du <= au;

  const exporter = async (r: (typeof RAPPORTS)[number]) => {
    setEnCours(r.code);
    try {
      const { entetes, lignes } = await produireRapport(r.code, minuitBrazzaville(du), minuitBrazzaville(au, 1));
      telecharger(versCsv(entetes, lignes), nomFichier(r.fichier, du, au));
      await journaliserExportRapport(r.code, du, au, lignes.length).catch(console.error);
      setResultats((p) => ({
        ...p,
        [r.code]: lignes.length
          ? {
              etat: 'ok',
              texte: `${lignes.length} ligne${lignes.length > 1 ? 's' : ''} exportée${lignes.length > 1 ? 's' : ''}.`,
            }
          : {
              etat: 'vide',
              texte: 'Aucune donnée sur la période (fichier avec en-têtes seulement).',
            },
      }));
    } catch (e) {
      console.error(e);
      setResultats((p) => ({
        ...p,
        [r.code]: {
          etat: 'erreur',
          texte: 'Export impossible. Vérifiez vos droits ou votre connexion.',
        },
      }));
    } finally {
      setEnCours(null);
    }
  };

  return (
    <section>
      <h1>Rapports</h1>
      <p className="sous-titre">
        Exports au format CSV (séparateur « ; »), ouvrables directement dans Excel. Dates et heures de Brazzaville. Les fichiers contiennent des
        données personnelles : conservez-les dans un espace protégé.
      </p>

      <div className="pile">
        <div className="carte">
          <h2>Période</h2>
          <div className="grille-champs grille-periode">
            <Champ libelle="Du" type="date" valeur={du} max={au} onChange={setDu} />
            <Champ
              libelle="Au (inclus)"
              type="date"
              valeur={au}
              min={du}
              max={jour}
              onChange={setAu}
              erreur={periodeValide ? undefined : 'Période invalide.'}
            />
          </div>
        </div>

        <div className="grille-rapports">
          {RAPPORTS.map((r) => {
            const res = resultats[r.code];
            return (
              <div key={r.code} className="carte carte-rapport">
                <h2>{r.titre}</h2>
                <p className="doux">{r.description}</p>
                <div className="carte-rapport-pied">
                  <button type="button" className="btn btn-primaire" disabled={!periodeValide || enCours !== null} onClick={() => void exporter(r)}>
                    <UiIcon nom="download" taille={20} />
                    <span>{enCours === r.code ? 'Préparation…' : 'Télécharger (CSV)'}</span>
                  </button>
                  {res && (
                    <span
                      className={
                        {
                          ok: 'texte-ok',
                          vide: 'doux',
                          erreur: 'texte-alerte',
                        }[res.etat]
                      }
                      role="status"
                    >
                      {res.texte}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
