/**
 * Projets de documents légaux (docs/juridique) : les passages « [À COMPLÉTER : … ] » bloquent la
 * publication, dans l'administration comme dans les règles Firestore. Sans dépendance : testé à part.
 */
export const MARQUE_A_COMPLETER = '[À COMPLÉTER';

/** Nombre de passages encore à compléter dans un texte. */
export const passagesACompleter = (texte: string): number => texte.split(MARQUE_A_COMPLETER).length - 1;
