import type { Timestamp } from 'firebase/firestore';

const dateHeure = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'Africa/Brazzaville',
});

/** Date et heure de Brazzaville, quel que soit le fuseau du poste. */
export function formaterDateHeure(t: Timestamp | null | undefined): string {
  return t ? dateHeure.format(t.toDate()) : '—';
}

const fcfa = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

/** Montant entier en FCFA : 1 250 000 FCFA. */
export function formaterFcfa(montant: number): string {
  return `${fcfa.format(montant)} FCFA`;
}

export function idCourt(id: string): string {
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
/** 1 250 000 → « 1,3 M » ; 45 000 → « 45 k » (graduations des graphiques). */
export const formatCompact = (n: number) => compact.format(n);
