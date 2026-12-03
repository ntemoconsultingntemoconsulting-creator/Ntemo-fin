import { UiIcon } from './UiIcon';
import type { Page } from './usePagination';

/** Pages voisines de la page courante, avec la première et la dernière (0 = points de suspension). */
function numeros(page: number, pages: number): number[] {
  const n: number[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) n.push(i);
    else if (n[n.length - 1] !== 0) n.push(0);
  }
  return n;
}

export function Pagination({ page, pages, debut, fin, total, aller }: Omit<Page<unknown>, 'visibles'>) {
  if (total === 0) return null;
  return (
    <div className="pagination">
      <span>
        {debut}–{fin} sur <strong>{total}</strong> résultat{total > 1 ? 's' : ''}
      </span>
      {pages > 1 && (
        <nav aria-label="Pages">
          <button type="button" aria-label="Page précédente" disabled={page === 1} onClick={() => aller(page - 1)}>
            <UiIcon nom="chevron-left" taille={18} />
          </button>
          {numeros(page, pages).map((n, i) =>
            n === 0 ? (
              <span key={`s${i}`} aria-hidden="true">
                …
              </span>
            ) : (
              <button key={n} type="button" className={n === page ? 'actif' : ''} aria-label={`Page ${n}`} aria-current={n === page ? 'page' : undefined} onClick={() => aller(n)}>
                {n}
              </button>
            ),
          )}
          <button type="button" aria-label="Page suivante" disabled={page === pages} onClick={() => aller(page + 1)}>
            <UiIcon nom="chevron-right" taille={18} />
          </button>
        </nav>
      )}
    </div>
  );
}
