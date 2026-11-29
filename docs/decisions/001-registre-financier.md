# Décision 001 : le registre financier dans PostgreSQL

**Date :** 24/11/2026 · **Statut :** adoptée

## Contexte

NTÊMO Fin tient le **registre miroir** des comptes ouverts chez les EMF partenaires (cahier des charges, RG-01) : comptes d'épargne, coffres, comptes de groupe (tontines, collectes), comptes marchands MTN et Airtel, caisse des agents, produits. Chaque mouvement d'argent doit être :
- **équilibré** : comptabilité en partie double, Σ débits = Σ crédits ;
- **unique** : une opération ne peut pas être enregistrée deux fois (SFD-02) ;
- **confirmé** : aucun crédit sans confirmation de l'opérateur (RG-02, SFD-01) ;
- **non modifiable** : journal en ajout seul, conservé 10 ans (SFD-10) ;
- **sans découvert** : un client ne peut pas retirer plus que son solde, même avec deux demandes simultanées.

## Décision

1. **Le registre financier est tenu dans PostgreSQL** : Cloud SQL en production, dans la même région que Firestore (`africa-south1`). Ces garanties sont imposées par **la base elle-même** (contraintes, déclencheurs, verrous), pas seulement par le code. Un bogue applicatif ne peut pas produire une écriture déséquilibrée ou un double crédit.
2. **Firestore reste utilisé** pour le paramétrage, les EMF, le KYC, les contenus et le journal d'audit des actions du personnel.
3. **Seul le serveur écrit dans le registre** : Cloud Functions en TypeScript, avec le dossier `serveur/`. Le navigateur et l'application mobile passent par des fonctions authentifiées. Les rôles sont lus dans le jeton Firebase, comme pour Firestore.
4. **Le système comptable de l'EMF fait foi.** Le registre est un miroir, rapproché chaque jour (RG-04).

## Conséquences

- **Passage à l'offre Blaze obligatoire**, pour Cloud SQL et Cloud Functions. Coût indicatif de départ : une instance Cloud SQL d'entrée de gamme (environ 10 à 30 $ par mois), plus les fonctions, presque gratuites au volume du pilote.
- Deux bases à exploiter : des sauvegardes Cloud SQL (quotidiennes, avec restauration à un instant donné) à activer, en plus de celles de Firestore.
- **Les tests du registre tournent sur un vrai PostgreSQL local** (`serveur/`, `npm test`), sans toucher au projet en ligne.

## Options écartées

- **Tout dans Firestore** : pas de contrainte d'équilibre ni d'unicité garantie par la base, pas de jointures pour les rapprochements et les rapports COBAC. Il aurait fallu tout vérifier dans le code, sans filet.
- **Firebase Data Connect** (GraphQL sur Cloud SQL) : la même base, mais une logique métier serveur moins libre pour les flux complexes (callbacks des opérateurs, rapprochements). Il pourra servir plus tard pour des lectures simples.
