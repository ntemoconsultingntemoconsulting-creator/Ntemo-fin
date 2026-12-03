import { useId, useState } from 'react';
import { echelleRonde } from '../services/tableauDeBord';

/**
 * Graphiques en HTML/CSS (pas de bibliothèque). Colonnes et Barres portent une série, Lignes une ou deux :
 * barres fines (≤ 24 px) à bout arrondi partant d'une ligne de base, couleur unique validée
 * (--serie-1, clair et sombre), valeurs affichées seulement là où elles aident, détail au survol
 * et au clavier, et un tableau équivalent pour l'accessibilité.
 */

export interface Point {
  libelle: string;
  valeur: number;
  /** Texte du détail (survol, clavier), ex. « Semaine du 23/11 : 4 inscriptions ». */
  detail: string;
}

function Tableau({ titre, points, entete }: { titre: string; points: Point[]; entete: [string, string] }) {
  return (
    <details className="graphique-tableau">
      <summary>
          Voir les données<span className="sr-only"> : {titre}</span>
        </summary>
      <table className="tableau tableau-compact">
        <thead>
          <tr>
            <th>{entete[0]}</th>
            <th>{entete[1]}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.libelle}>
              <td>{p.libelle}</td>
              <td>{p.valeur.toLocaleString('fr-FR')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Colonnes verticales (évolution dans le temps). Étiquettes de valeur : la dernière et la plus haute. */
export function Colonnes({
  titre,
  points,
  entete,
  labelTous = 2,
  format = (n) => n.toLocaleString('fr-FR'),
}: {
  titre: string;
  points: Point[];
  entete: [string, string];
  labelTous?: number;
  /** Format des graduations et des étiquettes (ex. montants abrégés « 1,2 M »). */
  format?: (n: number) => string;
}) {
  const id = useId();
  const [actif, setActif] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.valeur));
  const iMax = points.findIndex((p) => p.valeur === max);
  const echelle = echelleRonde(max);
  const graduations = echelle >= 2 ? [echelle, echelle / 2, 0] : [echelle, 0];

  return (
    <figure className="graphique" aria-labelledby={`${id}-titre`}>
      <figcaption id={`${id}-titre`} className="graphique-titre">
        {titre}
      </figcaption>
      <div className="colonnes" role="list">
        <div className="colonnes-grille" aria-hidden="true">
          {graduations.map((g, i) => (
            <span key={i}>{format(g)}</span>
          ))}
        </div>
        {points.map((p, i) => {
          const montrer = i === points.length - 1 || (i === iMax && p.valeur > 0);
          return (
            <div
              key={p.libelle}
              className={`colonne ${actif === i ? 'active' : ''}`}
              role="listitem"
              tabIndex={0}
              aria-label={p.detail}
              onMouseEnter={() => setActif(i)}
              onMouseLeave={() => setActif(null)}
              onFocus={() => setActif(i)}
              onBlur={() => setActif(null)}
            >
              <div className="colonne-zone">
                <div className="colonne-barre" style={{ height: `${(p.valeur / echelle) * 100}%` }}>
                  {montrer && <span className="colonne-valeur">{format(p.valeur)}</span>}
                </div>
                {actif === i && (
                  <div className="infobulle" role="tooltip">
                    {p.detail}
                  </div>
                )}
              </div>
              <span className="colonne-libelle" aria-hidden="true">
                {i % labelTous === (points.length - 1) % labelTous ? p.libelle : ''}
              </span>
            </div>
          );
        })}
      </div>
      <Tableau titre={titre} points={points} entete={entete} />
    </figure>
  );
}

/** Barres horizontales (répartition). Valeur et part au bout de chaque barre. */
export function Barres({
  titre,
  points,
  entete,
  format = (n) => n.toLocaleString('fr-FR'),
}: {
  titre: string;
  points: Point[];
  entete: [string, string];
  format?: (n: number) => string;
}) {
  const id = useId();
  const max = Math.max(1, ...points.map((p) => p.valeur));
  const total = points.reduce((s, p) => s + p.valeur, 0);

  return (
    <figure className="graphique" aria-labelledby={`${id}-titre`}>
      <figcaption id={`${id}-titre`} className="graphique-titre">
        {titre}
      </figcaption>
      <div className="barres" role="list">
        {points.map((p) => (
          <div key={p.libelle} className="barre-ligne" role="listitem" tabIndex={0} aria-label={p.detail} title={p.detail}>
            <span className="barre-libelle">{p.libelle}</span>
            <div className="barre-piste">
              <div className="barre" style={{ width: `${(p.valeur / max) * 100}%` }} />
              <span className="barre-valeur">
                {format(p.valeur)}
                {total > 0 && <span className="doux"> · {Math.round((p.valeur / total) * 100)} %</span>}
              </span>
            </div>
          </div>
        ))}
      </div>
      <Tableau titre={titre} points={points} entete={entete} />
    </figure>
  );
}

export interface PointLignes {
  libelle: string;
  /** Période en toutes lettres, en tête du détail. */
  titre: string;
  /** Une valeur par série, dans l'ordre de `series`. */
  valeurs: number[];
}

/** Courbes (évolution, une ou deux séries sur le même axe). Le survol ou le clavier donne toutes les valeurs de la période. */
export function Lignes({
  titre,
  series,
  points,
  entete,
  labelTous = 1,
  format = (n) => n.toLocaleString('fr-FR'),
  formatDetail = format,
}: {
  titre: string;
  series: [string] | [string, string];
  points: PointLignes[];
  /** Nom de la colonne des périodes dans le tableau de données. */
  entete: string;
  labelTous?: number;
  format?: (n: number) => string;
  formatDetail?: (n: number) => string;
}) {
  const id = useId();
  const [actif, setActif] = useState<number | null>(null);
  const echelle = echelleRonde(Math.max(1, ...points.flatMap((p) => p.valeurs)));
  const graduations = echelle >= 2 ? [echelle, echelle / 2, 0] : [echelle, 0];
  const x = (i: number) => ((i + 0.5) / points.length) * 100;
  const y = (v: number) => 100 - (v / echelle) * 100;
  const dernier = points.length - 1;

  return (
    <figure className="graphique" aria-labelledby={`${id}-titre`}>
      <figcaption id={`${id}-titre`} className="graphique-titre">
        {titre}
      </figcaption>
      {series.length > 1 && (
        <ul className="legende-lignes">
          {series.map((nom, s) => (
            <li key={nom}>
              <span className={`trait-serie serie-${s + 1}`} aria-hidden="true" />
              {nom}
            </li>
          ))}
        </ul>
      )}
      <div className="colonnes lignes" role="list">
        <div className="colonnes-grille" aria-hidden="true">
          {graduations.map((g) => (
            <span key={g}>{format(g)}</span>
          ))}
        </div>
        <svg className="lignes-trace" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {series.length === 1 && (
            <polygon className="lignes-aire" points={`${x(0)},100 ${points.map((p, i) => `${x(i)},${y(p.valeurs[0])}`).join(' ')} ${x(dernier)},100`} />
          )}
          {series.map((nom, s) => (
            <polyline key={nom} className={`ligne-serie serie-${s + 1}`} points={points.map((p, i) => `${x(i)},${y(p.valeurs[s])}`).join(' ')} />
          ))}
        </svg>
        {points.map((p, i) => (
          <div
            key={p.libelle}
            className={`colonne ${actif === i ? 'active' : ''}`}
            role="listitem"
            tabIndex={0}
            aria-label={`${p.titre} : ${series.map((nom, s) => `${nom} ${formatDetail(p.valeurs[s])}`).join(', ')}`}
            onMouseEnter={() => setActif(i)}
            onMouseLeave={() => setActif(null)}
            onFocus={() => setActif(i)}
            onBlur={() => setActif(null)}
          >
            <div className="colonne-zone">
              {(actif === i || i === dernier) &&
                series.map((nom, s) => <span key={nom} className={`ligne-point serie-${s + 1}`} style={{ top: `${y(p.valeurs[s])}%` }} />)}
              {series.length === 1 && i === dernier && actif === null && (
                <span className="colonne-valeur" style={{ bottom: `calc(${100 - y(p.valeurs[0])}% + 6px)` }}>
                  {format(p.valeurs[0])}
                </span>
              )}
              {actif === i && (
                <div className={`infobulle infobulle-lignes ${i >= points.length / 2 ? 'a-gauche' : ''}`} role="tooltip">
                  <span>{p.titre}</span>
                  {series.map((nom, s) => (
                    <span key={nom}>
                      <span className={`trait-serie serie-${s + 1}`} aria-hidden="true" />
                      <strong>{formatDetail(p.valeurs[s])}</strong> {nom}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <span className="colonne-libelle" aria-hidden="true">
              {i % labelTous === dernier % labelTous ? p.libelle : ''}
            </span>
          </div>
        ))}
      </div>
      <details className="graphique-tableau">
        <summary>
          Voir les données<span className="sr-only"> : {titre}</span>
        </summary>
        <table className="tableau tableau-compact">
          <thead>
            <tr>
              <th>{entete}</th>
              {series.map((nom) => (
                <th key={nom}>{nom}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.libelle}>
                <td>{p.libelle}</td>
                {series.map((nom, s) => (
                  <td key={nom}>{formatDetail(p.valeurs[s])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
