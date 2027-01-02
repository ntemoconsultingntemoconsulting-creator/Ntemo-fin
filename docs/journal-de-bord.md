# NTÊMO Fin : journal de bord du développement

Ce document explique, étape par étape, **ce qui a été construit, pourquoi, et comment le vérifier**. Il sert à présenter l'avancement à l'équipe, à la direction ou à un EMF partenaire.

Le plan général (12 étapes pour l'interface web) se trouve dans [analyse-modele-donnees.md](analyse-modele-donnees.md), § 10.

---

## Vue d'ensemble

| Étape | Contenu | État |
|---|---|---|
| 1 | Socle : connexion du personnel, rôles, espaces, gestion des comptes depuis le web, journal d'audit | ✅ Terminée (second facteur à la connexion à venir avec Identity Platform) |
| 2 | EMF partenaires : fiche, paramètres, plafonds KYC, frais, agences, comptes, convention | ✅ Terminée |
| 3 | Offres et commissions, TVA, documents légaux, FAQ, annonces | ✅ Terminée |
| 4 | Clients et KYC dans le portail EMF (avec ouverture automatique du compte dans le registre) | ✅ Terminée |
| 5 | Registre financier (cœur PostgreSQL, Cloud Functions, comptes, supervision, accès auditeur, dépôts au guichet, confirmations signées des opérateurs) | 🟡 En ligne depuis le 04/12/2026 (serveur, registre Cloud SQL, site web) ; restent les secrets des opérateurs |
| 6 | Tontines et collectes : moteur, supervision EMF, litiges | ✅ Terminée (lecture ; création depuis l'application mobile) |
| 7 | Validations à deux personnes dans le portail EMF (et exécution automatique au registre) | ✅ Terminée |
| 8 | Réclamations : support NTÊMO et escalade à l'EMF | ✅ Terminée |
| 9 | Rapprochement quotidien et trésorerie des EMF (portail EMF, vue NTÊMO et audit) | ✅ Terminée |
| 10 | Conformité anti-blanchiment : détection serveur, alertes, déclarations | ✅ Terminée |
| 11 | Commissions et facturation des EMF (relevés, factures TVA, paiements, avoirs) | ✅ Terminée (envoi par e-mail à venir) |
| 12 | Tableaux de bord (NTÊMO, EMF, Audit), rapports CSV journalisés, ambassadeurs | ✅ Terminée |

---

## Étape 1 : le socle (24/11/2026)

### Ce qu'on a fait

Une **application web d'administration** avec une page de connexion et **trois espaces séparés** :

| Espace | Adresse | Pour qui |
|---|---|---|
| Administration NTÊMO | `/admin` | Super administrateur, administrateurs, support, commerciaux NTÊMO |
| Portail EMF | `/emf` | Gestionnaires, valideurs et responsables conformité des EMF |
| Audit | `/audit` | Auditeurs (lecture seule) |

Chaque personne ne voit que les menus correspondant à son rôle. Les modules pas encore construits indiquent à quelle étape du plan ils arriveront.

Deux écrans sont déjà utilisables par le super administrateur :
- **Personnel et rôles** : la liste des comptes, avec recherche et filtres ;
- **Journal d'audit** : l'historique de toutes les actions sensibles, avec la valeur « avant » et « après ».

### Pourquoi c'est construit ainsi

- **Les droits ne peuvent pas être falsifiés depuis le navigateur.** Le rôle d'une personne est inscrit dans son jeton de connexion par le serveur (les « custom claims » de Firebase). Quelqu'un qui modifierait la page dans son navigateur ne pourrait pas s'attribuer plus de droits.
- **Cloisonnement des EMF (RG-10).** Un membre du personnel d'un EMF est rattaché à cet EMF dans son jeton, et ne peut pas voir les données d'un autre EMF.
- **Tout est interdit par défaut.** Les règles de sécurité de la base refusent tout accès qui n'est pas explicitement autorisé.

### Comment on attribue un rôle

Pour l'instant, avec un outil en ligne de commande, lancé depuis un poste de confiance :
```bash
node admin-tools/definir-role.mjs --projet <ID_PROJET> --email <email> --roles GESTIONNAIRE_EMF --emf <code_emf> --prenoms … --nom …
```
L'outil crée le compte si besoin, pose les rôles, inscrit l'action au journal d'audit et envoie un lien pour choisir le mot de passe. L'écran web équivalent viendra avec les Cloud Functions (offre Blaze).

### Ce qui reste pour clore l'étape 1

- **Gestion depuis l'écran web** *(ajoutée ensuite via Cloud Functions)* : dans **Administration NTÊMO > Personnel et rôles**, le super administrateur crée les comptes (avec lien d'initialisation du mot de passe), modifie les fiches/rôles (cloisonnement strict NTÊMO / EMF / Auditeur), désactive et réactive les accès avec révocation immédiate des jetons et écriture automatique au journal d'audit.
- **Second facteur** à la connexion du personnel (nécessite Identity Platform).

---

## Étape 2, partie 1 : les EMF partenaires (24/11/2026)

### Ce qu'on a fait

Dans **Administration NTÊMO > EMF partenaires** :

1. **La liste des EMF**, avec recherche par nom, sigle, ville ou numéro d'agrément.
2. **La création d'un EMF** : raison sociale, sigle, numéro d'agrément COBAC (obligatoire), coordonnées, statut du partenariat. Le **code** de l'EMF (par exemple `mucodec-bacongo`) est proposé automatiquement à partir du sigle. Il devient définitif : c'est lui qui rattache le personnel de l'EMF à son établissement.
3. **La fiche d'un EMF**, organisée en onglets :
   - **Fiche** : modifier les informations et le statut (*En intégration*, *Actif*, *Suspendu*, *Résilié*). Un EMF ne se supprime jamais : on le résilie, pour garder l'historique.
   - **Paramètres** :
     - le **seuil de double validation** des retraits (EMF-11) ;
     - le **délai et les frais de retrait anticipé** d'un coffre (RG-08) ;
     - l'**heure de clôture de la journée** (RG-04).
   - **Plafonds KYC** : pour chacun des 3 niveaux de vérification d'identité, le solde maximum, les montants maximums par opération, les cumuls par jour et par mois, et le nombre d'opérations par jour (KYC-04, RG-03). Ces plafonds sont **fixés par l'EMF**, pas par NTÊMO.

### Qui peut faire quoi

| Rôle | EMF partenaires |
|---|---|
| Super administrateur, administrateur NTÊMO | Créer, modifier |
| Support, commercial NTÊMO, auditeur | Consulter uniquement |
| Personnel d'un EMF | Lire **son** EMF uniquement, rien d'autre |

### La garantie principale : pas de modification sans trace

Chaque modification d'un EMF est enregistrée **en un seul bloc avec son entrée dans le journal d'audit** : soit les deux sont enregistrés, soit aucun. Les règles de la base **refusent** toute modification :
- qui n'est pas accompagnée de son entrée de journal ;
- dont l'entrée de journal concerne un autre EMF ;
- dont l'entrée est signée au nom de quelqu'un d'autre ;
- dont l'entrée est antidatée : l'heure est imposée par le serveur.

Personne, pas même le super administrateur, ne peut modifier ou supprimer une entrée du journal.

### Comment c'est vérifié

1. **21 tests automatiques des règles de sécurité** (dossier `tests-regles/`). Ils vérifient par exemple :
   - qu'un gestionnaire EMF ne peut pas lire un autre EMF ;
   - qu'on ne peut pas écraser un EMF existant ;
   - qu'un montant décimal est refusé ;
   - qu'un cumul journalier supérieur au cumul mensuel est refusé.
2. **Un parcours complet dans un vrai navigateur**, sur une copie locale de Firebase :
   - création d'un EMF ;
   - saisie des plafonds des 3 niveaux ;
   - modification des paramètres, puis passage au statut « Actif » ;
   - contrôle du journal ;
   - tentative de doublon (refusée avec un message clair) ;
   - consultation par le support (lecture seule) et refus d'accès pour un gestionnaire EMF ;
   - affichage sur téléphone.

   Le parcours s'est terminé sans aucune erreur.

---

## Étape 2, partie 2 : le référentiel de l'EMF (24/11/2026)

### Ce qu'on a fait

Quatre nouveaux onglets dans la fiche d'un EMF.

**Frais (CPT-04).** La grille des frais affichés au client avant chaque opération : dépôt et retrait mobile money, dépôt en espèces, transfert.
- Chaque ligne couvre une **tranche de montant**. Exemple : 100 FCFA fixes jusqu'à 10 000 FCFA, puis 1,5 % au-delà, avec un minimum de 200 et un maximum de 5 000 FCFA.
- Une ligne peut viser **un opérateur** (MTN ou Airtel) ou **tous les opérateurs**. La ligne propre à un opérateur l'emporte.
- Chaque ligne indique **qui paie les frais** : le client, NTÊMO ou l'EMF. Cela répond au point « à trancher » de la présentation (diapo 16) : la réponse devient un simple réglage, modifiable pendant le pilote.
- Un **simulateur** calcule les frais d'une opération donnée. Il sert à valider la grille avec l'EMF.
- L'écran **signale les problèmes** : deux tranches qui se chevauchent, ou une opération sans frais définis. Une opération sans frais définis sera refusée, puisqu'on ne pourrait pas annoncer ses frais à l'avance.

**Agences.** Les agences de l'EMF. Elles serviront au rattachement des agents collecteurs (lot 2) et au retrait de l'épargne en agence si la plateforme s'arrête (§ 7.5). Une agence ne se supprime pas : on la ferme.

**Comptes.**
- Les **comptes marchands** MTN MoMo et Airtel Money, ouverts **au nom de l'EMF**. On y règle deux seuils :
  - en dessous du **seuil bas**, une alerte de réapprovisionnement se déclenche ;
  - au-dessus du **seuil haut**, l'excédent remonte chaque matin vers la banque (SFD-07).
- Les **comptes bancaires** de l'EMF.

**Les clés d'accès aux API ne sont jamais saisies** (SFD-03). Seule la *référence* du secret dans le coffre-fort est enregistrée, et l'écran refuse tout ce qui ressemble à une clé.

**Convention.**
- La convention NTÊMO–EMF : période, **part des commissions** qui revient à NTÊMO (le reste va à l'EMF, FAC-04) et **licence** facturée à l'EMF (forfait, prix par client ou les deux, FAC-05).
- L'écran affiche la **convention en vigueur** avec une barre de partage.
- Il **alerte** si aucune convention n'est signée, ou si deux conventions signées se chevauchent : le partage des commissions doit être sans ambiguïté.

### Les principes, identiques à la partie 1

- **Pas de modification sans trace** : chaque ajout ou modification est écrit avec son entrée dans le journal d'audit, et la base refuse le reste.
- **Rien ne se supprime** : on désactive, on ferme ou on résilie, pour que l'historique reste lisible par un auditeur.
- **Les droits** : l'admin NTÊMO modifie ; le support, les commerciaux et les auditeurs consultent ; le personnel d'un EMF ne lit que son propre référentiel.

### Comment c'est vérifié

1. **29 tests des règles de sécurité** (21 + 8 nouveaux). Ils vérifient par exemple :
   - qu'un taux de frais supérieur à 100 % est refusé ;
   - qu'un compte marchand avec des seuils inversés est refusé ;
   - qu'une convention dont la fin précède le début est refusée ;
   - qu'aucune suppression n'est possible.
2. **9 tests du calcul des frais** (`cd web && npm test`) : bornes de tranche, arrondi au franc, minimum et maximum, priorité de l'opérateur, refus quand aucune règle ne s'applique.
3. **Un parcours complet dans le navigateur.**
   - Frais : 3 lignes saisies, puis le simulateur vérifié sur 5 montants (5 000 → 100 ; 10 001 → 200, minimum appliqué ; 25 000 → 375 ; 1 000 000 → 5 000, maximum appliqué).
   - Agences : ajout et fermeture.
   - Comptes : un compte marchand d'abord refusé (clé secrète saisie, seuils inversés), puis accepté ; ajout d'un compte bancaire.
   - Convention : convention signée à 60 / 40.
   - Contrôles : journal d'audit, lecture seule pour le support, affichage sur téléphone.

   Aucune erreur. Le parcours de la partie 1 a aussi été rejoué sans régression.

### Points à valider avec l'EMF

- Les **montants de la grille de frais** et **qui les paie**.
- Les **seuils de liquidité** des comptes marchands.
- La **part des commissions** et la **licence** de la convention.
- Si les frais d'un retrait sont **déduits du montant** ou **ajoutés** à celui-ci : ce n'est pas encore décidé, et le simulateur ne le suppose pas.

---

## Étape 3 : offres, commissions et contenus (24/11/2026)

### Ce qu'on a fait

**Offres et commissions** (menu du même nom) :

1. **Offres d'abonnement (FAC-01).**
   - Un bouton crée les 4 offres de la présentation (diapo 15) : Gratuit, Standard, Premium, Communautés.
   - Chaque offre a un prix **hors taxes**, et le prix TTC est calculé automatiquement : 1 000 FCFA HT = 1 189 FCFA TTC.
   - Ce que chaque offre autorise est décrit par des **droits** : nombre de coffres, nombre de tontines qu'on peut créer, rappels automatiques, relevés, statistiques, support prioritaire, fonctions Communautés. Ce sont des **réglages**, modifiables pendant le pilote sans redéveloppement.
   - Un tableau compare les offres.
2. **Commissions (RG-05).**
   - Un bouton crée les règles de la présentation : **1 % sur chaque tour de tontine versé** et **1 % sur chaque retrait de collecte**.
   - On peut ajouter une règle **propre à un EMF**, qui remplace la règle générale pour cet EMF. On peut aussi dater une règle (date d'effet, date de fin) pour préparer un changement de taux.
   - Un simulateur montre la commission et ce que reçoit le bénéficiaire.
3. **TVA.** Le taux de 18,9 % (18 % + centimes additionnels), utilisé pour les prix TTC et, plus tard, pour les factures (FAC-06).

**FAQ et documents légaux** (menu du même nom) :

1. **Documents légaux versionnés** : conditions générales, politique de confidentialité, règlement type des tontines, règlement des collectes (KYC-08, TON-09).
   - On rédige un **brouillon**, puis on le **publie** à une date d'effet, après une confirmation explicite.
   - **Une version publiée est figée.** Personne ne peut plus la modifier, pas même un administrateur : la base le refuse. Pour changer un texte, on crée une nouvelle version, préremplie avec la précédente. À sa publication, l'ancienne est **archivée automatiquement, dans la même opération**. Il n'y a donc jamais deux versions en vigueur.
   - **Pourquoi c'est important :** chaque client accepte une version précise des conditions. En cas de litige, il faut pouvoir produire exactement le texte qu'il a accepté.
2. **FAQ (SUP-01).** Questions classées par catégorie, avec un ordre d'affichage et une langue (français ; lingala et kituba prévus). Seules les questions publiées sont visibles.
3. **Annonces.** Messages courts (maintenance, nouveauté), avec une période d'affichage et un public : tous, clients ou personnel des EMF.

### Qui voit quoi

- **Visiteurs non connectés** (futurs clients) : les offres actives, la FAQ publiée et les versions publiées des documents légaux. Un client doit pouvoir lire les conditions *avant* de s'inscrire.
- **Personnel NTÊMO et auditeurs** : tout, y compris les brouillons.
- **Modifications** : super administrateur et administrateurs NTÊMO, toujours avec une entrée dans le journal d'audit.

### Comment c'est vérifié

1. **38 tests des règles de sécurité** (9 nouveaux). Ils vérifient en particulier :
   - qu'une version publiée ne peut être ni modifiée, ni repassée en brouillon, ni archivée avec un texte différent ;
   - qu'un document ne peut pas être créé directement à l'état « publié » ;
   - qu'un visiteur ne voit ni les brouillons ni les offres inactives.
2. **17 tests de calcul** (8 nouveaux) :
   - choix de la règle de commission (règle propre à l'EMF ou règle générale, dates d'effet) ;
   - arrondi au franc ;
   - partage NTÊMO / EMF sans perte d'un franc ;
   - prix TTC.
3. **Un parcours complet dans le navigateur** :
   - offres : création des 4 offres, puis modification du Standard ;
   - commissions : 1 % général, 0,8 % pour un EMF, un taux de 150 % refusé ;
   - TVA enregistrée ;
   - CGU : publication de la v1, puis de la v2, avec vérification que la v1 archivée garde exactement son texte ;
   - FAQ et annonce ;
   - contrôles : journal d'audit, lecture seule pour le support, affichage sur téléphone.

   Aucune erreur. Les parcours des étapes 1 et 2 ont été rejoués sans régression.

### Décisions à prendre (pendant le pilote)

- **Les prix de 1 000 et 2 000 FCFA sont-ils hors taxes ou TTC ?** Ils ont été saisis hors taxes (1 189 et 2 378 FCFA TTC). S'ils doivent être TTC, il suffit de saisir 841 et 1 682 FCFA HT. La présentation (diapo 17) montre que ce choix change le seuil de rentabilité : environ 4 800 ou 5 700 abonnés.
- **Les limites de coffres et de tontines** des offres Gratuit (3 coffres) et Standard (10 coffres, 3 tontines) sont des **propositions** : la présentation dit seulement que Premium est « illimité ».
- **Le prix de l'offre Communautés** (« forfait à tester ») : l'offre est inactive tant qu'il n'est pas fixé.
- **Le taux de TVA** et son application aux abonnements, à confirmer avec le fiscaliste.
- **Le texte des documents légaux**, à faire rédiger par le juriste avant la première publication.

---

## Étape 4 : clients et KYC dans le portail EMF (24/11/2026)

### Ce qu'on a fait

Dans **Portail EMF > Clients et KYC** :

1. **La file des dossiers à traiter.** Les dossiers d'identité soumis par les clients de l'EMF, **du plus ancien au plus récent** (premier arrivé, premier servi), avec le délai d'attente.
2. **L'examen d'un dossier**, sur un seul écran :
   - les **documents** (recto, verso de la pièce, selfie), agrandissables ;
   - la **comparaison** entre ce que le client a déclaré (nom, date de naissance, adresse…) et la pièce présentée ;
   - les **contrôles automatiques** : âge (le client doit être majeur), validité de la pièce (expirée, ou expirant dans moins de 30 jours), documents manquants ;
   - **ce que le niveau demandé autorisera** (plafonds fixés à l'étape 2) ;
   - la **décision** : valider, demander un complément ou refuser.
3. **La validation** exige de cocher trois vérifications humaines : pièce lisible et non modifiée, identité concordante, selfie correspondant. Elle est **impossible** si le client est mineur, si la pièce est expirée ou s'il manque un document.
   - À la première validation, le gestionnaire saisit le **numéro du compte d'épargne** ouvert dans le système de l'EMF (KYC-07). Ce numéro ne pourra plus être modifié.
4. **Le refus et la demande de complément** exigent un **motif**, choisi dans une liste et éventuellement précisé. Il sera montré au client dans l'application.
5. **La liste des clients** et leur **fiche** : identité, compte d'épargne, historique des dossiers.

### Les garanties à expliquer

- **C'est l'EMF qui décide.** Seuls le gestionnaire et le responsable conformité de l'EMF du client peuvent décider. La **vérification renforcée (niveau 3)** est réservée au **responsable conformité**.
- **Le niveau d'un client ne peut monter que par un dossier validé.** La base refuse toute hausse de niveau qui n'est pas accompagnée, dans la même opération, de la validation du dossier correspondant, pour ce client et pour ce niveau.
- **Une décision est définitive.** Un dossier validé ou refusé ne se rouvre pas : le client soumet un nouveau dossier. L'historique reste intact.
- **Minimisation des données (loi n° 29-2019).** Les dossiers et les pièces d'identité ne sont visibles que par l'EMF du client, les auditeurs et le client lui-même. **Le personnel NTÊMO n'y a pas accès**, pas même le super administrateur : il n'en a pas besoin.
- **Cloisonnement entre EMF.** Un EMF ne voit ni les clients ni les dossiers d'un autre EMF, même en tapant directement leur adresse.
- **Les fichiers déposés** par le client ne peuvent être ni remplacés ni supprimés, et seules des photos (JPEG, PNG, WebP, HEIC) de 5 Mo maximum sont acceptées. Le SVG est refusé, car il peut contenir du code.
- Chaque décision est inscrite au **journal d'audit**, rattachée à l'EMF.

### Comment c'est vérifié

1. **52 tests des règles de sécurité** (14 nouveaux, dont 2 sur les fichiers). Ils vérifient en particulier :
   - qu'on ne peut pas tricher sur le niveau ;
   - que le niveau 3 est réservé à la conformité ;
   - qu'un refus sans motif est rejeté ;
   - qu'on ne peut pas revenir sur une décision ;
   - qu'un autre EMF n'a aucun accès ;
   - que le personnel NTÊMO ne voit pas les dossiers.
2. **22 tests de calcul** (5 nouveaux) : âge, validité de la pièce, délai d'attente, comparaison de noms, blocages.
3. **Un parcours complet dans le navigateur**, avec des clients et de fausses pièces « SPÉCIMEN » :
   - Jean est validé et son compte ouvert ;
   - Grâce est refusée (pièce expirée détectée) ;
   - Mireille reçoit une demande de complément (mineure détectée) ;
   - Paul, au niveau 3, est inaccessible au gestionnaire puis validé par la conformité ;
   - contrôles : l'autre EMF ne voit que son propre client, le super administrateur NTÊMO n'a pas accès, le journal d'audit est à jour, l'affichage sur téléphone fonctionne.

   Les parcours des étapes 1 à 3 ont été rejoués sans régression.

### À savoir pour la mise en ligne

- **Les pièces d'identité nécessitent Firebase Storage, donc l'offre Blaze.** Depuis fin 2024, Google n'ouvre plus Storage aux nouveaux projets sur l'offre gratuite. En local, l'émulateur suffit.
- **Les règles Storage et les index** doivent être publiés en plus des règles Firestore (voir plus bas).
- **Les clients et leurs dossiers seront créés par l'application mobile.** En attendant, un script remplit l'émulateur : `node admin-tools/seed-clients-emulateur.mjs`.
- **L'ouverture du compte est manuelle** : le gestionnaire saisit le numéro. Elle deviendra automatique quand la plateforme sera connectée au système comptable de l'EMF.
- **À faire valider par l'EMF** : la liste des motifs de refus et de complément, et les trois vérifications à cocher.

---

## Étape 5, partie 1 : le cœur du registre financier (24/11/2026)

### La décision

L'argent des clients est enregistré dans **PostgreSQL**, pas dans Firestore. La décision et ses raisons sont détaillées dans [decisions/001-registre-financier.md](decisions/001-registre-financier.md). En une phrase : dans PostgreSQL, **c'est la base elle-même qui refuse** une écriture fausse, et pas seulement le code. Même un bogue ne peut pas corrompre les comptes.

### Ce qu'on a construit

Le dossier `serveur/` contient :
- **le schéma du registre** (`sql/001_registre.sql`) : comptes, opérations, mouvements prévus, écritures, confirmations des opérateurs ;
- **les opérations métier** (`src/registre.ts`) : dépôt et retrait mobile money, alimentation d'un coffre, traitement des confirmations de MTN et Airtel, relevé de compte, contrôle d'intégrité.

**Comment se passe un dépôt :**
1. Le client demande un dépôt. Une opération est créée, avec ce qu'elle écrira si elle réussit, puis elle est mise **en attente de l'opérateur**. **Rien n'est crédité.**
2. MTN ou Airtel envoie une confirmation signée. Si la signature, l'opérateur et le montant sont corrects, les écritures sont passées et le client est crédité (moins les frais, qui vont aux produits de l'EMF).

**Comment se passe un retrait :**
1. Le montant et les frais sont **réservés immédiatement** : ils quittent le compte du client vers un compte d'attente. Le client ne peut donc pas dépenser deux fois le même argent pendant que l'opérateur traite le paiement.
2. À la confirmation, l'attente est soldée vers le compte marchand. En cas d'échec, l'argent **revient au client**.

### Les garanties, imposées par la base

| Garantie | Ce qui se passe si on essaie de l'enfreindre |
|---|---|
| Partie double : Σ débits = Σ crédits | La transaction entière est annulée |
| Aucun crédit sans confirmation (RG-02) | Écriture refusée sur une opération non réussie ; dépôt mobile money refusé sans référence de l'opérateur |
| Une opération enregistrée une seule fois (SFD-02) | Une demande rejouée renvoie l'opération existante ; la même référence pour une autre opération est refusée |
| Une confirmation traitée une seule fois | Dix confirmations identiques simultanées donnent **un seul** crédit |
| Fausse confirmation | Signature invalide : sans effet, et elle ne peut pas bloquer la vraie confirmation qui arrive après |
| Pas de découvert | Cinq retraits simultanés de 30 000 sur 100 000 : trois passent, deux sont refusés, le solde reste à 10 000 |
| Écritures non modifiables (SFD-10) | Modification, suppression, vidage de table : refusés |
| Solde modifiable uniquement par des écritures | Une modification directe du solde est refusée |
| Opération terminée figée | Pas de retour en arrière, pas de changement de montant |
| Cloisonnement des EMF | Aucun mouvement vers le compte d'un autre EMF |

L'argent des clients et des groupes ne peut jamais être négatif. Les comptes marchands, eux, reflètent des comptes réels chez MTN ou Airtel : s'ils deviennent négatifs, c'est une confirmation en retard, signalée au rapprochement (étape 9), et non une dépense impossible.

### Comment c'est vérifié

**20 tests** (`cd serveur && npm test`) sur un **vrai PostgreSQL** démarré pour l'occasion puis détruit. Certains tests **attaquent la base directement en SQL**, sans passer par le code : écritures déséquilibrées, crédit sans confirmation, modification d'une écriture, solde changé à la main. Tout est refusé.

**Deux problèmes trouvés et corrigés pendant les tests :**
- **Une faille logique** : une fausse confirmation envoyée en premier aurait pu bloquer la vraie. Seules les confirmations à la signature valide comptent désormais.
- **Des interblocages** entre retraits simultanés : des retraits légitimes étaient refusés à tort, sans perte d'argent. Le verrou a été corrigé, et une reprise automatique a été ajoutée.

### Ce qui reste pour l'étape 5

1. **Passer à l'offre Blaze**, puis créer l'instance **Cloud SQL** (PostgreSQL, région `africa-south1`, sauvegardes activées).
2. **Les Cloud Functions** qui exposent le registre au portail et à l'application, avec un contrôle des rôles, et qui reçoivent les confirmations de MTN et Airtel avec **vérification de leur signature**.
3. **Les écrans** « Comptes et opérations » du portail EMF et « Supervision des opérations » de l'administration.
4. **L'ouverture automatique** du compte dans le registre à la validation du KYC.
5. **Les environnements de test (sandbox)** de MTN MoMo et Airtel Money, ouverts au nom de l'EMF.

---

## Étape 8 : les réclamations (29/11/2026)

Nous avons avancé sur l'étape 8 avant la fin de l'étape 5 : elle ne dépend pas du registre financier, dont la mise en ligne attend le passage à l'offre Blaze.

### Ce qu'on a fait

**Côté support NTÊMO** (Administration > Réclamations) :
1. **Le tableau de bord** : réclamations en cours, en retard (plus de 48 h), escaladées aux EMF, **part traitée sous 48 h** et **délai moyen**. Ce sont les indicateurs du cahier des charges (§ 1.3).
2. **La liste**, triée par priorité puis par ancienneté. Elle propose des filtres (à traiter, les miennes, en retard, escaladées, terminées) et une recherche par numéro, client, téléphone ou objet.
3. **L'enregistrement d'une réclamation** reçue par téléphone, WhatsApp, en agence ou par e-mail. Le client est retrouvé par son nom ou son téléphone. La **description du client ne peut plus être modifiée** ensuite.
4. **Le traitement** : prise en charge, mise en attente d'informations du client, **escalade à l'EMF** (avec un motif), résolution, rejet (motif obligatoire), clôture et réouverture.
5. **Le fil de la réclamation** : chaque message et chaque changement d'état y est inscrit, avec l'auteur et l'heure. Deux niveaux de visibilité :
   - **Réponse au client** : il la verra dans l'application ;
   - **Note interne (équipe)** : visible seulement du support et de l'EMF.

**Côté EMF** (Portail EMF > Réclamations escaladées) :
- l'EMF voit **uniquement** les réclamations qu'on lui a escaladées, et seulement pour ses clients ;
- il lit le fil, y compris les notes d'équipe, répond au support, et la réclamation **repart au support**, qui informe le client.

### Les garanties

- **Le client ne voit jamais les notes internes.** Il voit seulement que son dossier a été transmis à son EMF, pas le motif de l'escalade.
- **L'EMF ne voit que ce qui lui est escaladé**, jamais les réclamations d'un autre EMF, même en tapant leur adresse.
- **Le fil est en ajout seul** : un message ne se modifie pas et ne se supprime pas.
- **Les motifs sont obligatoires** pour escalader, résoudre et rejeter.
- **Une réclamation clôturée est figée.**
- **Prêt pour l'application mobile** : les règles permettent déjà au client de déposer sa réclamation et de suivre les réponses publiques.

### Comment c'est vérifié

1. **62 tests des règles de sécurité** (10 nouveaux).
2. **27 tests de calcul** (5 nouveaux) : délai de 48 h, durées, actions possibles selon l'état, indicateurs.
3. **Un parcours complet dans le navigateur** (10 vérifications) :
   - tableau de bord sur des données de démonstration ;
   - réclamation enregistrée par téléphone ;
   - prise en charge, réponse au client, note interne et escalade ;
   - réponse de l'EMF ;
   - cloisonnement entre les deux EMF ;
   - résolution et clôture ;
   - affichage sur téléphone.

   Aucune erreur.

**Les parcours sont maintenant enregistrés dans le projet** (`tests-e2e/`), et non plus dans un dossier temporaire : les premiers ont été perdus lors d'un nettoyage. Le parcours KYC de l'étape 4 a été reconstitué et rejoué, sans régression. Les autres seront reconstitués au fil des étapes.

### Ce qui reste

- **Les litiges de tontine** (SUP-05), avec l'historique complet des paiements : ils viendront avec l'étape 6 (tontines).
- ~~**Les pièces jointes**~~ (SUP-02) : faites (02/12/2026). Leur mise en ligne attend Storage, donc l'offre Blaze.
- **Les notifications** au client (« votre réclamation a reçu une réponse ») : elles viendront avec l'application mobile.

---

## Étape 6 : tontines et collectes (29/11/2026)

### Le moteur des tontines

C'est le cœur de l'étape : le « moteur de gestion des tontines » que le cahier des charges cite parmi les prérequis techniques. À partir des paramètres d'une tontine et des paiements reçus, il calcule :

- **le calendrier des tours** : hebdomadaire, tous les 15 jours ou mensuel. En mensuel, une tontine commencée le 31 janvier passe correctement par le 28 (ou 29) février ;
- **l'ordre de passage** : fixé par le créateur, ou **tiré au sort de façon vérifiable** (TON-02). Le tirage part d'une « graine » publiée aux membres. N'importe qui peut le refaire et doit obtenir le même ordre, ce qui protège la confiance dans le tirage ;
- **pour chaque membre et chaque tour** : payé à temps, payé en retard, couvert par la garantie, dans le délai de grâce, en retard ;
- **pour chaque tour** : la cagnotte, la commission (1 %), le net versé au bénéficiaire et l'état (versé, en défaut…) ;
- **les garanties** (TON-04, RG-06) : versées, utilisées pour couvrir des retards, restant bloquées. Elles ne sont restituées qu'**en fin de cycle**, déduction faite des pénalités ;
- **le risque principal** relevé dans la présentation : un membre **déjà servi** qui cesse de payer. L'écran indique si sa garantie peut couvrir le retard, ou si la perte retomberait sur le groupe ;
- **la fiabilité de chaque membre** (TON-10) et le **taux de défaut** de la tontine, qui est un indicateur du cahier (§ 1.3).

Le moteur est un code sans dépendance, testé seul. Le même servira au serveur pour les vrais versements.

### Les écrans

**Portail EMF > Tontines et collectes** (EMF-12, TON-08) :
- **la liste des tontines** de ses clients, les tontines à risque en premier, avec le taux de défaut et l'avancement ;
- **le détail d'une tontine** : un tableau « qui a payé, qui a reçu » (membres × tours, avec un code couleur), les tours, les garanties et la fiabilité, l'ordre de passage ;
- **les collectes** : montant collecté, progression vers l'objectif, solde du compte de groupe, retraits avec leurs **deux validations** (trésorier et second responsable, RG-07), contributions. **L'anonymat** choisi par un contributeur est respecté.

**Litiges de tontine** (SUP-05) : lorsque le support enregistre une réclamation de catégorie « Litige de tontine », il choisit la tontine concernée parmi celles du client. L'**historique complet des paiements** est alors joint à la réclamation, et l'EMF le voit aussi si la réclamation lui est escaladée.

### Ce qui est garanti

- **Lecture seule depuis le web.** Les tontines et collectes sont créées par l'application mobile ; les paiements sont le reflet du registre financier, écrits par le serveur. Personne ne peut modifier une tontine ou un paiement depuis le portail.
- **Cloisonnement.** Un EMF ne voit que les groupes de ses clients ; un client, seulement les groupes dont il est membre.
- **Un litige ne peut viser qu'une tontine dont le client est membre** (vérifié par la base).

### Comment c'est vérifié

1. **65 tests des règles de sécurité** (3 nouveaux).
2. **35 tests de calcul** (8 nouveaux sur le moteur) : calendrier, tirage reproductible, statuts, commissions, risque, fiabilité, garanties, membre exclu, collecte.
3. **Un parcours complet dans le navigateur** (9 vérifications). Il vérifie notamment que l'ordre de passage affiché est **exactement** celui recalculé indépendamment à partir de la graine publiée.

**Une erreur relevée à la relecture des captures et corrigée.** L'alerte de risque affirmait que « la garantie couvre ces retards » pour un membre qui n'avait **jamais versé** sa garantie. Elle indique maintenant la couverture réelle : couvert, partiellement couvert, ou perte pour le groupe.

Les trois parcours du dépôt (réclamations, KYC, tontines) ont été rejoués : 28 vérifications, aucune erreur.

### Ce qui reste

- **La création des tontines et collectes, et les paiements réels** : avec l'application mobile et le serveur (étape 5).
- **La validation des retraits de collecte** (RG-07) par l'EMF au-delà de son seuil : étape 7.
- **À faire valider avec l'EMF et les futurs utilisateurs** : la règle « tous les membres cotisent à chaque tour, y compris le bénéficiaire », le délai de grâce et le montant des pénalités par défaut, et la proposition de mobiliser la garantie d'un membre en défaut.

---

## Étape 7 : les validations à deux personnes (29/11/2026)

### Le principe

C'est le principe des « quatre yeux » du cahier des charges (EMF-11, SFD-05, RG-07) : **aucun mouvement d'argent important ne part sur la décision d'une seule personne.**

| Demande | Créée par | Signatures de l'EMF exigées |
|---|---|---|
| Retrait d'un client au-delà du seuil de l'EMF | le serveur, quand le client demande le retrait | 2 personnes distinctes |
| Retrait d'une collecte au-delà du seuil | le serveur, après la double validation trésorier + validateur du groupe | 1 contrôle de l'EMF en plus |
| Réapprovisionnement d'un compte marchand | un gestionnaire de l'EMF, depuis le portail | 1 autre personne que le demandeur |

### Ce qu'on a construit

**Portail EMF > Validations en attente** :
- **les demandes à traiter**, les plus proches de l'expiration en premier, avec un rappel du nombre de demandes qui attendent **votre** signature ;
- **pour chaque demande** : le montant, le client ou la collecte, le bénéficiaire, ce que le groupe a déjà validé, le demandeur, les signatures déjà apportées (nom et heure), le nombre de signatures restantes et le temps avant expiration ;
- **la signature** : il faut cocher « J'ai vérifié le montant, le bénéficiaire et la cohérence de la demande ». Quand le compte de signatures est atteint, la demande est approuvée ;
- **le refus**, avec un motif obligatoire. Le demandeur peut aussi annuler sa propre demande ;
- **l'écran explique pourquoi on ne peut pas signer** : votre propre demande, signature déjà apportée, demande expirée ;
- **le gestionnaire peut demander un réapprovisionnement** d'un compte marchand ;
- **l'historique** : demandes approuvées, refusées ou expirées, avec toutes les signatures.

### Les garanties, imposées par la base

- **Personne ne valide sa propre demande, et personne ne signe deux fois.** Les signatures sont rangées par personne : une même personne ne peut pas y figurer deux fois.
- **Chaque signature est horodatée par le serveur** et ne peut plus être retirée ni modifiée.
- **Une demande expire après 48 h** : plus aucune signature n'est acceptée ensuite.
- **On ne peut pas modifier le montant en signant**, ni approuver avec une seule signature quand deux sont exigées.
- **Le personnel NTÊMO ne valide rien** (SFD-04 : NTÊMO n'a aucun droit sur les fonds). Le responsable conformité non plus : il ne fait pas partie des valideurs.
- **Chaque décision est inscrite au journal d'audit**, rattachée à l'EMF.

### Comment c'est vérifié

1. **74 tests des règles de sécurité** (9 nouveaux) : double signature, auto-validation, expiration, refus sans motif, modification du montant, signature sans journal, autre EMF, NTÊMO.
2. **38 tests de calcul** (3 nouveaux).
3. **Un parcours avec deux personnes** (10 vérifications) :
   - la gestionnaire signe en premier, et la demande reste en attente ;
   - elle demande un réapprovisionnement, qu'elle ne peut pas valider elle-même ;
   - le valideur apporte la seconde signature et approuve ;
   - un retrait de collecte est refusé avec un motif ;
   - l'autre EMF ne voit que ses propres demandes ;
   - le journal d'audit est à jour.

**Un défaut corrigé en relisant les captures.** Dans **tous** les formulaires, les cases à cocher prenaient toute la largeur et s'écartaient de leur libellé, à cause d'une règle de style trop générale. Le défaut existait depuis l'étape 2 (frais, agences, offres, FAQ). Il est corrigé partout et vérifié sur le formulaire des offres.

Les quatre parcours du dépôt ont été rejoués : 38 vérifications, aucune erreur.

### Ce qui reste

- **L'exécution des demandes approuvées** (ordre de paiement à l'opérateur, virement vers le compte marchand) : avec le serveur et le registre financier (étape 5).
- **La création automatique des demandes de retrait** au-delà du seuil : par le serveur, dans le flux de retrait du registre.
- **À valider avec l'EMF** : le seuil de double validation, la durée de 48 h et la liste des personnes habilitées à signer.

---

## Étape 10 : la conformité anti-blanchiment (29/11/2026)

### Le principe : la machine détecte, l'humain décide

Un **moteur de détection** analyse les opérations des clients et lève des **alertes** (SFD-08). Le **responsable conformité** de l'EMF examine chacune d'elles, puis la **classe sans suite**, avec un motif détaillé, ou rédige une **déclaration de soupçon** pour l'ANIF (EMF-05).

| Règle | Ce qu'elle repère |
|---|---|
| Montant élevé | une opération au-delà d'un seuil |
| Fractionnement | plusieurs dépôts juste sous un seuil, en peu de temps, pour l'éviter |
| Fréquence anormale | trop d'opérations en 24 h |
| Aller-retour | un dépôt aussitôt retiré presque en totalité : le compte sert de lieu de passage |
| Tiers multiples | des dépôts venant de nombreux numéros différents |
| Volume inhabituel | une semaine très au-dessus des habitudes du client |

**Chaque EMF règle ses propres seuils.** Les valeurs de départ sont des propositions, à fixer avec son responsable conformité.

### Ce qu'on a construit

**Portail EMF > Alertes anti-blanchiment** (réservé au responsable conformité) :
- **les alertes à traiter**, les plus graves en premier ;
- **le détail d'une alerte** : pourquoi elle a été levée, les opérations concernées (date, montant, numéro d'origine ou de destination), le lien vers la fiche du client et ses pièces d'identité, et l'historique de l'analyse ;
- **le traitement** : prise en charge, notes d'analyse, classement sans suite (motif de 20 caractères minimum) ou déclaration à l'ANIF. L'exposé des faits est **prérempli** avec les opérations concernées, et le responsable le complète ;
- **les déclarations de soupçon** : rédigées, puis marquées « transmises » avec la référence donnée par l'ANIF. Elles sont alors figées ;
- **les règles de détection** de l'EMF, modifiables par sa conformité (inscrites au journal d'audit).

### La garantie principale : la confidentialité

**La loi interdit d'avertir une personne qu'elle fait l'objet d'un soupçon.** C'est pourquoi :
- les alertes et les déclarations ne sont lisibles **que par le responsable conformité de l'EMF et les auditeurs**. Ni le gestionnaire de l'EMF ni le personnel NTÊMO (pas même le super administrateur), et bien sûr pas le client ;
- leur **historique est tenu dans chaque alerte**, et non dans le journal d'audit général, que NTÊMO peut lire. Seule la modification des seuils, qui n'est pas confidentielle, y figure ;
- un **bandeau** rappelle cette obligation sur chaque écran.

Les autres garanties, imposées par la base :
- **on ne classe pas sans avoir analysé**, et jamais sans motif ;
- **une déclaration ne peut exister qu'avec son alerte**, écrite dans la même opération ;
- **une alerte traitée et une déclaration transmise sont figées** ;
- **les alertes sont créées par le serveur**, jamais depuis le portail.

### Comment c'est vérifié

1. **47 tests de calcul** (9 nouveaux sur le moteur). Chaque règle est testée, y compris l'**absence de fausse alerte** : opérations ordinaires, dépôts espacés, client sans historique suffisant, règle désactivée.
2. **81 tests des règles de sécurité** (7 nouveaux). Ils vérifient en particulier que **sept profils** différents ne peuvent pas lire une alerte.
3. **Un parcours complet** (9 vérifications). Les alertes de démonstration sont **produites par le vrai moteur** à partir d'opérations fictives, et les opérations ordinaires d'une cliente n'en lèvent aucune. Le parcours contrôle aussi que **le journal général ne contient aucune trace** des alertes ni des déclarations.

**Deux corrections faites au passage :**
- **Le contrôle d'accès des modules.** Le menu masquait bien les modules interdits, mais leur adresse restait ouvrable : un gestionnaire pouvait ouvrir l'écran de la conformité. Il était vide, car la base refusait les données, mais c'était déroutant. Chaque module vérifie maintenant le rôle, avec les mêmes règles que le menu.
- **L'affichage sur téléphone** des écrans en colonnes : un tableau large élargissait toute la page. Il défile maintenant dans son cadre (conformité, KYC, réclamations).

Les cinq parcours du dépôt ont été rejoués : 47 vérifications, aucune erreur.

### Ce qui reste

- **L'exécution automatique de la détection** sur les vraies opérations, par le serveur, après chaque opération et chaque nuit.
- ~~**Le contrôle des listes de sanctions et des personnes politiquement exposées**~~ (KYC-06) : fait (02/12/2026).
- **À valider avec l'EMF** : les seuils de chaque règle, la forme attendue de la déclaration à l'ANIF et son mode de transmission.

---

## Ambassadeurs et parrainage (29/11/2026)

### Le principe

Les ambassadeurs font venir les clients : dans un quartier, une paroisse, une association. Chaque ambassadeur reçoit un **code de parrainage** (ex. `GRAC10`), que le client saisit à l'inscription dans l'application (KYC-09). Un client parrainé ne **compte pour la prime que lorsque son identité est vérifiée** (niveau 2) : on ne rémunère pas des inscriptions sans suite.

### Ce qu'on a construit

- **Un module « Ambassadeurs et parrainage »** dans l'administration NTÊMO, ouvert au rôle commercial et aux administrateurs. On y crée un ambassadeur, on le modifie ou on le suspend. Le code est proposé à partir du prénom ; il devient définitif une fois enregistré, car les clients l'ont déjà utilisé.
- **Des indicateurs par ambassadeur** : clients parrainés, part dont l'identité est vérifiée, inscriptions des 30 derniers jours, prime acquise. Le classement met en tête ceux qui amènent des clients vérifiés.
- **Chaque modification est inscrite au journal d'audit**, comme partout ailleurs.

### Comment c'est vérifié

- Des tests de calcul (statistiques, proposition de code sans doublon).
- Des tests des règles de sécurité : seuls le commercial et les administrateurs écrivent ; un code ne peut pas être modifié.
- Un parcours complet de 8 vérifications (`parcours-ambassadeurs.mjs`).

### Ce qui reste

- **Le versement des primes** relève de la comptabilité de NTÊMO ; l'écran affiche les primes acquises, pas les paiements.

---

## Le tableau de bord NTÊMO (29/11/2026)

### Le principe

C'est la **page d'accueil de l'administration** : l'état de la plateforme en un coup d'œil, et ce qui demande une action aujourd'hui.

### Ce qu'on a construit

- **Un encadré « À surveiller aujourd'hui »** : réclamations en retard sur le délai de 48 h, tontines à risque (un membre déjà servi ne paie plus), demandes en attente de signature dans les EMF. Il n'apparaît que s'il y a quelque chose à signaler.
- **Cinq indicateurs clés** : clients inscrits (et nouveaux sur 30 jours), part dont l'identité est vérifiée, EMF partenaires actifs, réclamations résolues sous 48 h, taux de défaut des tontines.
- **Deux graphiques** : les inscriptions par semaine sur 12 semaines, et la répartition des clients par niveau de vérification. Le détail s'affiche au survol et au clavier, et chaque graphique a son **tableau de données** équivalent (accessibilité). La couleur a été vérifiée par un outil de contrôle (lisibilité en mode clair et sombre, daltonisme).
- **Un tableau par EMF partenaire** : clients, identité vérifiée, tontines, réclamations, validations en attente.
- **Les indicateurs financiers** (encours, volumes, revenus, clients actifs), calculés à partir du registre financier, jamais estimés. *Voir la section du 02/12/2026.*

### Ce que chacun voit

Chaque source de données est chargée séparément : **une personne ne voit que ce que son rôle permet de lire**. Un commercial, par exemple, ne voit ni les réclamations ni les validations ; ces sections disparaissent simplement de sa page. Les dossiers d'identité et les alertes anti-blanchiment n'y figurent jamais : NTÊMO n'y a pas accès, par conception.

### Comment c'est vérifié

- 3 nouveaux tests de calcul (regroupement par semaine, par niveau, pourcentages) : 53 au total.
- Un parcours de 6 vérifications (`parcours-tableau.mjs`) : contenu pour le super admin, sections masquées pour le commercial, détail au clavier, affichage sur téléphone sans débordement, captures en mode clair et sombre.
- **Corrigé en regardant les captures** : les colonnes portant une étiquette paraissaient plus courtes à valeur égale, l'axe affichait « 1, 1, 0 », et la tuile des réclamations passait au rouge sans dire pourquoi (elle indique maintenant « dont 1 en retard »).

---

## Le portail EMF et l'espace d'audit : leurs pages d'accueil et les rapports (29/11/2026)

### Le tableau de bord de l'EMF

C'est la page d'accueil du portail EMF. Elle commence par **« À traiter aujourd'hui »** : dossiers d'identité à vérifier (avec l'attente du plus ancien), demandes qui attendent **votre** signature, réclamations escaladées par NTÊMO, alertes anti-blanchiment non prises en charge, tontines à risque. Chaque ligne mène directement au bon écran. Quand rien n'attend, la page le dit.

Viennent ensuite les chiffres de l'EMF (clients, comptes d'épargne, identité vérifiée, signatures, tontines et collectes) et les deux graphiques (inscriptions par semaine, niveaux de vérification).

**Chaque rôle voit sa propre page.** La page ne demande à la base que ce que le rôle peut lire, avec les mêmes règles que le menu :
- le gestionnaire voit tout son périmètre, **sauf l'anti-blanchiment** ;
- le valideur ne voit que les signatures ;
- la conformité voit ses alertes, mais ni les tontines ni la trésorerie ;
- un autre EMF ne voit que ses propres données.

### L'espace d'audit

- **Une page d'accueil** : actions journalisées sur 30 jours, alertes anti-blanchiment en cours (tous EMF), déclarations de soupçon rédigées mais pas encore transmises, respect du délai de 48 h des réclamations, et un graphique de l'activité du journal par semaine.
- **Une page « Rapports »** : on choisit une période, puis on télécharge quatre fichiers CSV qui s'ouvrent directement dans Excel. Le journal d'audit est complet, avec les valeurs avant et après chaque modification. Les alertes anti-blanchiment comportent leur traitement et leurs motifs de classement. Les déclarations de soupçon portent leur référence ANIF. Les réclamations indiquent si le délai de 48 h a été respecté.

### Les précautions prises dans les fichiers CSV

- **Séparateur « ; » et marque UTF-8** : Excel en français ouvre le fichier en colonnes, avec les accents corrects.
- **Protection contre l'injection de formules.** Une valeur qui commence par `=`, `+`, `-` ou `@` serait exécutée par le tableur. Un numéro de téléphone saisi `+242…`, ou un texte piégé, pourrait ainsi lancer une formule à l'ouverture. Ces valeurs sont neutralisées par une apostrophe, comme le recommande l'OWASP. Les vrais nombres (montants négatifs compris) restent des nombres.
- **Périodes à l'heure de Brazzaville**, la date de fin incluse.
- Un rappel sur la page : ces fichiers contiennent des données personnelles et doivent être conservés dans un espace protégé.

### Comment c'est vérifié

- 4 nouveaux tests sur le format CSV (57 tests de calcul au total).
- Deux parcours :
  - `parcours-tableau-emf.mjs` (7 vérifications) : trois rôles, un autre EMF, le téléphone ;
  - `parcours-audit.mjs` (7 vérifications) : il lit **le contenu réel des fichiers téléchargés** (marque UTF-8, libellés, nom de l'EMF, exclusion de ce qui est hors période). Il vérifie aussi qu'une période invalide désactive les exports et qu'un gestionnaire d'EMF n'a pas accès aux rapports.
- **Les données de démonstration** contiennent maintenant un historique de 15 actions sur 12 semaines, pour que l'espace d'audit ait quelque chose à montrer.

### Ce qui reste

- **Journaliser les exports eux-mêmes** (qui a exporté quoi, et quand). Cela demande une écriture côté serveur, car l'auditeur est en lecture seule ; ce sera fait avec les Cloud Functions.

---

## Étape 5, deuxième partie : le registre financier branché sur le site (29/11/2026)

### Le principe : le navigateur ne parle jamais à la base de l'argent

Le registre financier (PostgreSQL, étape 5) est maintenant consultable depuis le site, mais **jamais directement**. Entre les deux, il y a des **Cloud Functions**, de petits programmes qui tournent sur le serveur de Google. À chaque demande, la fonction :
1. vérifie qui est connecté (le jeton Firebase, impossible à falsifier) ;
2. détermine ce que son rôle permet de voir ;
3. ne lit **que** ce périmètre dans le registre.

| Rôle | Ce qu'il voit dans le registre |
|---|---|
| Gestionnaire d'un EMF | Les comptes et opérations de **son** EMF, numéros complets |
| Administration NTÊMO | Tous les EMF, **numéros mobile money masqués** (« •••• 00 11 ») |
| Auditeur | Tout, en lecture seule |
| Support, commercial, valideur, conformité | Rien |

Les fonctions sont installées dans la même région que Firestore (Afrique du Sud) : les données financières restent sur le continent.

### Ce qu'on a construit

- **Portail EMF, « Comptes et opérations »** :
  - l'encours dû aux clients, la trésorerie et les frais perçus ;
  - le compte de chaque client, avec ses coffres ;
  - les comptes propres à l'EMF (marchands MTN et Airtel, produits) ;
  - le journal des opérations, filtrable par statut, type, période, client ou référence.
- **La fiche d'une opération** :
  - ce qui était prévu et ce qui a réellement été écrit, avec le total des débits égal au total des crédits ;
  - la confirmation reçue de l'opérateur, signature comprise ;
  - les opérations liées. Un retrait se fait en deux temps : réservation sur le compte du client, puis versement, ou libération si l'opérateur échoue.
- **Administration NTÊMO, « Supervision des opérations »** :
  - les volumes déposés et retirés, les frais et le taux d'échec, par EMF et par jour (7, 30 ou 90 jours) ;
  - les échecs par motif ;
  - un encadré **« À examiner »** : opérations sans réponse de l'opérateur depuis plus de 15 minutes, et confirmations d'opérateur rejetées (signature invalide, montant différent). Aucune n'a crédité de compte ;
  - **le contrôle d'intégrité** : le solde de chaque compte doit être égal à la somme de ses écritures.
- **Les tableaux de bord** NTÊMO et EMF affichent maintenant ces chiffres réels à la place des emplacements réservés.

### Un défaut trouvé et corrigé en regardant les écrans

Sur la fiche d'un retrait, le client n'apparaissait pas, et le filtre « opérations de Sarah » oubliait ses retraits. La cause : l'opération de retrait ne touche que des comptes de l'EMF. C'est sa **réservation** (l'opération parente) qui débite le client. La lecture remonte désormais à l'opération parente, et un test protège ce cas.

### Pour travailler en local

- Une **base PostgreSQL de développement** (`node outils/pg-dev.ts demarrer`) garde ses données d'une session à l'autre et n'écoute que sur ce poste.
- Un **historique de démonstration de 45 jours** (`node outils/seed-registre.ts`) pour les deux clients qui ont un compte (Paul et Sarah). On y trouve des dépôts, des retraits, un coffre, des échecs, une opération bloquée chez l'opérateur, une confirmation au montant faux et une fausse confirmation. Toutes ces opérations passent par le vrai registre : les soldes sont exacts et le contrôle d'intégrité ne trouve aucun écart. Seules leurs dates sont ensuite reculées, dans ce script de démonstration uniquement.

### Comment c'est vérifié

- **29 tests du serveur**, dont 9 nouveaux. Ils couvrent les droits de chaque rôle et le masquage des numéros. Ils vérifient aussi que NTÊMO ne peut pas retrouver un numéro en le cherchant, que l'argent reçu est entièrement expliqué (trésorerie = encours des clients + frais), la pagination, et que le détail d'une opération d'un autre EMF est introuvable.
- **2 nouveaux tests de calcul** (série journalière, échelle des graphiques) : 59 au total.
- **Un parcours de 12 vérifications** (`parcours-registre.mjs`). Il contrôle notamment qu'un gestionnaire d'un autre EMF qui tape l'adresse d'une opération d'EMF Démo obtient « introuvable », par un refus du **serveur** et non un simple masquage à l'écran.
- **Les dix parcours rejoués** sur des données neuves : 87 vérifications, aucune erreur.

### Ce qui reste

- **La mise en ligne.** Elle demande le forfait Blaze (Cloud Functions et Cloud SQL), et l'adresse du registre devra être gardée dans le gestionnaire de secrets de Google.
- ~~**Les écritures depuis le site**~~ : faites. Les dépôts au guichet sont décrits plus bas (02/12/2026) ; le réapprovisionnement des comptes marchands s'exécute après la double validation.
- **L'accès de l'auditeur au registre** depuis son espace. Le serveur l'autorise déjà ; il reste à ajouter l'écran.

---

## Étape 9 : le rapprochement quotidien et la trésorerie (29/11/2026)

### Le principe

Chaque soir, l'argent doit « tomber juste » : ce que le registre de NTÊMO a enregistré doit correspondre exactement à ce qui s'est passé sur les comptes marchands MTN et Airtel de l'EMF. C'est le **rapprochement**.

1. **Le gestionnaire importe les relevés** de la journée : le fichier CSV exporté du portail MTN, puis celui d'Airtel. Le site lit le fichier **avant tout envoi** et montre un aperçu (nombre de lignes, total des entrées et des sorties). Une seule ligne illisible, et le fichier est refusé avec son numéro de ligne.
2. **Le serveur compare** chaque ligne aux opérations du registre, grâce à la référence de l'opérateur. Il en tire quatre sortes d'écarts :
   - **absent du registre :** l'opérateur a bougé de l'argent, mais la plateforme n'a jamais reçu de confirmation valable ;
   - **absent du relevé :** le registre a enregistré une opération que l'opérateur ne montre pas ;
   - **montant différent,** ou sens inversé ;
   - **doublon** au relevé.
3. **Chaque écart doit être justifié** par écrit (20 caractères au moins). La justification garde le nom de son auteur et l'heure, et **ne peut plus être modifiée**.
4. **La clôture de la journée** demande trois conditions : les relevés importés, tous les écarts justifiés, et aucune opération encore en attente de l'opérateur. Le gestionnaire saisit alors les **soldes réels** (MTN, Airtel, banque).
5. **Le taux de couverture** est calculé : la trésorerie réelle divisée par ce que l'EMF doit à ses clients en fin de journée. Il doit rester au-dessus de 100 %. En dessous, l'écran demande de réapprovisionner les comptes.

### Les garanties, imposées par la base

Comme pour le registre, ces règles ne dépendent pas seulement de l'écran : **PostgreSQL les impose**. Les tests essaient de les contourner directement en SQL, et la base refuse :
- **pas de clôture tant qu'un écart reste sans justification** (règle RG-04 du cahier des charges) ;
- **une journée clôturée est figée :** ni relevé, ni écart, ni solde ne changent ;
- **une justification ne se modifie pas et ne s'efface pas ;**
- **un relevé dont un écart est déjà justifié ne peut plus être remplacé,** pour ne jamais faire disparaître une explication.

### Qui fait quoi

- **Le gestionnaire de l'EMF,** et lui seul, importe les relevés, justifie les écarts et clôture.
- **L'administration NTÊMO et l'auditeur** peuvent consulter, côté serveur. Leurs écrans de consultation restent à ajouter.
- **Chaque action est inscrite au journal d'audit** par le serveur : relevé importé, écart justifié, journée clôturée.

### Comment c'est vérifié

- **41 tests du serveur,** dont 12 nouveaux. Ils couvrent la comparaison (les quatre types d'écarts, le sens inversé), les blocages de clôture, les refus de la base en SQL direct, l'encours recalculé en fin de journée et le taux de couverture.
- **4 tests sur la lecture des relevés :** formats MTN et Airtel, séparateurs, dates, montants « 92 000 », erreurs explicites. 63 tests de calcul au total.
- **Un parcours de 11 vérifications** (`parcours-rapprochement.mjs`) avec de vrais fichiers CSV fabriqués à partir du registre de démonstration (`node outils/releve-demo.ts AAAA-MM-JJ MTN --ecarts`). Il couvre :
  - un fichier illisible, refusé ;
  - deux écarts détectés ;
  - une justification trop courte, refusée ;
  - les justifications, puis la clôture ;
  - la journée ensuite figée ;
  - la journée bloquée par un dépôt en attente ;
  - l'onglet trésorerie, l'accès refusé à la conformité, le journal d'audit et l'affichage sur téléphone.
- **Les onze parcours rejoués** sur des données neuves : 98 vérifications, aucune erreur.

### Ce qui reste

- **L'import automatique des relevés** par les API de MTN et d'Airtel, à la place du fichier CSV, quand les contrats seront signés.
- **Le core banking de l'EMF** comme troisième source de comparaison, quand son interface sera connue.
- **Une vue NTÊMO** de l'état des rapprochements de tous les EMF (le serveur le permet déjà), et le rappel des journées à rapprocher sur le tableau de bord de l'EMF.

---

## Étape 11 : les commissions et la facturation des EMF (29/11/2026)

### Le principe

Chaque mois, NTÊMO facture à chaque EMF partenaire deux choses, selon la convention signée :
1. **Sa part des commissions** prélevées sur les tours de tontine et les retraits de collecte. On prend le montant **réellement prélevé**, inscrit dans le registre, et non un montant recalculé. La part de NTÊMO est fixée par la convention (40 % pour EMF Démo). Elle est arrondie au franc inférieur, et le franc restant revient à l'EMF.
2. **La licence de la plateforme :** un forfait mensuel, un prix par client actif (un compte qui a bougé dans le mois), ou les deux.

### Le circuit

1. **NTÊMO établit le relevé** d'un mois terminé. Il est d'abord enregistré en brouillon, invisible pour l'EMF.
2. **NTÊMO le vérifie,** puis l'envoie à l'EMF.
3. **L'EMF voit le détail,** opération par opération, puis :
   - soit il **valide** : **la facture est émise immédiatement** ;
   - soit il **conteste** en expliquant pourquoi (20 caractères au moins).
4. **En cas de contestation,** NTÊMO annule le relevé. Ses opérations redeviennent facturables, et NTÊMO établit un relevé corrigé.
5. **NTÊMO enregistre le paiement** de la facture (date et référence du virement), ou l'annule avec un motif.

### La facture

- **Elle comporte les mentions obligatoires :**
  - émetteur : raison sociale, adresse, RCCM et NIU de NTÊMO ;
  - destinataire : l'EMF, avec son agrément COBAC ;
  - numéro, dates d'émission et d'échéance, période facturée ;
  - lignes, total HT, **TVA à 18,9 %**, total TTC ;
  - conditions de paiement et coordonnées bancaires.
- **L'identité de NTÊMO** se renseigne dans « Offres et commissions », onglet « TVA et facturation ». Tant qu'elle n'est pas renseignée, aucune facture ne peut être émise.
- **La facture peut être imprimée ou enregistrée en PDF** depuis le navigateur. À l'impression, le menu et les boutons disparaissent.

### Les garanties, imposées par la base

- **Numérotation continue, sans trou ni doublon** (NTF-2026-00001, 00002…). Deux validations au même instant reçoivent deux numéros consécutifs, et réserver un numéro sans émettre de facture est refusé.
- **Une facture émise est figée.** Seuls son paiement ou son annulation s'enregistrent. Une facture annulée garde son numéro, et son annulation passe par un avoir total (voir la section des avoirs, 02/12/2026).
- **Une opération n'est facturée qu'une fois.**
- **Le contenu d'un relevé ne change plus** après son envoi.
- **Pas de relevé pour le mois en cours.**

### Qui fait quoi

- **L'administration NTÊMO** établit, envoie et annule les relevés, et enregistre les paiements.
- **Le gestionnaire de l'EMF** voit ses relevés une fois envoyés, les valide ou les conteste, et consulte ses factures.
- **L'auditeur** consulte, côté serveur.
- **Chaque étape est inscrite au journal d'audit.**

### Comment c'est vérifié

- **51 tests du serveur,** dont 10 nouveaux. Ils couvrent les calculs, le circuit complet, la validation simultanée de deux relevés et les tentatives de contournement en SQL direct.
- **86 tests des règles de sécurité,** dont un nouveau sur l'identité de NTÊMO.
- **Un parcours de 12 vérifications** (`parcours-facturation.mjs`). Il suit le relevé d'octobre d'EMF Démo : établi, envoyé, contesté, annulé, rétabli, puis validé. La facture NTF-2026-00003 est émise (27 760 FCFA HT, TVA 5 247 FCFA, 33 007 FCFA TTC), puis payée. Il vérifie aussi les droits, les 7 étapes inscrites au journal et l'affichage sur téléphone.
- **Les données de démonstration** contiennent maintenant 100 jours d'activité, avec une tontine et une collecte. Les relevés d'août et de septembre sont facturés, et celui d'août est payé.
- **Les douze parcours rejoués** sur des données neuves : 110 vérifications, aucune erreur.

### Ce qui reste

- ~~**Les avoirs**~~ : faits (02/12/2026).
- **L'envoi des factures par e-mail,** et un PDF signé.
- **Les factures d'abonnement des clients** (offres payantes) : elles viendront avec l'application mobile et le paiement des abonnements.
- **À valider avec le fiscaliste :** le taux de TVA, les mentions obligatoires et le traitement des avoirs.

---

## Dépôts en espèces au guichet et confirmations des opérateurs (02/12/2026)

### Le dépôt au guichet

Dans **Portail EMF > Comptes et opérations**, chaque compte d'épargne ouvert propose **« Dépôt en espèces »**. Le gestionnaire saisit le montant encaissé et, s'il le souhaite, une note (agence, numéro du bordereau).

- **Les frais s'affichent avant la validation.** Ils sont calculés par le serveur à partir de la grille de l'EMF (ligne « Dépôt en espèces »), jamais par le navigateur. Si la grille ne couvre pas le montant, le dépôt est impossible (CPT-04).
- **Les plafonds du client sont vérifiés** au moment de l'enregistrement, selon son niveau de vérification : maximum par opération, solde maximum, cumul du jour et du mois, nombre d'opérations par jour (KYC-07). Si aucun plafond n'est défini pour son niveau, le dépôt est refusé.
- **Deux dépôts simultanés pour un même client** passent l'un après l'autre : ensemble, ils ne peuvent pas dépasser le plafond.
- **Un double clic ne crédite qu'une fois.** Chaque formulaire porte une référence unique, et la base refuse un second dépôt sous la même référence.
- **Le client est crédité aussitôt,** puisque les espèces sont déjà en caisse. Les frais vont aux produits de l'EMF, et le montant encaissé augmente le compte « Banque ».
- **Chaque dépôt est inscrit au journal d'audit** (gestionnaire, client, montant, frais, note).
- Seul le **gestionnaire de l'EMF** peut enregistrer un dépôt, et seulement pour son EMF.

> Cette fonction est la première à vérifier les plafonds côté serveur. Les dépôts et retraits faits depuis l'application mobile devront appliquer la même vérification.

### Les confirmations de MTN et d'Airtel

Deux adresses reçoivent les notifications des opérateurs : `webhookMtn` et `webhookAirtel`. Un message ne crédite un compte que si sa **signature** est valide. Elle est calculée avec un secret partagé (`WEBHOOK_SECRET_MTN` / `WEBHOOK_SECRET_AIRTEL`), que le gestionnaire de secrets de Google gardera une fois le service en ligne.

| Cas | Réponse |
|---|---|
| Confirmation valide | crédit, une seule fois même si l'opérateur renvoie le message |
| Signature fausse ou absente | refus (401), rien n'est crédité |
| Montant ou opérateur différent de l'opération | refus (409) |
| Opération inconnue | 404 |
| Paiement encore en cours | accusé de réception (202), l'opération reste en attente |
| Secret non configuré | 503, l'opérateur réessaiera plus tard |

Le registre sait aussi recevoir une **contribution à une collecte**, par mobile money ou depuis l'épargne du client. L'application mobile s'en servira.

### Comment c'est vérifié

- **80 tests du serveur,** dont 20 nouveaux : dépôt, plafonds, dépôts simultanés, double envoi, calcul des frais, signatures, messages MTN et Airtel, collectes.
- **Un parcours de 5 vérifications** (`parcours-guichet.mjs`) :
  - aperçu des frais (500 FCFA pour 50 000) ;
  - crédit unique malgré un double clic ;
  - refus pour un client dont le solde dépasserait son plafond ;
  - présence du dépôt dans le journal des opérations ;
  - affichage sur téléphone.
- **Les données de démonstration** contiennent une grille de frais pour les dépôts en espèces : 100 FCFA jusqu'à 10 000 FCFA, puis 1 % (entre 200 et 2 000 FCFA).

### Ce qui reste

- **Brancher les vrais opérateurs** : format exact des messages et de la signature, à confirmer dans les environnements de test (sandbox) de MTN et d'Airtel.
- **À valider avec l'EMF :** la grille de frais des dépôts en espèces, et ce qu'on fait des données de démonstration où un client dépasse déjà son plafond.

---

## Les indicateurs financiers du tableau de bord NTÊMO (02/12/2026)

L'emplacement réservé sur la page d'accueil de l'administration est rempli. Tous les chiffres sont **calculés à partir du registre financier**, jamais estimés (ADM-05, indicateurs du pilote § 1.3).

### Ce qu'on voit

- **Quatre chiffres pour le mois en cours :**
  - l'**encours dû aux clients**, tous EMF confondus (épargne, coffres, tontines, collectes, retraits en cours) ;
  - les **clients actifs du mois**, leur part parmi les comptes ouverts et l'évolution sur un mois ;
  - l'**argent déposé** (mobile money et espèces) et l'argent retiré ;
  - les **revenus NTÊMO facturés hors taxes** sur 6 mois, et le montant TTC restant à encaisser.
- **Deux graphiques sur 6 mois :** les clients actifs et l'argent déposé, mois par mois. Le détail s'affiche au survol et au clavier, et chaque graphique a son tableau de données.
- **Un tableau par EMF :**
  - encours et comptes d'épargne ;
  - actifs et dépôts du mois ;
  - montant facturé sur 6 mois.
- **Les alertes du mobile money** restent affichées : opérations sans réponse de l'opérateur, écarts d'intégrité, taux d'échec au-delà de 10 % sur 30 jours.

### Les définitions retenues

- **Client actif** : au moins une opération réussie sur l'un de ses comptes dans le mois civil (heure de Brazzaville). Un même client n'est compté qu'une fois, même s'il fait plusieurs opérations.
- **Argent déposé** : dépôts mobile money et en espèces réussis. Les cotisations de tontine et de collecte sont détaillées à part, car il s'agit d'argent déjà présent sur la plateforme.
- **Revenus** : factures émises ou payées, rattachées au mois facturé. Les factures annulées sont exclues.
- Les opérations échouées ou en attente ne comptent ni dans les volumes ni dans l'activité.

### Comment c'est vérifié

- **Un test du serveur** sur trois mois et deux EMF :
  - dépôts en espèces et mobile money, alimentation d'un coffre ;
  - un dépôt échoué, exclu des chiffres ;
  - une facture annulée, exclue des revenus ;
  - un client inscrit mais inactif ;
  - la limitation à un seul EMF.
- **3 tests web** pour la mise en forme (totaux, évolution, part d'actifs, cas sans données).
- **Le parcours du tableau de bord** vérifie les nouveaux indicateurs, dont l'encours d'EMF Démo (2 846 900 FCFA).

### À valider avec NTÊMO

- La définition du « client actif ». Le cahier parle d'utilisateurs actifs mensuels sans préciser : une connexion à l'application pourrait suffire, ce que seule l'application mobile saura mesurer.
- Les indicateurs du pilote qui restent à calculer à partir de l'application : taux de conversion et rétention.

---

## Les avoirs (02/12/2026)

### Le principe

Une facture émise ne se modifie pas. Pour la corriger, on émet un **avoir** : une pièce à part, avec sa propre numérotation (**AV-2026-00001**, 00002…), sans trou ni doublon, et figée dès son émission (FAC-05).

| Situation | Effet de l'avoir |
|---|---|
| Facture à payer, avoir partiel | réduit ce que l'EMF doit payer ; la facture reste à payer |
| Facture à payer, avoirs couvrant tout | la facture passe à « Annulée » |
| Facture déjà payée | la somme est **due à l'EMF** (remboursement ou déduction d'une prochaine facture) |
| Facture annulée avant l'existence des avoirs | un seul avoir total de régularisation |

**« Annuler la facture » émet désormais un avoir total.** Le numéro de la facture reste attribué, et le motif de l'annulation renvoie à l'avoir.

### Ce qu'on voit

- **Sur la facture** (administration NTÊMO) : un bouton « Établir un avoir ».
  - Le formulaire propose un avoir total ou partiel (montant hors taxes), avec un motif obligatoire.
  - Il affiche le montant TTC avant validation.
  - La facture liste ensuite ses avoirs et le **reste à payer**, à l'écran comme à l'impression.
- **L'avoir s'imprime** ou s'enregistre en PDF, avec la même présentation que la facture :
  - numéro et facture d'origine ;
  - motif ;
  - montants HT, TVA et TTC ;
  - mention du remboursement si la facture était payée.
- **Les listes de factures** (NTÊMO, EMF, audit) :
  - affichent les avoirs de chaque facture ;
  - listent tous les avoirs ;
  - indiquent la somme à rembourser.
  
  Les montants **« à encaisser »** et **« à régler »** déduisent les avoirs, y compris sur le tableau de bord.
- **Le gestionnaire de l'EMF et l'auditeur** consultent les avoirs. Seule l'administration NTÊMO les émet, et chaque avoir est inscrit au journal d'audit.

### Les garanties, imposées par la base

- **Le total des avoirs ne dépasse jamais la facture,** ni en hors taxes ni en TVA, même si deux avoirs sont émis au même instant.
- **La TVA de l'avoir qui solde une facture est calculée par différence :** la somme des avoirs retombe exactement sur la TVA de la facture, sans écart d'arrondi.
- **Un avoir ne se modifie ni ne se supprime,** et réserver un numéro sans émettre d'avoir est refusé.

### Comment c'est vérifié

- **84 tests du serveur,** dont 4 nouveaux :
  - annulation par avoir total ;
  - avoirs partiels sur une facture payée, puis sur une facture à payer ;
  - TVA sans écart d'arrondi ;
  - tentatives de contournement en SQL direct.
- **Un parcours de 9 vérifications** (`parcours-avoirs.mjs`) :
  - avoir partiel de 5 945 FCFA TTC sur la facture d'octobre ;
  - avoir total sur la facture payée de septembre ;
  - avoir imprimable ;
  - montants à encaisser ;
  - vues de l'EMF et de l'auditeur ;
  - affichage sur téléphone.
- Les parcours de facturation et d'audit passent toujours.

### Ce qui reste

- ~~**Le remboursement effectif**~~ d'un avoir sur facture payée, ou sa déduction d'une autre facture : fait (voir « Le règlement des avoirs »).
- **À valider avec le fiscaliste :** les mentions obligatoires d'un avoir.

---

## Les pièces jointes des réclamations (02/12/2026)

### Ce qu'on a construit

Dans le fil d'une réclamation, le support NTÊMO et l'EMF peuvent **joindre des fichiers** à un message (SUP-02) : relevé de l'opérateur, capture d'écran, courrier.

- **Un bouton « Joindre un fichier »** à côté de l'envoi.
  - 3 fichiers au plus par message, photo (JPEG, PNG, WebP, HEIC) ou PDF, 10 Mo au plus chacun.
  - Un fichier refusé l'est **avant l'envoi**, avec la raison.
  - Un message peut ne contenir que des pièces jointes.
- **Dans le fil**, chaque pièce apparaît avec son type, son nom et sa taille, et s'ouvre d'un clic.

### Qui voit quoi

Les pièces jointes suivent **les mêmes droits que les messages** :
- le support NTÊMO et les auditeurs voient tout ;
- l'EMF du client voit tout une fois la réclamation escaladée, et un autre EMF ne voit rien ;
- le client (bientôt dans l'application) ne voit que les pièces des messages qui lui sont destinés, **jamais celles d'une note interne**.

### Les garanties, imposées par les règles

- **Une pièce est rangée sous son message,** et un message ne peut pointer que vers ses propres fichiers.
- **On ne peut plus rien ajouter à un message déjà envoyé,** ni remplacer ou supprimer une pièce.
- **Pas de SVG ni de HTML :** ces fichiers peuvent contenir du code.
- **Rien ne s'ajoute à une réclamation clôturée.**

### Comment c'est vérifié

- **91 tests des règles de sécurité,** dont 5 nouveaux :
  - dépôt puis envoi ;
  - formats et taille ;
  - droits de dépôt selon le rôle et l'escalade ;
  - lecture d'une note interne ;
  - message qui pointerait vers un fichier ailleurs.
- **2 tests web** sur le contrôle des fichiers et le nom de stockage.
- **Un parcours de 6 vérifications** (`parcours-pieces-jointes.mjs`) :
  - SVG refusé ;
  - réponse au client avec un PDF et une photo ;
  - note interne avec une pièce seule ;
  - ouverture des pièces par l'EMF et réponse de l'EMF avec une pièce ;
  - affichage sur téléphone.

### Pour la mise en ligne

- **Storage doit être activé** (offre Blaze), puis les règles publiées (`firebase deploy --only storage`).
- **Les règles de Storage lisent Firestore** pour connaître les droits sur la réclamation. Au premier déploiement, Firebase demande d'autoriser ce lien : il faut accepter.

---

## Les listes de sanctions et de personnes politiquement exposées (02/12/2026)

### Le principe

Un EMF ne doit pas ouvrir de compte, ni exécuter d'opération, pour une personne sous sanctions. Une **personne politiquement exposée** (PPE : élus, ministres, hauts fonctionnaires et leurs proches) demande une vigilance renforcée (KYC-06). NTÊMO tient les listes à jour. Le serveur y compare les clients, et les correspondances arrivent chez le responsable conformité de l'EMF, **comme les autres alertes anti-blanchiment**.

### Ce qu'on a construit

**Administration NTÊMO > Listes de sanctions et PPE :**
- **les entrées**, avec leurs alias, leur date de naissance, leur nationalité et leur fonction (PPE), leur source et leur référence. La recherche ignore les accents et les majuscules ;
- **l'ajout et la modification** d'une entrée, et sa **désactivation** quand une personne sort d'une liste. Rien ne se supprime : les alertes passées gardent leur trace ;
- **l'import d'un fichier CSV** (colonnes `liste ; nom_complet ; alias ; date_naissance ; nationalite ; fonction ; source ; reference`).
  - Un aperçu indique les entrées lues et les lignes refusées, avec la raison.
  - Réimporter la même personne met son entrée à jour, au lieu de la dupliquer.
- **chaque modification est inscrite au journal d'audit.**

**Le contrôle automatique** (serveur) :
- **à chaque validation d'identité** : le client est comparé aux listes au moment où son dossier KYC est validé ;
- **chaque nuit**, et quand le responsable conformité lance l'analyse : tous les clients de chaque EMF sont comparés. Une liste mise à jour est donc appliquée aux clients existants ;
- **chaque correspondance crée une alerte**, une seule fois par client et par entrée.
  - Liste de sanctions : gravité élevée.
  - PPE : gravité moyenne, élevée si la correspondance est forte.

**Portail EMF :**
- **à l'examen d'un dossier KYC**, un encadré indique s'il y a une correspondance avant la décision. Il donne la consigne de prévenir le responsable conformité et de ne rien dire au client ;
- **dans les alertes anti-blanchiment**, une alerte de liste montre l'entrée en cause (nom listé, niveau de correspondance, source, référence, date de naissance, fonction). Elle se classe sans suite (homonyme) ou se déclare à l'ANIF comme les autres. Une déclaration peut désormais porter un montant nul, puisqu'il n'y a pas forcément d'opération.

### Comment les noms sont comparés

- Les accents, les majuscules, les tirets, les apostrophes, l'ordre prénom/nom et les particules (de, la, ben…) sont ignorés.
- **Correspondance forte :** tous les éléments du nom listé (ou d'un alias) se retrouvent chez le client.
- **Correspondance possible :** l'un d'eux diffère d'une lettre (noms de 5 lettres ou plus). Une même date de naissance la transforme en correspondance forte.
- **Homonyme écarté :** si la date de naissance est connue des deux côtés et diffère.
- Un nom listé d'un seul mot ne suffit pas à désigner un client.

### Comment c'est vérifié

- **92 tests du serveur,** dont 8 nouveaux :
  - comparaison des noms (accents, ordre, alias, faute de frappe, homonymes, entrées inactives) ;
  - création des alertes sans doublon, cloisonnées par EMF.
- **95 tests des règles de sécurité,** dont 4 nouveaux :
  - qui écrit et qui lit les listes ;
  - contenu contrôlé ;
  - aucune suppression ;
  - déclaration de montant nul.
- **4 tests web** pour l'import CSV.
- **Un parcours de 7 vérifications** (`parcours-listes.mjs`) :
  - import d'un fichier avec une ligne refusée ;
  - recherche et désactivation ;
  - correspondance PPE signalée à l'examen du dossier de Grâce NKOUKA ;
  - alertes créées par l'analyse, avec l'homonyme Pierre NGOMA écarté ;
  - détail de l'alerte ;
  - aucune alerte en double à la seconde analyse.
- Les parcours de conformité et de KYC passent toujours.
- **Les données de démonstration** contiennent 4 entrées **entièrement fictives** (une PPE, trois sanctions dont un homonyme).

### À décider avec l'EMF

- **Faut-il bloquer la validation d'un dossier** en cas de correspondance forte avec une liste de sanctions, au lieu d'afficher seulement un avertissement ?
- **Les listes officielles à charger** (ONU, Union européenne, liste nationale de l'ANIF, PPE congolaises) et la fréquence de leur mise à jour.

---

## Le règlement des avoirs (02/12/2026)

Un avoir émis sur une facture **déjà payée** est une somme que NTÊMO doit à l'EMF. L'administration NTÊMO enregistre maintenant son règlement, depuis la page de l'avoir :

- **Remboursement versé** : date et référence du virement ou du chèque ;
- **Déduction d'une facture à payer** du même EMF. Si la déduction couvre tout le reste, la facture passe à « Payée ».

L'EMF et l'auditeur voient « Remboursé » ou « Déduit de NTF-… », sans pouvoir l'enregistrer. Chaque règlement est inscrit au journal d'audit.

### Les garanties, imposées par la base

- **Un avoir se règle une seule fois, en entier,** et son règlement ne se modifie plus.
- **Une déduction ne dépasse jamais le reste à payer,** même si deux sont enregistrées au même instant.
- **La somme due ne peut pas se perdre :** une facture déjà réduite par une déduction ne peut plus être annulée. Il faut enregistrer son paiement, puis émettre un avoir, qui sera à rembourser.

### Deux chiffres corrigés

- **Les revenus NTÊMO** du tableau de bord déduisent maintenant les avoirs (seules les factures annulées étaient exclues).
- **« Encaissés »** affiche ce que les EMF ont réellement versé, avoirs antérieurs au paiement et déductions retirés. Les remboursements versés ensuite n'en sont pas retirés.

### Comment c'est vérifié

- **Un test du serveur** sur tout le circuit, avec deux déductions simultanées.
- **Un défaut corrigé à la relecture (03/12/2026) :** un avoir partiel égal au reste d'une facture déjà réduite par une déduction la laissait « à payer » pour 0 FCFA. Elle est maintenant soldée, et le test couvre ce cas.
- **Un parcours de 6 vérifications** (`parcours-reglement-avoirs.mjs`).
- **Les 17 autres parcours** ont été rejoués sur des données neuves juste avant cet ajout, puis les cinq parcours liés à la facturation et aux tableaux de bord juste après : tous passent.

### Ce qui reste

- Un avoir plus grand que le reste de chaque facture à payer ne peut être que remboursé : il ne se répartit pas sur plusieurs factures.

---

## Le suivi des traitements automatiques (03/12/2026)

### Le principe

Chaque nuit à 2 h, le serveur analyse les opérations et compare les clients aux listes de sanctions. Jusqu'ici, un échec n'était visible que dans les journaux techniques. L'administration NTÊMO le voit maintenant dans **Supervision des opérations > Traitements automatiques**.

### Ce qu'on voit

- **L'état du traitement** : réussi, en cours, incomplet, en échec, interrompu, en retard (plus de 26 h sans exécution) ou jamais exécuté.
- **Les 30 dernières exécutions**, avec les EMF en échec et ceux dont seules les listes ont été contrôlées (registre non connecté).

### Les garanties

- **Confidentialité :** ni nombre d'alertes, ni nom de client, ni texte d'erreur n'est enregistré. NTÊMO ne voit toujours pas les alertes anti-blanchiment.
- **Seul le serveur écrit** ce suivi ; seuls le super administrateur et les administrateurs NTÊMO le lisent.
- **L'échec d'un EMF, ou du suivi lui-même, n'arrête pas** le traitement des autres EMF.

### Comment c'est vérifié

- 3 tests du serveur, 2 tests web, 1 test des règles de sécurité.
- Un parcours de 7 vérifications (`parcours-taches.mjs`), sur des exécutions simulées.

### Ce qui reste

- ~~**Un rappel sur le tableau de bord**~~ : fait. L'encadré « À surveiller aujourd'hui » signale aux administrateurs un traitement incomplet, en échec, interrompu, en retard ou jamais exécuté, avec un lien vers le suivi.
- **Prévenir par e-mail** : quand le service d'envoi sera choisi.

### Corrigé au passage

- **Comptes et opérations (portail EMF)** : le tableau des comptes de l'EMF débordait sur téléphone.
- **`parcours-avoirs.mjs`** dépendait du jour où les données de démonstration étaient créées.

---

## Les règles de tontine (03/12/2026)

### Ce qu'on a construit

**Administration NTÊMO > Offres et commissions > Règles de tontine** (TON-07). L'administrateur fixe les règles à proposer au créateur d'une nouvelle tontine, avec un exemple chiffré :

| Règle | Valeur provisoire | Limites |
|---|---|---|
| Pénalité par cotisation en retard | 5 % de la cotisation | 0 à 20 % |
| Délai de grâce | 2 jours | 0 à 6 jours (moins d'une semaine, la plus courte fréquence) |
| Retards avant de pouvoir proposer l'exclusion | 3 | 1 à 12 |

La pénalité est un pourcentage, pour rester proportionnée quelle que soit la cotisation. Une tontine, elle, garde un montant en FCFA, calculé à sa création.

### Les garanties

- **Les tontines existantes ne changent pas** : elles gardent les règles acceptées par leurs membres.
- **Seuls les administrateurs NTÊMO modifient** ces règles, avec une entrée au journal d'audit. La base refuse les valeurs hors limites.

### Comment c'est vérifié

- 2 tests web, 1 test des règles de sécurité, et un parcours de 5 vérifications (`parcours-regles-tontine.mjs`).

### Ce qui reste

- **À valider avec l'EMF et les futurs utilisateurs :** les trois valeurs et leurs limites.
- **L'application mobile** lira ces règles à la création d'une tontine. D'ici là, elles n'ont pas d'effet.

### L'ordre des parcours corrigé

`parcours-conformite.mjs` et `parcours-guichet.mjs` échouaient après `kyc` et `validations`, qui modifient leurs données de départ. Ils passent maintenant avant. `parcours-listes.mjs` attend le rechargement des alertes.

---

## Le scellement du journal d'audit (03/12/2026)

### Le principe

Les règles de sécurité empêchaient déjà de modifier le journal depuis le site. Restait le cas d'une personne ayant un accès direct à la base. Le serveur **scelle** maintenant chaque entrée : il calcule une empreinte de son contenu et de l'empreinte précédente. Modifier ou supprimer une entrée casse la chaîne (ADM-06, SFD-10).

### Ce qu'on voit

Dans **Journal d'audit > Contrôle d'intégrité** (super administrateur et auditeur) :
- **« Vérifier le journal »** contrôle toute la chaîne et situe chaque anomalie : entrée modifiée, entrée supprimée, sceau manquant ;
- **l'empreinte de tête** est à noter hors de la plateforme. Saisie à un contrôle suivant, elle doit se retrouver dans la chaîne ;
- **« Sceller les entrées en attente »** (super administrateur) protège les entrées antérieures au scellement. L'opération est inscrite au journal.

### Les choix et leurs limites

- **Le navigateur écrit toujours la modification et son entrée de journal ensemble.** Le sceau vient juste après, dans une collection à part que seul le serveur lit et écrit. Une entrée reste donc sans sceau quelques instants.
- **Une chaîne entièrement refaite** par un administrateur de la base paraît intacte. Seule l'empreinte notée auparavant la révèle : l'auditeur doit donc la noter à chaque contrôle.
- **Une fausse entrée ajoutée** directement en base est scellée comme les autres : le sceau prouve qu'une entrée n'a pas changé, pas qu'elle est vraie.
- **Le contrôle relit tout le journal** : il faudra le faire par périodes quand le volume sera important.

### Comment c'est vérifié

- 4 tests du serveur, 1 test des règles de sécurité.
- Un parcours de 5 vérifications (`parcours-journal.mjs`), qui falsifie réellement la base locale, jusqu'à refaire toute la chaîne.

### Pour la mise en ligne

- Le scellement demande les Cloud Functions, donc l'offre Blaze. Ensuite, sceller une fois les entrées existantes.

---

## Le design de l'administration (03/12/2026)

### Ce qu'on a fait

Toutes les pages de l'administration partagent maintenant les mêmes formes. Le portail EMF et l'espace Audit utilisent la même feuille de style : ils en profitent aussi.

- **Mise en page :** le contenu et la barre du haut ont les mêmes bords sur grand écran. Chaque bloc d'une page est séparé du suivant par le même espace.
- **Menu :** les entrées de l'administration sont rangées dans trois menus déroulants : « Partenaires et revenus », « Suivi » et « Plateforme ». Celui de la page ouverte est déroulé ; les autres s'ouvrent d'un clic. La barre du haut indique la page ouverte.
- **Cartes d'indicateurs :** un seul composant (`CarteIndicateur`) : grande icône ronde colorée, titre, valeur, précision. La couleur suit la place dans la grille ; le rouge signale une alerte. Sur téléphone, il y en a deux par ligne.
- **Tableaux :** avatar aux initiales, statut avec un point de couleur, actions en icônes rondes (le libellé s'affiche au survol et reste lu par les lecteurs d'écran). Pages de 10 lignes pour les EMF, le personnel, les réclamations, les ambassadeurs et les listes.
- **Tableau de bord complet, rangé en onglets :**
  1. Vue d'ensemble : chiffres clés, « À surveiller aujourd'hui » (une tuile par alerte, les urgentes d'abord, six visibles puis un bouton), une courbe et un graphique en bâtons ;
  2. Statistiques, par thème : argent, clients, réclamations (courbes, bâtons, barres) ;
  3. Partenaires : un seul tableau par EMF, du plus gros encours au plus petit, et les meilleurs ambassadeurs ;
  4. Activité : sept cartes de suivi, les dernières opérations et réclamations.

  Règle de tri : un élément reste s'il aide à décider ou à agir. Retirés, car déjà dans leur page : équipe et accès, dernières actions du journal, offres, documents légaux, listes de contrôle.

  Si une source ne répond pas, la place de ses graphiques reste visible avec l'explication (avant, ils disparaissaient).
  Chaque section ne s'affiche que pour les rôles qui y ont droit ; une source en panne n'affecte que ses chiffres. Les dossiers KYC et les alertes anti-blanchiment n'y figurent pas : ils sont réservés aux EMF et aux auditeurs.
- **Filtres :** une barre commune (`web/src/components/Filtres.tsx`), avec « Réinitialiser » dès qu'un filtre est actif.
  - Tableau de bord : EMF et période, gardés dans l'adresse et valables pour tous les onglets. Raccourcis (7 ou 30 jours ; 3, 6 ou 12 mois) ou calendrier « du … au … », 12 mois au plus (`resoudrePeriode`). `registreIndicateurs` accepte `nbMois` (1 à 12 ; 6 par défaut) et, au jour près, `du` et `au`. Les revenus facturés vont par mois entiers ; l'encours et les alertes restent toujours à ce jour. Les meilleurs ambassadeurs et les cartes de suivi ne suivent pas la période.
  - Champs de date : un clic ouvre le calendrier (`PeriodeFiltre`).
  - Recherche globale en haut du tableau de bord, avec les filtres et au-dessus des onglets : pages, EMF, réclamations, factures, ambassadeurs, personnel, selon le rôle et l'EMF choisi ; sans accents ni majuscules. Un lien poursuit la recherche dans les opérations (côté serveur).
  - Réclamations : EMF, catégorie, priorité, période. Factures : numéro, EMF, statut, date d'émission. Relevés : EMF, statut.
  - Ambassadeurs : recherche, statut. Personnel : rôle en plus. Traitements : résultat, période. Rapprochements : 7, 30 ou 90 jours.
  - Journal d'audit : période filtrée par la base, donc sur tout l'historique. Les filtres par action et par acteur portent sur les lignes chargées.
  - Parcours : `parcours-filtres.mjs`.
- **Pages réorganisées :** EMF (indicateurs et filtre par statut), Listes (import CSV ouvert à la demande), Journal d'audit (onglets « Entrées » et « Contrôle d'intégrité »).
- **États vides et chargements :** `EtatVide` (ce qui manque, pourquoi, l'action possible) et `Chargement`, dans `web/src/components/EtatVide.tsx`.
- **Données illisibles :** si un administrateur ne peut pas lire une source (clients, tontines…), une alerte urgente la nomme. Avant, la section disparaissait sans explication.
- **Lisibilité :** textes verts et textes blancs sur fond bleu plus contrastés, en clair et en sombre. Les graphiques n'ont plus de dégradé : une série, une couleur.

### Comment le vérifier

Ouvrir `/admin` en grand écran, en 1280 px et sur téléphone, en clair et en sombre : aucune page ne doit déborder en largeur. Les tableaux larges défilent dans leur cadre.

---

## La mise en ligne du serveur (04/12/2026)

### Ce qui est en place
- **Offre Blaze** activée, avec un budget d'alerte de 10 $ par mois. Ce budget envoie un e-mail mais **ne bloque pas les dépenses**. Essai Google Cloud : 300 $ de crédit, valables jusqu'au **3 mars 2027** environ.
- **Storage** : bucket `project-11ec6340-9952-4350-aed.firebasestorage.app`, en **africa-south1**, avec nos règles publiées. Storage est autorisé à lire Firestore pour les règles des pièces jointes.
- **Cloud SQL** : instance `ntemo-registre`, avec ces réglages :
  - **édition et version** : Enterprise, PostgreSQL 18 ;
  - **machine** : db-f1-micro (1 vCPU partagé), 10 Go de SSD, une seule zone, en **africa-south1** ;
  - **sauvegardes** : quotidiennes, avec récupération à un instant donné ;
  - **sécurité** : protection contre la suppression, connexions SSL uniquement, IP publique **sans aucun réseau autorisé**.
  Coût affiché : environ 0,01 $ par heure.
- **Base** `ntemo`, nom de connexion `project-11ec6340-9952-4350-aed:africa-south1:ntemo-registre`.
- **Serveur** : 49 Cloud Functions, toutes en africa-south1 sauf le réveil de nuit (voir plus bas).
- **Registre** : les 5 fichiers SQL ont été appliqués avec `outils/migrer.ts`.
- **Site web** : en ligne sur https://project-11ec6340-9952-4350-aed.web.app (Firebase Hosting). Le tableau de bord lit le vrai registre, qui est encore vide.

### Comment le serveur joint le registre
- **En ligne**, le serveur passe par le **connecteur Cloud SQL** : la connexion est chiffrée, et l'accès est accordé au compte de service du serveur (rôle « Client Cloud SQL »). Aucun réseau n'est ouvert sur l'instance.
- **Le nom de l'instance** est dans `serveur/.env.project-11ec6340-9952-4350-aed`, qui ne contient aucun secret.
- **Le mot de passe** est dans **Secret Manager**, sous le nom `REGISTRE_MDP`. Il n'est écrit nulle part dans le code.
- **En local**, rien ne change : `REGISTRE_URL` est écrite par `outils/pg-dev.ts` dans `serveur/.env.local`.

### Les pièges rencontrés
- **L'essai gratuit de Cloud SQL (30 jours)** crée une grosse instance Enterprise Plus, qui devient très chère, ou s'arrête, à la fin de l'essai. Il faut passer par « Instances », puis « Créer une instance », choisir l'édition **Enterprise** et le préréglage **Bac à sable**, puis réduire la machine.
- **Cloud Scheduler n'existe pas en africa-south1.** L'analyse de nuit est donc coupée en deux :
  - `lbcReveilNuit`, en **europe-west1**, publie à 2 h (heure de Brazzaville) un signal vide sur le sujet Pub/Sub `lbc-analyse-nuit` ;
  - `lbcAnalyserNuit`, en **africa-south1**, reçoit ce signal et fait l'analyse.
  Aucune donnée ne passe par l'Europe, et le réveil n'a pas accès au mot de passe.
- **Le compte de service du serveur** (`990796794350-compute@developer.gserviceaccount.com`) **n'avait aucun rôle** : l'organisation Google bloque les droits automatiques. Nous lui avons donné **Éditeur** et **Client Cloud SQL**. Le rôle Éditeur est large : il est à réduire plus tard, avec un compte de service dédié.
- **Au premier déploiement**, les fonctions déclenchées par Firestore ou Pub/Sub échouent, le temps que Google donne ses droits au service Eventarc. Il suffit de les redéployer après quelques minutes.

### Ce qui reste
- **Sceller une fois** les anciennes entrées du journal d'audit, depuis le site.
- **Configurer les secrets des opérateurs** (`WEBHOOK_SECRET_MTN`, `WEBHOOK_SECRET_AIRTEL`) avec les comptes sandbox. D'ici là, les webhooks répondent « indisponible ».
- **Avant le 3 mars 2027**, passer à un compte de facturation payant, sinon les services s'arrêtent.
- **Réduire les droits** du compte de service du serveur.

---

## L'application mobile, lot 1 : inscription et identité (05/12/2026)

L'application Flutter (`mobile/`) n'est plus une maquette : un client peut s'inscrire et faire vérifier son identité, et le portail EMF reçoit son dossier.

### Le circuit complet
1. **Connexion par SMS** (Firebase Auth, numéro congolais saisi librement : « 06 123 45 67 »). Le premier passage crée le compte.
2. **Inscription** : le client choisit son EMF parmi les EMF actifs, puis donne son identité. Il lit et accepte les **CGU** et la **politique de confidentialité publiées** dans l'administration. Le serveur (`clientInscrire`) contrôle tout (majorité, EMF actif, versions publiées, code de parrainage, numéro déjà utilisé), crée la fiche au **niveau 1** et enregistre les consentements et le journal.
3. **Vérification d'identité** : photos de la pièce et selfie. Elles partent dans Storage, sous `kyc/{emf}/{client}/{dossier}/`, puis le dossier est envoyé (`clientSoumettreKyc`). Le serveur vérifie que chaque photo a bien été reçue.
4. **Portail EMF** : le dossier apparaît dans « Dossiers à traiter », avec les photos. Le gestionnaire valide et saisit le numéro du compte d'épargne.
5. **Retour dans l'application**, sans la recharger : niveau 2, compte d'épargne affiché sur l'accueil. Un refus ou une demande de complément s'affiche avec le motif, et le client peut envoyer un nouveau dossier.

### Les choix de sécurité
- **Un client n'a aucun droit particulier dans son jeton** (ni rôle, ni EMF). Son EMF est dans sa fiche, ce qui évite qu'il soit pris pour du personnel de l'EMF par les règles.
- **Le client n'écrit jamais directement** sa fiche ni son dossier : tout passe par le serveur, qui contrôle et journalise. Il peut seulement déposer ses photos dans son propre dossier : images de moins de 5 Mo, qui ne peuvent être ni remplacées ni supprimées.
- **Les règles vérifiées par l'application** (`mobile/lib/services/regles.dart`) servent seulement à répondre plus vite. Le serveur refait tous les contrôles.

### Ce que le test a révélé
- **Les écrans ouverts par-dessus l'accueil n'avaient pas accès à la fiche du client.** Le suivi de la session est maintenant placé au-dessus du navigateur. Un test empêche que le problème revienne.
- **Les libellés des champs n'étaient pas reliés aux champs** : un lecteur d'écran ne savait pas les nommer. C'est corrigé, et le bouton « … » a maintenant un nom.
- **Dans l'émulateur, le serveur cherchait les photos dans l'ancien bucket** (`.appspot.com`). Le bucket est maintenant indiqué explicitement.

### À faire avant la mise en ligne de l'application
- **Déployer** les nouvelles fonctions et les règles Firestore (voir plus bas).
- **SMS réels sur Android** : ajouter les empreintes SHA-1 et SHA-256 de l'application dans la console Firebase, puis télécharger de nouveau `google-services.json`. Activer App Check (Play Integrity). Sans cela, la connexion par SMS échoue sur un vrai téléphone.
- **Publier les vrais CGU et la vraie politique de confidentialité** (relues par le juriste). Tant qu'aucune version n'est publiée, l'application affiche « Inscriptions bientôt ouvertes ».
- **Lot suivant** : solde et historique, dépôts et retraits, coffres, tontines et collectes.

---

## L'application mobile, lot 2 : solde, historique, dépôts et retraits (05/12/2026)

L'accueil affiche maintenant le **vrai solde**, lu dans le registre : total, disponible, et argent placé dans les coffres. Il montre aussi les trois dernières opérations. Le client peut déposer et retirer par mobile money, et consulter tout son historique.

### Le circuit
1. **Saisie** : le client entre un montant ou choisit un montant proposé. Le numéro utilisé est **toujours son numéro vérifié** (règle LBC) ; l'opérateur s'en déduit (06 : MTN, 05 et 04 : Airtel).
2. **Récapitulatif** : les frais sont calculés par le serveur (`clientApercuArgent`), à partir de la grille de frais de l'EMF.
3. **Validation sur le téléphone** : l'opérateur demande au client son code secret. L'écran se met à jour tout seul : le solde est relu toutes les 4 secondes tant qu'une opération est en cours.
4. **Résultat** : « Dépôt reçu » ou « Retrait payé ». Si l'opérateur refuse, l'argent réservé pour un retrait est restitué, et l'historique le signale.

### Les contrôles du serveur
- `clientDeposer` et `clientRetirer` contrôlent dans le registre : compte ouvert (niveau 2), compte non gelé, plafonds du niveau KYC (montant par opération, solde maximum, cumuls du jour et du mois, nombre d'opérations par jour).
- **Idempotence** : chaque demande porte une référence tirée par l'application. Un double appui ou un réseau qui renvoie la demande ne crée pas une deuxième opération.
- **Au-delà du seuil de double validation** de l'EMF, un retrait n'est pas exécuté : il crée une demande dans « Validations » du portail EMF. L'application affiche « En attente de validation par votre EMF ».

### Limites actuelles
- **Les API MTN MoMo et Airtel Money ne sont pas branchées.** En ligne, le mobile money reste **fermé** et l'application affiche « Bientôt disponible ». Pour le brancher, il faut ouvrir les comptes sandbox des deux opérateurs.
- **Sur les émulateurs**, un simulateur d'opérateur (`simulateurOperateur`) remplace le téléphone : l'écran d'attente montre deux boutons, Refuser et Valider. Cette fonction refuse tout appel en ligne.
- **L'EMF doit créer ses grilles de frais** `DEPOT_MM` et `RETRAIT_MM` dans le portail. Sans grille, l'opération est refusée.
- **Un retrait accepté en double validation** est exécuté sans frais. Les fonds ne sont pas réservés pendant l'attente : si le solde a baissé entre-temps, l'exécution échoue.

---

## L'application mobile, lot 3 : les coffres (06/12/2026)

Le client peut créer des coffres d'épargne par objectif (maison, études, voyage…), y mettre de l'argent depuis son épargne et en retirer. L'accueil montre ses deux premiers coffres ; l'onglet « Coffres » les montre tous.

### Les règles
- **Un coffre est un sous-compte du compte d'épargne**, dans le registre. Mettre de l'argent dans un coffre ou en retirer est un virement interne, immédiat et gratuit : l'argent reste détenu par l'EMF.
- **Nombre de coffres** : celui de l'offre Gratuit (3 par défaut, réglable dans « Offres et commissions »). Les clients n'ont pas encore d'abonnement : tous sont à l'offre Gratuit.
- **Coffre libre** : retrait possible à tout moment, sans frais.
- **Coffre bloqué** jusqu'à une date : le blocage et la date ne changent plus (la base le refuse). Un retrait avant la date est un **déblocage anticipé** [RG-08] : le délai et les frais sont ceux fixés par l'EMF dans sa fiche (« Déblocage anticipé d'un coffre »), annoncés au client avant qu'il confirme. Pendant le délai, l'argent reste dans le coffre, aucun autre retrait n'est possible, et le client peut annuler gratuitement. Les frais vont à l'EMF.
- **Exécution des déblocages** : à la prochaine ouverture de l'application par le client, et chaque nuit (même signal que l'analyse LBC).
- **Clôture** : seulement d'un coffre vide.
- **Historique** : « Vers le coffre « Terrain » », « Déblocage anticipé du coffre « Terrain » »…

### Ce que le test a révélé
- **La carte d'un coffre était annoncée comme une barre de progression** par le lecteur d'écran, et ne pouvait pas être ouverte. Elle est maintenant annoncée comme un bouton (nom, montant, objectif, état), et un test le vérifie.

### Mise en ligne : l'ordre compte
1. **D'abord la base** : appliquer `sql/006_coffres.sql` au registre en ligne avec `outils/migrer.ts` (voir « Registre » plus bas). Sans cela, l'écran de l'argent du client tombe en erreur.
2. **Ensuite les fonctions** : `clientCompte`, `clientCreerCoffre`, `clientAlimenterCoffre`, `clientRetirerCoffre`, `clientAnnulerDeblocage`, `clientCloturerCoffre`, `coffresDeblocagesNuit`.

Sur le poste de développement, la base locale existante se met à jour de la même façon : `REGISTRE_URL="postgresql://postgres@localhost:5433/ntemo" node outils/migrer.ts`.

### Plus tard
- Versements programmés vers un coffre (chaque semaine, chaque mois).
- Coffres partagés entre plusieurs personnes [COF-05] et rémunération des coffres bloqués [COF-06].

---

## L'application mobile, lot 4 : les tontines (09/12/2026)

Le client peut créer une tontine, inviter ses proches avec un code, verser sa garantie et cotiser depuis son épargne. Chaque cagnotte part toute seule vers le bénéficiaire du tour. L'onglet « Tontines » liste ses tontines ; l'accueil montre sa prochaine cotisation. Le portail de l'EMF suit les mêmes tontines (supervision, litiges), sans changement de son côté.

### Les règles
- **Créer une tontine** : selon l'offre Gratuit (droit « Créer une tontine », `CREER_TONTINE_MAX`). **S'il n'est pas réglé, il vaut 0** : les clients peuvent seulement rejoindre. Pour le pilote, mettre 1 dans « Offres et commissions ».
- **Le créateur choisit** le nom, la cotisation (500 à 1 000 000 FCFA), la fréquence (semaine, quinzaine, mois), le nombre de membres (3 à 20), l'ordre de passage (ordre d'arrivée ou tirage au sort vérifiable). **La plateforme fixe le reste** : garantie = une cotisation, commission de l'EMF (règle « Tour de tontine », 1 % par défaut), délai de grâce et pénalité de retard (« Règles des tontines » de l'administration : 2 jours, 5 % de la cotisation).
- **Invitation** : un code de 8 caractères à partager (SMS, WhatsApp). La personne voit la tontine et son règlement, l'accepte, puis **le créateur accepte ou refuse** sa demande. Il voit le nom et le numéro de la personne. Seuls les clients du même EMF peuvent rejoindre.
- **Démarrage** par le créateur : au moins 3 membres, **toutes les garanties versées**, une date de premier tour dans les 60 jours. Avec le tirage au sort, l'ordre est tiré à ce moment et la graine est affichée aux membres. Ensuite, plus personne ne rejoint ni ne quitte.
- **Avant le démarrage**, un membre peut partir (sa garantie lui est rendue). Le créateur peut annuler : toutes les garanties sont rendues.
- **Cotiser** : depuis l'épargne, à partir de 7 jours avant la date du tour. Quand toutes les cotisations d'un tour sont réunies et que la date est venue, **la cagnotte est versée au bénéficiaire**, moins la commission de l'EMF.
- **Retard** : passé le délai de grâce, **la garantie du retardataire paie à sa place**, et le tour peut partir. Le membre doit ensuite reconstituer sa garantie (l'application le lui demande).
- **Fin de cycle** : les **pénalités** (une par retard) sont **retenues sur la garantie, pour l'EMF** (décision du 09/12/2026), et le reste est rendu sur l'épargne.
- **Le cycle avance tout seul** : à chaque ouverture de l'application par un membre, après chaque cotisation et chaque nuit (même signal que l'analyse LBC).
- **L'argent** est dans le registre : un compte « groupe » et un compte « garanties » par tontine, et chaque mouvement est une opération comptabilisée. Les paiements sont recopiés dans Firestore pour l'affichage. Historique du client : « Garantie de tontine », « Cotisation de tontine », « Tour de tontine reçu », « Garantie restituée ».

### Ce que le test a révélé
- **Une pénalité retenue n'était pas déduite de la garantie** dans le calcul du cycle (moteur partagé avec le portail) : corrigé dans les deux copies, qui restent identiques (un test le vérifie).
- **Un double versement d'un tour** donnait « Solde insuffisant » : le message est maintenant « Ce tour a déjà été versé ».
- **Pendant la préparation, la cagnotte affichée** était calculée sur les membres déjà inscrits au lieu du nombre prévu : corrigé.
- **Le portail supposait qu'une tontine a toujours une date de début** : une tontine annulée avant son démarrage n'en a pas. Il l'affiche maintenant sans calculer de cycle.
- **À savoir** : la garantie valant une cotisation, quand elle couvre un retard elle est entièrement utilisée. Les pénalités ne peuvent alors être retenues que si le membre l'a reconstituée. Sinon, elles restent affichées comme dues, sans être prélevées.

### Mise en ligne : l'ordre compte
1. **D'abord la base** : appliquer `sql/007_tontines.sql` au registre en ligne avec `outils/migrer.ts`.
2. **Ensuite les fonctions** : `clientTontines`, `clientCreerTontine`, `clientApercuTontine`, `clientRejoindreTontine`, `clientDeciderMembre`, `clientVerserGarantie`, `clientQuitterTontine`, `clientDemarrerTontine`, `clientCotiser`, `tontinesNuit`.
3. **Puis le site web** (affichage des tontines sans date de début).
4. **Enfin**, dans « Offres et commissions », régler « Créer une tontine » de l'offre Gratuit (1 pour le pilote).

### Plus tard
- ~~Exclusion d'un membre après plusieurs retards~~ : faite (24/12/2026).
- ~~Cotisations programmées~~ : prélèvement automatique fait (24/12/2026). ~~Rappels avant la date du tour~~ : faits (notifications, 23/12/2026).
- Pénalités non couvertes par la garantie : à décider (prélèvement sur l'épargne, ou suivi par l'EMF).

---

## L'application mobile, lot 5 : la sécurité du compte (09/12/2026)

Mise en conformité avec le cahier des charges (SEC-01 à SEC-06, CPT-03). Avant ce lot, le code SMS suffisait : une fois connecté, le téléphone ouvrait le compte sans rien demander, et aucune opération ne demandait de code.

### Ce qui change pour le client
- **Code PIN** : après l'inscription (ou à la première ouverture pour un client déjà inscrit), il choisit un code de 4 ou 6 chiffres. Les codes trop simples sont refusés (1111, 1234, 9876…).
- **Le code est demandé** à chaque ouverture de l'application, après **5 minutes** sans toucher l'écran ou en arrière-plan, et **avant chaque opération qui fait sortir de l'argent** : retrait mobile money, retrait d'un coffre, cotisation et garantie de tontine.
- **Empreinte ou visage** (téléphone seulement, pas dans un navigateur) : à activer dans « Sécurité du compte », avec le code PIN. Elle ouvre l'application ; le code PIN reste demandé pour les opérations.
- **5 codes erronés : compte bloqué**, même avec l'empreinte ou depuis un autre appareil. L'argent reste en sécurité.
- **Code oublié ou compte bloqué** : nouveau code SMS, puis date de naissance et, si l'identité est vérifiée, numéro de la pièce d'identité du dossier. Le client choisit alors un nouveau code. Après 5 erreurs d'identité, seule l'agence peut débloquer.
- **« Sécurité du compte »** : empreinte, changement du code, liste des appareils (avec « Déconnecter » pour un autre appareil), et les 20 dernières connexions et alertes (code erroné, nouvel appareil, blocage…).
- **Nouvel appareil** : signalé dans les connexions et au journal d'audit. **Un appareil déconnecté à distance** ne peut plus rien faire jusqu'à une nouvelle connexion par SMS.

### Comment c'est protégé
- Le code PIN n'est jamais gardé en clair : le serveur garde seulement une empreinte (scrypt avec sel) dans `securite_clients/{uid}`. Ce document et ses sous-collections (appareils, connexions) sont illisibles par l'application ; seul le serveur y accède.
- Le téléphone garde seulement son identifiant d'appareil et, si l'empreinte est activée, une clé tirée au hasard. Ils sont dans le coffre du système (Keystore, Trousseau). Le serveur ne garde que l'empreinte de cette clé.
- Le compteur d'échecs, le blocage et la fraîcheur du code SMS (moins de 10 minutes pour réinitialiser) sont vérifiés par le serveur, pas par l'application.
- Journal d'audit : nouvel appareil, déconnexion à distance, changement de code, blocage, réinitialisation.

### Tests
- Serveur : règles du code PIN, empreinte et comparaison à temps constant (`securiteClient.test.ts`).
- Application : 15 tests (choix du code, ouverture, inactivité, blocage, empreinte, réinitialisation, code demandé avant une opération).
- Parcours `parcours-securite-mobile.mjs` : premier passage, codes erronés, empreinte, nouvel appareil, déconnexion à distance, changement de code, blocage pendant un retrait, réinitialisation, journal d'audit. Les parcours argent, coffres et tontines présentent maintenant le code PIN ; les parcours dans la vraie application saisissent le code sur le pavé.

### Ce que le test a révélé
- **Les touches du pavé ne répondaient pas au lecteur d'écran** (TalkBack, VoiceOver) : l'action de toucher était retirée avec le reste de la description. Corrigé, et un test le vérifie.
- **Après le déverrouillage, plus aucun écran ne s'ouvrait** dans l'application web : l'écran du code PIN partageait un élément interne de navigation avec l'application. Corrigé ; un test reproduit le cas.

### Mise en ligne : en même temps
Les fonctions exigent désormais le code PIN pour les retraits, cotisations et garanties : **une application d'avant ce lot ne peut plus faire ces opérations**. Mettre en ligne les fonctions et l'application ensemble :
1. **Les fonctions** : les 9 nouvelles (`clientEnregistrerAppareil`, `clientDefinirPin`, `clientDeverrouiller`, `clientChangerPin`, `clientReinitialiserPin`, `clientActiverBiometrie`, `clientDesactiverBiometrie`, `clientSecurite`, `clientDeconnecterAppareil`) et les 4 modifiées (`clientRetirer`, `clientRetirerCoffre`, `clientCotiser`, `clientVerserGarantie`).
2. **Puis l'application.** Sur Android, elle utilise maintenant le thème AppCompat et la permission d'empreinte ; sur iOS, le texte de Face ID est ajouté.

### Plus tard
- ~~Code PIN pour les contributions et les retraits de collectes~~ : fait au lot 6.
- ~~Déblocage par l'agence depuis le portail EMF, après 5 erreurs d'identité~~ : fait.
- ~~Notification au client quand un nouvel appareil se connecte~~ : faite (notifications, 23/12/2026).

---

## L'application mobile, lot 6 : les collectes (09/12/2026)

L'onglet « Collectes » remplace « Cotisations » (COT-01 à COT-06). Une collecte réunit de l'argent pour un événement (mariage, deuil, projet…) ; elle est tenue par un **trésorier** (son créateur) et un **validateur** qu'il choisit.

### Ce qui change pour le client
- **Créer une collecte** : tout client vérifié peut le faire, sauf si son offre l'interdit (droit « participer aux collectes » désactivé). Titre, catégorie, description, objectif et date de clôture facultatifs, et le **numéro du validateur** : un client vérifié du même établissement, autre que le trésorier. Le trésorier choisit aussi si le total est visible des contributeurs.
- **Code à partager** (8 caractères) : les proches le saisissent dans « Contribuer avec un code », voient la collecte, puis versent depuis leur épargne avec leur **code PIN**. Ils peuvent rester anonymes pour les autres membres.
- **Retrait** : le trésorier demande un montant (code PIN) ; il est versé sur **son épargne**, la commission de l'établissement est prélevée en plus sur la collecte. Le validateur voit « N retrait(s) à valider », puis approuve (code PIN) ou refuse avec un motif. Un seul retrait en cours à la fois.
- **Au-delà du seuil de double validation de l'établissement**, l'approbation du validateur ne suffit pas : la demande part dans « Validations » du portail EMF (expire après 48 h). L'argent n'est versé qu'après la signature de l'EMF ; un refus ou une expiration annule le retrait.
- **Clôture** par le trésorier : plus de contributions ; la collecte passe « Soldée » quand tout a été retiré.

### Comment c'est protégé
- L'argent ne quitte jamais le registre financier : chaque collecte a son compte de groupe, alimenté depuis l'épargne des contributeurs et vidé vers l'épargne du trésorier (opération `RETRAIT_COLLECTE`, commission en produits de l'établissement).
- Le serveur vérifie les rôles, les soldes, le code PIN et l'unicité des opérations (référence de l'application). Un contributeur ne voit ni le solde ni les retraits ; il ne voit le total que si le trésorier l'a permis.
- Journal d'audit pour la création, les contributions, les demandes et décisions de retrait, la clôture.
- Les collectes créées dans l'application sont aussi celles du portail EMF (même modèle de données).

### Tests
- Serveur : règles de saisie, identifiants, commission, mouvements dans le registre (`collectes.test.ts`) ; 142 tests au total.
- Application : 8 tests (fiche selon le rôle, retrait à valider, maximum avec la commission, solde insuffisant, formulaire de création).
- Parcours `parcours-collectes-mobile.mjs` (appels de l'application) : création et refus, contributions avec code PIN, anonymat, refus et paiement d'un retrait, double validation par l'EMF (approbation et refus), clôture puis « Soldée », total masqué, journal d'audit.
- Parcours `parcours-collectes-app.mjs` (vraie application) : Awa crée la collecte, Dan contribue avec le code, Awa demande un retrait, Ben l'approuve ; 24 800 FCFA restent dans la collecte.

### Ce que le test a révélé
- **Une fiche rouverte affichait d'anciens montants** si la liste n'avait pas fini de se recharger : la fiche se met maintenant à jour dès son ouverture.
- **Le champ « Numéro du validateur » faisait échouer l'arbre d'accessibilité** (lecteur d'écran) à cause de son préfixe +242. Corrigé ; un test le vérifie.

### Mise en ligne
1. **Les fonctions** : les 7 nouvelles (`clientCollectes`, `clientCreerCollecte`, `clientApercuCollecte`, `clientContribuer`, `clientDemanderRetrait`, `clientDeciderRetrait`, `clientCloturerCollecte`) et `onValidationApprouvee` (modifiée).
2. **Puis l'application.**

## L'application mobile, lot 7 : la connexion sans SMS (09/12/2026)

Le code SMS disparaît (voir `docs/decisions/002-connexion-clients.md`, qui explique l'écart avec KYC-01 et SEC-01).

### Ce qui change pour le client
- **Se connecter** : numéro de téléphone et mot de passe, ou « Continuer avec Google ». Un test anti-robot (Cloudflare Turnstile) est demandé à chaque fois.
- **Créer un compte** : le client choisit son établissement, remplit ses informations et un mot de passe (sauf avec Google), passe le test anti-robot, puis valide. Avec Google, il saisit aussi son numéro.
- **Mot de passe oublié** : numéro, date de naissance et, si l'identité est vérifiée, numéro de la pièce d'identité. Après 5 erreurs, l'agence. Le même chemin sert au code PIN oublié.
- **Changer son mot de passe** : dans « Sécurité ».
- **Le numéro est confirmé par l'établissement** : l'agent coche une case en validant le dossier KYC. Avant, aucune opération d'argent.

### Comment c'est protégé
- Le mot de passe est vérifié par le serveur (empreinte scrypt). 5 erreurs suspendent la connexion 15 minutes. Un numéro inconnu prend le même temps de réponse et reçoit le même message qu'un mauvais mot de passe.
- Un numéro ne peut appartenir qu'à un seul compte (`telephones_clients`, écrit dans la même transaction que la fiche).
- Chaque jeton Turnstile est vérifié auprès de Cloudflare, pour la bonne action, et ne sert qu'une fois.
- Les règles Firestore refusent de valider un dossier sans la confirmation du numéro.
- Réinitialiser le mot de passe déconnecte les autres appareils. Réinitialiser le code PIN exige une connexion de moins de 10 minutes (sinon « Me reconnecter »).

### Tests
- Serveur : 147 tests (dont la vérification Turnstile et le compteur d'erreurs). Règles Firestore : 101 tests. Application : 62 tests.
- Nouveau parcours `parcours-connexion-mobile.mjs` : création de compte, numéro déjà pris, robot refusé, mauvais mot de passe puis suspension, mot de passe oublié, Google.
- Tous les parcours de l'application ont été adaptés (connexion par mot de passe).
- En mode émulateur, aucun appel à Cloudflare : tout jeton est accepté, sauf `robot`. Les clients de démonstration se connectent avec leur numéro et le mot de passe `demo1234`.

### Mise en ligne
1. **Cloudflare** : créer un widget Turnstile (domaines du site et `localhost`), puis enregistrer son secret : `firebase functions:secrets:set TURNSTILE_SECRET`.
2. **Firebase Auth** : activer le fournisseur Google.
3. **IAM** : donner au compte de service des fonctions le rôle `roles/iam.serviceAccountTokenCreator` (jetons de connexion).
4. **Les fonctions** (nouvelles : `clientCreerCompte`, `clientConnexion`, `clientReinitialiserMotDePasse`, `clientChangerMotDePasse` ; modifiées : `clientInscrire`, `clientEmfDisponibles` et celles de la sécurité), **les règles Firestore** et **le portail**.
5. **L'application**, compilée avec `--dart-define=TURNSTILE_SITE_KEY=…` et `--dart-define=GOOGLE_CLIENT_ID_SERVEUR=…`.

## L'application mobile : écran de démarrage et pages d'accueil (09/12/2026)

D'après les maquettes de l'écran de lancement et des 3 pages d'accueil.

- **Démarrage** : le logo au centre d'un écran blanc (écran imposé par Android), puis l'**écran de lancement** : logo, nom, slogan et une barre (du bleu au vert) qui se remplit en **5 secondes**. L'écran n'apparaît qu'une fois le logo chargé : le logo est là, net, dès la première image. Les photos de l'accueil se chargent pendant ce temps. Nouvelle **icône de l'application**.
- **3 pages d'accueil** : épargne par objectifs, tontines et collectes, dépôts et retraits sécurisés. Les textes et les cartes d'exemple sont dessinés dans le code (lisibles par le lecteur d'écran, nets sur tous les écrans).
  - **Défilement automatique** toutes les 4,5 secondes, en boucle. On peut aussi les faire glisser dans les deux sens ; le défilement s'arrête pendant le glissement. Le point de la page affichée se remplit jusqu'au passage à la suivante. Avec un lecteur d'écran, pas de défilement automatique.
  - **Animations d'entrée** : les cartes arrivent l'une après l'autre, le titre et le texte glissent, la photo avance doucement.
  - **Pas de logo en haut des pages** : il vient d'être montré par l'écran de lancement.
  - **Un seul bouton, « Commencer »**, fixe en bas et identique sur toutes les pages. Il mène à la connexion, où l'on trouve aussi « Continuer avec Google » et « Créer mon compte ».
- **Écarts volontaires avec les maquettes** :
  - « Collectes » au lieu de « cotisations » (le nom de l'onglet) ;
  - pas de « rappels automatiques », qui n'existent pas encore ;
  - une date sans année ;
  - la mention de l'établissement de microfinance agréé ;
  - « NTÊMO » avec l'accent ;
  - des montants cohérents entre eux.
- **Images provisoires** : le logo et les photos sont découpés dans les maquettes (`mobile/assets/marque/`). Il faudra les remplacer par les fichiers d'origine : logo sur fond transparent, photos seules en haute définition. Les noms des fichiers ne changent pas.
- Un « accueil à essayer » (démonstrations interactives, sans photos) a été essayé puis écarté : on garde le style des maquettes.
- Tests : 5 nouveaux tests (défilement automatique et en boucle, glissement, « Commencer » vers la connexion, absence de débordement sur 3 tailles d'écran de 320 × 568 à 412 × 915, écran de chargement).
- Parcours : ils attendent le chargement de la page puis un texte visible, et non plus « réseau inactif ». Avec l'animation continue de l'accueil, Chrome ne déclare jamais le réseau inactif.

---

## L'application mobile : connexion et inscription dans le style de l'accueil (09/12/2026)

Les formulaires reprennent le style des pages d'accueil. Rien ne change dans ce qui est envoyé au serveur ni dans les contrôles.

- **Style commun** (`mobile/lib/core/widgets/formulaire_marque.dart`) :
  - fond blanc et courbes bleu et vert en haut à gauche ;
  - titre bleu avec un mot en vert (« Connexion à votre **compte** », « Mot de passe **oublié** ») ;
  - champs arrondis sur fond gris clair, avec une icône, et un bord bleu quand le champ est actif ;
  - bouton principal bleu en pilule, avec une flèche, et un indicateur pendant l'envoi ;
  - « Continuer avec Google » en pilule blanche, avec le vrai logo « G » de Google (dessiné dans le code, net à toutes les tailles) ;
  - erreurs dans un bandeau rouge clair.
- **Connexion** et **mot de passe oublié** : mêmes champs qu'avant, dans ce style.
- **Inscription en 3 étapes** au lieu d'une longue page, avec une barre de progression (« Étape 1 sur 3 ») :
  1. **Votre compte** : Google, ou numéro, mot de passe et confirmation ;
  2. **Votre identité** : nom, prénoms, date de naissance, sexe, ville, quartier, profession ;
  3. **Finaliser** : établissement, code de parrainage, conditions, test anti-robot, « Ouvrir mon compte ».

  Chaque étape est vérifiée avant de passer à la suivante (numéro et mot de passe, puis champs obligatoires, date de naissance et âge). « Retour » (et le bouton retour d'Android) ramène à l'étape précédente, en gardant ce qui a été saisi. Le test anti-robot n'apparaît qu'à la dernière étape.
- Tests : le test de l'inscription suit les 3 étapes (erreurs à chaque étape, retour sans perte, conditions, robot). Le parcours de l'application remplit l'inscription étape par étape et prend une capture de chacune (`app-01a`, `app-01b`, `app-01`).

> Le lendemain, l'inscription en 3 étapes a été remplacée par une inscription courte (section suivante).

---

## Inscription courte, puis ouverture du compte d'épargne (10/12/2026)

Le détail et les raisons sont dans la [décision 003](decisions/003-inscription-progressive.md).

- **« Commencer » mène à la création du compte**, qui tient en un écran : numéro, mot de passe (ou Google), prénom, date de naissance, code de parrainage (facultatif, affiché à la demande), conditions, test anti-robot.
- **Le client relit son numéro** dans une fenêtre « Vérifiez votre numéro » avant l'envoi.
- Il entre au **niveau 1, sans établissement**. L'accueil l'invite à « Ouvrir votre compte d'épargne ».
- **Ouverture du compte d'épargne en 2 étapes** :
  1. **Vos informations** : établissement, nom, prénoms, date de naissance (reprise de l'inscription), sexe, ville, quartier, profession ;
  2. **Votre pièce et vos photos**, avec un rappel de l'identité saisie, modifiable.
- **Serveur** :
  - `clientCreerCompte` et `clientInscrire` acceptent le formulaire court. L'ancien formulaire complet reste accepté.
  - `clientSoumettreKyc` reçoit `identite`, vérifie que l'établissement accepte de nouveaux clients, puis complète la fiche et crée le dossier dans la même transaction.
  - L'identité n'est modifiable que tant que le compte d'épargne n'est pas ouvert.
- **Tests** :
  - serveur : 149 tests (inscription courte, ancien formulaire, validation de l'identité) ;
  - application : 71 tests (inscription d'un écran, relecture du numéro, parrainage, inscriptions fermées sans conditions, identité en 2 étapes) ;
  - parcours `app-mobile` : de « Commencer » à la validation par l'EMF ;
  - `mobile-client` et `connexion-mobile`, qui utilisent l'ancien formulaire : toujours conformes.
- **Déploiement** : les fonctions `clientCreerCompte`, `clientInscrire` et `clientSoumettreKyc` **avant** la nouvelle version de l'application.

### En-tête en courbe (10/12/2026)

- **Écrans concernés** : connexion, création du compte et mot de passe oublié.
- **L'en-tête** :
  - une bande bleue en dégradé, au bord inférieur en vague, soulignée d'un liseré vert ;
  - un médaillon avec une icône propre à chaque écran (cadenas, ajout de personne, clé) ;
  - des cercles décoratifs très légers ;
  - le bouton retour en blanc translucide ;
  - pas de logo : il vient d'être montré par l'écran de lancement.
- **Sous l'en-tête** : le titre et le sous-titre sont centrés, et les icônes de la barre d'état passent en blanc.
- **Création du compte** : le lien « Déjà un compte ? Se connecter » est maintenant sous le titre, visible sans défiler, même quand l'inscription est fermée.
- **Parcours** : ceux qui se connectent (`outils-app.mjs`) passent par ce lien, puisque « Commencer » ouvre la création du compte.

### Inscriptions fermées : le dire clairement (10/12/2026)

- **Pourquoi l'inscription peut être fermée** : le client accepte une version précise des CGU et de la politique de confidentialité. Tant qu'elles ne sont pas **publiées** (un brouillon ne suffit pas), le serveur refuse toute inscription. C'est voulu.
- **Portail** : sur le tableau de bord de l'administration, deux alertes urgentes, chacune avec un lien vers la page où agir :
  - « Inscriptions fermées dans l'application », qui indique les textes à publier ;
  - « Aucun EMF ouvert », quand aucun EMF n'est au statut Actif (dans ce cas, aucun compte d'épargne ne peut s'ouvrir).

  Les règlements de tontine et de collecte, qui ne bloquent pas l'inscription, restent signalés à part.
- **Portail, publication** : le bouton du cadre de publication s'appelle « Publier », et non plus « Enregistrer » comme pour un brouillon.
- **Application** : l'écran de création du compte garde son en-tête et le lien de connexion. À la place du formulaire, un encadré annonce « Les inscriptions ouvrent très bientôt », avec un bouton « Vérifier à nouveau » qui recharge sans quitter l'écran.
- **Clé Turnstile** : la clé de site, qui est publique, est inscrite dans l'application. Plus besoin de `--dart-define=TURNSTILE_SITE_KEY` (l'option reste possible pour une autre clé). Dans les émulateurs, c'est toujours la clé de test de Cloudflare. La connexion Google sur Android lit son identifiant dans `google-services.json`, et `GOOGLE_CLIENT_ID_SERVEUR` est facultatif.

## Déblocage d'un client à l'agence (23/12/2026)

Après 5 erreurs de date de naissance ou de numéro de pièce (mot de passe oublié ou code PIN oublié), le client ne peut plus rien réinitialiser seul. L'application lui dit : « Rendez-vous dans votre agence avec votre pièce d'identité ».

- **Portail EMF**, fiche du client : un encadré « Accès à l'application » montre :
  - les vérifications d'identité échouées (sur 5) ;
  - une connexion suspendue après des mots de passe erronés ;
  - un code PIN bloqué.
- **Déblocage**, par le gestionnaire ou la conformité de l'EMF du client uniquement :
  1. demander la pièce d'identité originale et vérifier la photo ;
  2. recopier le numéro et la date de naissance lus sur la pièce ;
  3. cocher « J'ai vérifié en personne la pièce originale et le visage du client » ;
  4. cliquer sur « Débloquer l'accès ».
- **Contrôles du serveur** (`emfDebloquerClient`) :
  - la date de naissance doit être celle du dossier ;
  - si l'identité a été vérifiée, le numéro doit être celui de la pièce du dossier validé ;
  - un client d'un autre EMF est refusé, sans dire s'il existe ;
  - un client qui n'est pas bloqué est refusé.
- **Effet** : les compteurs sont remis à zéro. Le client refait lui-même « Mot de passe oublié » ou « Code PIN oublié » : **l'agence ne connaît jamais ses codes**.
- **Traces** :
  - journal d'audit `CLIENT_DEBLOQUE_AGENCE`, avec la personne, l'EMF, l'état avant et seulement les 3 derniers caractères de la pièce ;
  - « Accès débloqué à l'agence » dans l'historique de sécurité du client.
- **Limite** : un client inscrit sans avoir choisi d'établissement n'est visible par aucun EMF. Il n'a pas encore de compte d'épargne ; son cas sera traité avec le support NTÊMO.
- **Tests** :
  - unitaires (état des blocages, saisie, droits) ;
  - parcours `parcours-connexion-mobile.mjs` : valideur et autre EMF refusés, date ou pièce fausses refusées, déblocage, journal, puis le client réinitialise son mot de passe.

## Application client : charte harmonisée, onglet Profil, accueil (23/12/2026)

L'intérieur de l'application reprend la charte des écrans de connexion : bleu et vert du logo, boutons « pilule », cartes blanches arrondies sur un fond légèrement bleuté.

- **Navigation** : cinq onglets, Accueil, Coffres, Tontines, Collectes et **Profil**.
  - Le petit bouton « … » et son menu disparaissent.
  - « Espace agent », une maquette vide sans données, est retiré de l'application client : les agents travaillent dans le portail EMF.
- **Profil** :
  - en-tête avec initiales, nom, numéro, « Identité vérifiée » et numéro de compte ;
  - vérification d'identité, historique des opérations, sécurité du compte ;
  - CGU et politique de confidentialité, dans leur version en vigueur ;
  - se déconnecter.
- **Accueil** :
  - carte du solde dans le dégradé de la marque, avec **Déposer** et **Retirer** directement dessus ;
  - un œil pour masquer les montants (dans un lieu public, par exemple) ;
  - dernières opérations, coffres et prochaine cotisation, avec « Tout voir ».
  - La rangée « Accès rapides » est retirée : elle répétait les onglets.
- **Corrections** :
  - Les cartes (`appCard`) sont des `Material` : l'erreur Flutter « ListTile background color… » de l'écran Sécurité a disparu.
  - Sur Déposer et Retirer, l'erreur (« Solde insuffisant… ») s'affiche sous le montant, et non plus hors de l'écran.
- **Revue visuelle** : `tests-e2e/visite-app.mjs` capture chaque écran principal (`captures/visite-*.png`).

---

## Application client : les coffres (23/12/2026)

- **Une couleur par catégorie** :

  | Catégorie | Couleur |
  |---|---|
  | Maison | bleu |
  | Études | violet |
  | Véhicule | sarcelle |
  | Voyage | orange |
  | Urgence | rouge |
  | Commerce | vert |
  | Fête | framboise |
  | Autre | marine |

  On retrouve cette couleur dans les puces de la création, la pastille de la liste et l'en-tête du coffre. Un coffre dont l'objectif est atteint passe au vert.
- **Liste** :
  - total dans un en-tête vert, la couleur de l'épargne ;
  - le nombre de coffres permis par l'offre s'affiche dans une pastille ;
  - chaque carte indique le pourcentage de l'objectif ou « Objectif atteint ».
- **Page d'un coffre** :
  - en-tête en dégradé avec la catégorie, l'état (bloqué, échéance, déblocage en cours), le montant et la progression ;
  - boutons Retirer et Ajouter en pilule.
- **Épargne mensuelle conseillée** : quand un coffre a un objectif et une date, l'application dit combien mettre de côté chaque mois. Le calcul se fait en mois entiers du calendrier, au moins 1, arrondi à la centaine supérieure : par exemple 500 000 FCFA en 12 mois, soit 41 700 FCFA par mois. Fonction `epargneMensuelleConseillee` dans `regles.dart`.
  - Création : le conseil se met à jour pendant la saisie.
  - Page du coffre : le conseil n'apparaît pas pendant un déblocage en cours.
- **Erreurs toujours visibles** :
  - Création et page du coffre : l'erreur s'affiche juste au-dessus des boutons du bas.
  - Ajout et retrait : l'erreur s'affiche sous le montant.
  - Le champ montant n'a plus de cadre en trop.
- **Corrections** :
  - **Champ « Objectif »** : il était dans un `MergeSemantics` avec le suffixe « FCFA ». Flutter levait une assertion à la frappe, et l'arbre d'accessibilité du web restait figé (boutons introuvables pour les lecteurs d'écran). Le libellé est maintenant porté par le champ. **Même défaut, encore à corriger** : la création de tontine.
  - **Survol des champs** (souris, web) : teinte bleutée légère au lieu du gris de Material 3, qui faisait paraître le champ désactivé.
- **Revue visuelle** : `tests-e2e/visite-coffres.mjs` crée un coffre, y ajoute de l'argent et provoque une erreur de retrait (`captures/coffres-*.png`).

---

## Application client : les tontines (23/12/2026)

- **Liste** :
  - L'en-tête en dégradé montre la **cotisation la plus urgente**, toutes tontines confondues : montant, tontine, tour et date. Il passe au rouge, avec la mention « En retard », si elle est en retard. Il ouvre la tontine concernée.
  - Sans cotisation due, l'en-tête indique le nombre de groupes.
  - Chaque carte affiche sa pastille, sa prochaine échéance (en rouge si elle est en retard), son étiquette (tour ou membres) et la cagnotte.
  - La barre d'avancement suit les tours passés pendant le cycle, les places prises pendant la préparation.
  - Les boutons « Rejoindre avec un code » et « Créer une tontine » sont en pilule.
- **Page d'une tontine** :
  - L'en-tête change de couleur selon l'état : vert en cours, bleu en préparation, gris si la tontine est terminée ou annulée. Il montre l'organisateur, le rythme, ce que reçoit chaque bénéficiaire et l'avancement.
  - Le code d'invitation est dans un encadré, avec un bouton « Copier ».
- **Création et adhésion** :
  - L'erreur s'affiche juste au-dessus du bouton du bas.
  - **Champ « Cotisation par tour »** : il avait le même défaut d'accessibilité que l'objectif des coffres (`MergeSemantics` et suffixe « FCFA »). C'est corrigé de la même façon.
- **Revue visuelle** : `tests-e2e/visite-tontines.mjs` crée une tontine dans l'interface. Elle ouvre l'offre gratuite le temps de la visite, puis la remet en état. Le parcours `parcours-tontines-app.mjs` (paiement, adhésion, acceptation) reste conforme.

---

## Application client : les collectes (23/12/2026)

- **Une couleur et une icône par catégorie** :

  | Catégorie | Couleur | Icône |
  |---|---|---|
  | Mariage | framboise | cœur |
  | Deuil | ardoise, sobre | fleur |
  | Église | violet | église |
  | Association | bleu | groupe |
  | Projet | vert | fusée |
  | Urgence | rouge | secours |

  On les retrouve dans les puces de la création, les cartes de la liste, l'aperçu avant de contribuer et l'en-tête de la collecte.
- **Liste** :
  - L'en-tête « Mes dons » montre le total donné, le nombre de collectes et celles que l'on gère.
  - Les retraits à valider sont signalés dans un encadré bleu.
  - Chaque carte affiche le pourcentage de l'objectif, ou la date de clôture.
- **Page d'une collecte** :
  - L'en-tête est en dégradé dans la couleur de la catégorie, en gris quand la collecte est close.
  - Le code à partager est dans un encadré, avec un bouton « Copier ».
  - Les messages de réussite s'affichent dans un bandeau vert.
  - Pour le validateur, « Refuser » et « Approuver » sont deux boutons en pilule.
- **Contribuer, demander un retrait, créer** :
  - L'erreur s'affiche juste au-dessus du bouton du bas.
  - Les libellés visibles ne sont plus lus deux fois par le lecteur d'écran, puisque le champ porte déjà son libellé.
- **Accessibilité des codes d'invitation** (collectes et tontines) : un `SelectableText` n'apparaît pas dans l'arbre d'accessibilité de Flutter web, donc un lecteur d'écran ne pouvait pas lire le code. Le code est désormais un texte simple ; le bouton « Copier » suffit pour le partager. Les textes des CGU et de la politique de confidentialité sont encore en `SelectableText` : à vérifier sur Android.
- **Vérification** : `parcours-collectes-app.mjs` reste conforme : création, contribution avec code PIN, demande de retrait, approbation par le validateur.

---

## Application client : vérification d'identité (23/12/2026)

- **Champs qui paraissaient grisés** (dont le numéro de pièce) : c'était la teinte de survol de Material 3. Même la teinte bleutée qui l'avait remplacée restait trop proche du fond de page. Au survol, les champs restent désormais blancs ; le focus garde sa bordure bleue.
- **Dates** (naissance, délivrance, expiration) : ce ne sont plus des boutons-pilules « Choisir », qui ressemblaient à des actions. Ce sont des champs comme les autres, avec une icône de calendrier. « Choisir » s'affiche en gris tant qu'aucune date n'est saisie. Le lecteur d'écran annonce la valeur puis le libellé, par exemple « 01/05/2033, Expire le ».
- **Niveaux** :
  - une pastille par niveau : cochée s'il est atteint, bleue pour le prochain ;
  - la description passe sous le titre, au lieu d'un petit texte aligné à droite.
- **Étapes 1 et 2** : barre en deux segments au-dessus du titre de l'étape.
- **Photos** :
  - vignettes plus grandes ;
  - « Photo ajoutée », avec une coche verte, une fois la photo prise, sinon « À photographier » ;
  - correction d'un débordement de texte sur les petits écrans, révélé par les tests.
- **État du dossier** (en examen, à compléter, refusé) : carte teintée dans la couleur de l'état. Le rappel de confidentialité des photos est plus lisible, avec une icône de cadenas.
- **Vérification** : le parcours `parcours-app-mobile.mjs` est conforme (6 étapes, aucune erreur console) : inscription, dossier envoyé depuis l'application, validation dans le portail, niveau 2 affiché.

---

## Application client : sécurité et code PIN (23/12/2026)

- **Pavé du code PIN** (verrouillage, création du code, confirmation d'un retrait ou d'un paiement) :
  - touches rondes, blanches et bordées, au lieu de chiffres sans forme ;
  - les points se remplissent en bleu à chaque chiffre, et passent au rouge après un code refusé ;
  - le message d'erreur est accompagné d'une icône et annoncé par le lecteur d'écran.
  - Le pavé tient sur un écran de 600 points de haut (petits téléphones). La feuille de confirmation peut défiler.
- **Écrans du verrou** :
  - pastille en dégradé de la marque : cadenas, identité, reconnexion ;
  - pastille rouge quand le compte est bloqué.
- **Code PIN oublié** : la date de naissance est saisie dans le même champ de date que la vérification d'identité (`ChampDate`, désormais partagé dans `app_widgets.dart`).
- **Sécurité du compte** :
  - en-tête vert « Compte protégé » ;
  - messages de réussite (empreinte activée, appareil déconnecté…) dans un bandeau vert.
- **Vérification** : les parcours restent conformes :
  - `parcours-connexion-mobile.mjs` : connexion, erreurs, pause, code oublié, déblocage à l'agence ;
  - `parcours-app-mobile.mjs` : création du code PIN ;
  - `parcours-tontines-app.mjs` : paiement avec code PIN ;
  - `visite-app.mjs`.

## Tontines : invitations par numéro (23/12/2026)

Comme dans un groupe WhatsApp ou Telegram, le créateur invite directement les personnes, sans leur envoyer de code.

- **Le créateur** (page de la tontine, tant qu'elle est en préparation) :
  - saisit un numéro MTN ou Airtel dans « Inviter par numéro », puis « Inviter » ;
  - voit les invitations en attente de réponse et peut en annuler une (avec confirmation).
  - Au plus 2 × le nombre de places en invitations en attente. Refusé : son propre numéro, un membre, une tontine complète ou déjà démarrée.
- **La personne invitée** :
  - voit l'invitation sur l'accueil, sous le solde, et en tête de l'onglet Tontines (« Invitations (n) ») ;
  - ouvre l'invitation : la tontine, son organisateur et le règlement (les mêmes cartes que l'adhésion par code) ;
  - accepte après avoir coché le règlement : elle devient **membre tout de suite, sans validation du créateur**, puis verse sa garantie ;
  - ou refuse (avec confirmation) : l'invitation disparaît, des deux côtés.
- **Le code d'invitation reste disponible** : une demande reçue par code attend toujours l'accord du créateur.
- **Confidentialité** : la réponse au créateur est la même, que le numéro ait un compte NTÊMO ou non. Rien ne révèle qui est client.
- **Serveur** : `clientInviterTontine`, `clientAnnulerInvitation`, `clientRepondreInvitation` ; liste des invitations reçues dans `clientTontines`. Chaque action est inscrite au journal (`CLIENT_TONTINE_INVITATION`, `…_ANNULEE`, `…_ACCEPTEE`, `…_REFUSEE`). Les invitations sont effacées au démarrage de la tontine.
- **Limites connues** :
  - seuls les clients du même établissement que la tontine voient l'invitation ;
  - l'invitation n'apparaît qu'une fois le compte de la personne ouvert (identité vérifiée) ;
  - **pas encore de notification** : la personne découvre l'invitation en ouvrant l'application (notifications push à venir) ;
  - les membres de la tontine peuvent techniquement lire le document Firestore, donc les numéros invités (règle `lectureGroupe`). L'application ne les montre qu'au créateur.
- **Vérification** :
  - 6 nouveaux tests de widgets (82 au total) et un test de la logique serveur (153 au total) ;
  - nouveau parcours `parcours-invitations-app.mjs` : invitation d'un numéro avec ou sans compte, refus des cas interdits, invitation et annulation dans l'application, acceptation (membre tout de suite), refus ;
  - `parcours-tontines-app.mjs` reste conforme (adhésion par code).
- **À faire par l'équipe** : déployer les fonctions (les trois nouvelles s'ajoutent à `emfEtatBlocagesClient` et `emfDebloquerClient`), puis recompiler l'APK.

## Notifications du client (23/12/2026)

Le client est prévenu de ce qui se passe dans ses tontines, application ouverte ou fermée.

- **Quand** :

  | Événement | Qui est prévenu |
  |---|---|
  | Invitation par numéro | la personne invitée |
  | Invitation acceptée | le créateur |
  | Demande avec le code | le créateur |
  | Demande acceptée ou refusée | la personne qui a demandé |
  | Tontine démarrée, tontine annulée | les membres |
  | Veille du tour, sans cotisation | le membre |
  | Dernier jour du délai de grâce, sans cotisation | le membre (la nuit suivante, sa garantie paie) |
  | Garantie utilisée, cagnotte reçue | le membre concerné |

  Un refus d'invitation ne prévient personne : l'invitation disparaît simplement de la liste du créateur.
- **Dans l'application** :
  - une cloche sur l'accueil, avec le nombre de notifications non lues ;
  - la liste des 50 dernières (les non lues sur fond bleu, avec un point) ; toucher une notification ouvre l'invitation ou la tontine et la marque lue ; « Tout marquer comme lu » ;
  - application ouverte : un message en bas de l'écran (« Nouvelle demande · Awa … demande à rejoindre … ») avec « Voir », et les listes de tontines se mettent à jour seules.
- **Notifications push (Android)** :
  - au premier déverrouillage, l'application demande l'autorisation (Android 13 et plus), puis envoie le jeton de l'appareil au serveur ;
  - canal « Tontines et rappels », icône de cloche aux couleurs de NTÊMO ;
  - toucher la notification ouvre l'application ; l'écran visé s'ouvre après le code PIN ;
  - à la déconnexion, l'appareil ne reçoit plus rien pour ce compte. Un téléphone ne reçoit les notifications que du dernier compte connecté.
- **Confidentialité et sécurité** :
  - les textes ne contiennent **aucun montant** : ils peuvent s'afficher sur l'écran verrouillé ;
  - l'invitation est notifiée par un déclencheur, après la réponse au créateur : le temps de réponse ne trahit pas si le numéro a un compte ;
  - les notifications (`utilisateurs/{uid}/notifications`) ne sont lisibles que par leur client ; seul le serveur les écrit (règle testée) ;
  - une notification qui échoue ne fait jamais échouer l'action qui l'a provoquée ;
  - les rappels et les mouvements automatiques ont un identifiant stable : relancer la tâche de nuit n'envoie rien deux fois.
- **Serveur** : `serveur/src/notifications.ts` (textes, rappels), `notifier()` dans `index.ts`, nouvelles fonctions `clientJetonNotifications`, `clientNotificationsLues` et le déclencheur `onTontineInvitation`. Les rappels partent avec `tontinesNuit`.
- **Limites connues** :
  - pas de notification push sur le web ni sur iPhone pour l'instant (le web demande une clé VAPID, l'iPhone une clé APNs) ; les notifications restent visibles dans l'application ;
  - les émulateurs n'envoient pas de push : la cloche, la liste et le message sont vérifiés, l'envoi réel se vérifie sur un téléphone après déploiement.
- **Vérification** :
  - serveur : 3 nouveaux tests (156 au total) ; règles : 1 nouveau test (102 au total) ;
  - application : 6 nouveaux tests (88 au total) ; l'APK de test se construit ;
  - nouveau parcours `parcours-notifications-app.mjs` : invitation notifiée, cloche, liste, ouverture et lecture, message en direct et « Voir », acceptation notifiée ;
  - `parcours-invitations-app.mjs` et `parcours-tontines-app.mjs` restent conformes.
- **À faire par l'équipe** :
  1. Déployer les fonctions, les règles et les index :
     ```bash
     firebase deploy --only functions,firestore:rules,firestore:indexes --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
     ```
  2. Recompiler l'APK, l'installer sur un téléphone, accepter les notifications, puis se faire inviter depuis un autre compte.

---

## Notifications des collectes et alertes de sécurité (23/12/2026)

Les notifications couvrent maintenant les collectes et la sécurité du compte, avec la même cloche, la même liste, le même message en direct et les mêmes notifications push que les tontines.

- **Collectes** :

  | Événement | Qui est prévenu |
  |---|---|
  | Collecte créée | le validateur choisi |
  | Contribution | le trésorier (« Une contribution anonyme… » si la personne a choisi l'anonymat : son nom n'apparaît pas) |
  | Retrait demandé | le validateur, qui doit l'approuver ou le refuser |
  | Retrait approuvé mais au-delà du seuil de l'établissement | le trésorier (« votre établissement doit encore le valider ») |
  | Retrait versé (tout de suite, ou après l'accord de l'établissement) | le trésorier |
  | Retrait refusé (par le validateur ou par l'établissement) | le trésorier |
  | Collecte close | le validateur et les contributeurs |

  Toucher la notification ouvre la collecte à jour (le validateur arrive directement sur « Retrait à valider »). L'onglet Collectes et la collecte ouverte se rechargent seuls quand une notification de collecte arrive.
- **Sécurité** (elle part sur tous les appareils connectés du client : si quelqu'un d'autre agit sur le compte, le vrai client est prévenu là où il est) :
  - un nouvel appareil se connecte (avec son nom) ;
  - compte bloqué après 5 codes PIN erronés ;
  - connexions suspendues après plusieurs mots de passe erronés ;
  - code PIN changé ou réinitialisé ; mot de passe changé ou réinitialisé ;
  - compte débloqué par l'agence.

  Chaque alerte dit quoi faire si ce n'est pas le client (« prévenez tout de suite votre agence ») ; toucher l'alerte ouvre « Sécurité du compte », avec la liste des appareils.
- **Toujours sans montant** dans les textes.
- **Vérification** :
  - serveur : 2 nouveaux tests (158 au total) ; application : 2 nouveaux tests (90 au total) ;
  - nouveau parcours `parcours-notifications-collectes-securite.mjs` : chaque notification de collecte (anonymat compris), ouverture du retrait à valider depuis la liste, message en direct sur l'onglet Collectes, clôture, nouvel appareil (message, « Voir », écran Sécurité), code PIN changé ;
  - restent conformes : `parcours-notifications-app.mjs` (adapté : la connexion du navigateur compte maintenant comme un nouvel appareil), `parcours-collectes-app.mjs`, `parcours-securite-mobile.mjs`, `parcours-invitations-app.mjs`.
- **À faire par l'équipe** : le même déploiement que pour les notifications des tontines (fonctions, règles, index), puis l'APK.

## Tontines : prélèvement automatique et exclusion après retards (24/12/2026)

Décisions prises le 24/12/2026 : exclusion « tour retiré », décidée par le créateur, et prélèvement automatique au choix de chaque membre.

- **Prélèvement automatique des cotisations** :
  - chaque membre l'active dans la tontine (« Prélèvement automatique ») ; l'application explique ce que cela veut dire, puis demande le **code PIN** : c'est l'accord du client pour que son épargne soit débitée sans autre confirmation ;
  - à la date de chaque tour, la nuit, la cotisation est prélevée sur l'épargne ; le membre reçoit « Cotisation prélevée ». La veille, il reçoit « Prélèvement demain : vérifiez votre solde » (au lieu du rappel ordinaire) ;
  - si l'épargne ne suffit pas, il reçoit « Prélèvement impossible » et le prélèvement est retenté chaque nuit du délai de grâce ; ensuite, la garantie paie, comme pour tout membre ;
  - activé alors qu'une cotisation est due, il la prélève tout de suite ; une cotisation n'est jamais payée deux fois (même référence que le paiement à la main) ;
  - il se coupe à tout moment, sans PIN. Le membre peut toujours payer d'avance à la main.
- **Retards répétés** (le nombre de retards est réglé par l'administration NTÊMO, 3 par défaut) : un retard compte, même rattrapé ou payé par la garantie.
  - À un retard du seuil, le membre est averti (« Encore un retard et le créateur pourra vous exclure »).
  - Au seuil, le créateur est prévenu et voit « Retards répétés » dans la tontine : il **exclut** le membre (une confirmation explique les conséquences) ou le **garde** (on ne le lui repropose qu'après un nouveau retard). Rien n'est automatique.
  - **Membre exclu** : il ne cotise plus et ne reçoit pas de cagnotte ; son tour est retiré du cycle (une tontine de 4 passe à 3 tours) et les cagnottes suivantes sont calculées avec les membres restants ; ses cotisations déjà versées restent au groupe ; sa garantie lui est rendue en fin de cycle, pénalités retenues. Il est prévenu, les autres membres aussi. Il faut garder au moins 2 membres.
  - **Membre déjà servi** (il a reçu sa cagnotte) ou **créateur** : il n'est jamais exclu. Son cas est transmis à l'établissement, une seule fois : il est prévenu, le créateur aussi, et le portail EMF l'affiche en rouge (« Signalé à l'établissement ») dans le tableau du cycle, avec une étiquette « Signalé EMF ».
- **Portail EMF** : la cagnotte affichée est celle du tour en cours (elle baisse après une exclusion) ; étiquettes « Exclu » (avec le tour d'exclusion), « Signalé EMF » et « Prélèvement auto ».
- **Journal d'audit** : activation et coupure du prélèvement, chaque prélèvement, exclusion, membre gardé, cas transmis à l'EMF.
- **Vérification** :
  - moteur des tontines : 1 nouveau test (portail 87 au total) ; serveur : 4 nouveaux tests (162 au total) ; application : 3 nouveaux tests (93 au total) ;
  - nouveaux parcours `parcours-exclusion-prelevement.mjs` (refus sans PIN ou avec un mauvais PIN, prélèvement immédiat sans doublon, coupure, propositions réservées au créateur, exclusion, membre gardé, cagnotte recalculée, exclu sans cotisation ni garantie ni prélèvement, notifications) et `parcours-exclusion-app.mjs` (les mêmes écrans dans la vraie application) ;
  - restent conformes : `parcours-tontines-mobile.mjs`, `parcours-tontines.mjs` (portail), `parcours-regles-tontine.mjs`, `parcours-tontines-app.mjs`, `parcours-notifications-app.mjs`.
- **À faire par l'équipe** : déployer les fonctions (`firebase deploy --only functions --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com`), puis le portail et l'APK. Pas de nouvelle règle ni de nouvel index.

## Design de l'application : base visuelle et accueil (24/12/2026)

Objectif : une application épurée et premium. Les écrans étaient trop chargés : tout avait le même poids, et de grands blocs vides occupaient la place. Principe retenu : **une information principale par écran, des actions évidentes, et seulement ce qui demande l'attention du client** ; ce qui est vide disparaît ou devient une ligne discrète.

- **Base visuelle** (pour tous les écrans) :
  - espacements fixes (4, 8, 12, 16, 24, 32) et marges de page de 20 ;
  - cartes posées sur une ombre douce teintée de bleu, sans bordure grise ;
  - montants en chiffres à chasse fixe (ils ne bougent pas quand ils changent) ;
  - titres de section plus aérés (et annoncés comme titres au lecteur d'écran) ;
  - barre d'onglets séparée par une fine ligne plutôt qu'une ombre.
- **Mouvement** : transitions en fondu glissé entre les écrans ; blocs qui apparaissent en cascade à l'ouverture ; soldes qui défilent jusqu'à leur nouvelle valeur ; gestes qui s'enfoncent légèrement au toucher. Tout est coupé quand le téléphone demande moins d'animations (accessibilité).
- **Accueil** :
  - « Bonjour » et la cloche, sans slogan ;
  - la carte du solde : le total en grand, l'œil pour masquer les montants dans la carte, le disponible et les coffres en retrait ;
  - quatre gestes ronds : Déposer, Retirer, Épargner, Historique ;
  - ensuite, seulement ce qui compte : vérification d'identité à faire, invitations, prochaine cotisation (« aujourd'hui », « demain », « dans 3 jours ») ;
  - dernières opérations (si elles existent), puis les coffres en carrousel ; sans coffre, une seule suggestion « Créez votre premier coffre ».
- **Vérification** : 93 tests de l'application ; parcours `parcours-app-mobile.mjs`, `parcours-tontines-app.mjs`, `parcours-invitations-app.mjs`, `parcours-notifications-app.mjs`, `parcours-collectes-app.mjs` conformes ; nouvelle visite `visite-accueil.mjs` (captures `accueil-*.png`).
- **Suite** : les autres écrans, un par un, avec la même base (tontines, coffres, collectes, argent, profil et sécurité, connexion).

## Refonte de l'application : socle et accueil (24/12/2026)

Maquettes de la refonte (10 écrans reliés) validées avant le travail : accueil, déposer, retirer, historique, profil, coffres, épargner, tontines, détail d'une tontine, collectes. Règle : **seule l'apparence change** ; règles métier, frais, appels au serveur et sécurité restent identiques.

- **Choix retenus** (par défaut, faute de décision contraire) : pas de retrait vers un compte bancaire ni de bouton d'assistance (ces fonctions n'existent pas) ; icônes Phosphor seulement, sans illustration ni émoji ; MTN et Airtel affichés par leur nom sur une pastille de leur couleur, en attendant les logos officiels ; les initiales du client, jamais la photo du selfie.
- **Couleurs de la charte** : bleu principal `#1554C0`, bleu foncé `#003DA5`, bleu clair `#EAF1FF`, fond `#F5F7FC`, vert `#16834A`, texte `#17243A` (`app_theme.dart`, et les deux bleus de `marque.dart`).
- **Police Inter** embarquée (`assets/polices`, licence OFL) : rien n'est téléchargé au lancement.
- **Icônes** : toutes passent par `lib/core/app_icones.dart` (95 icônes nommées par leur sens : `depot`, `coffre`, `tontine`…), tracé Phosphor « Regular », « Fill » pour l'onglet actif. Le paquet `phosphor_flutter` 2.1.0 (dernière version) ne compile plus avec Flutter 3.47 (`IconData` y est devenue une classe finale) : ses polices sont reprises telles quelles dans `assets/polices` (licence MIT) et les codes d'icônes recopiés.
- **Barre de navigation flottante** (`BarreOnglets`) : carte blanche arrondie, détachée des bords ; l'onglet actif a un fond bleu clair, une icône pleine et un libellé bleu, avec un changement animé.
- **Accueil** : pastille d'initiales, « Bonjour » et le prénom, dégradé bleu foncé → bleu de la charte, gestes Épargner (tirelire) et Historique (horloge). Les opérations ont une pastille colorée selon leur famille : dépôt (vert), retrait et tontine (bleu), coffre (orange), collecte (rose).
- **Correction (détail d'une tontine)** : la confirmation d'une action (« … est exclu de la tontine », « Cotisation payée »…) s'affichait en haut de la page, invisible quand on avait agi plus bas. Elle apparaît désormais en bas de l'écran, toujours visible.
- **Accessibilité** : chaque onglet est un bouton annoncé avec son nom et son état « sélectionné », et il réagit au toucher du lecteur d'écran.
- **Vérification** : 93 tests de l'application ; sur les émulateurs, `visite-accueil.mjs`, `parcours-app-mobile.mjs`, `parcours-tontines-app.mjs`, `parcours-collectes-app.mjs`, `parcours-notifications-app.mjs`, `parcours-invitations-app.mjs` et `parcours-exclusion-app.mjs` conformes.

## Refonte de l'application : Déposer et Retirer (24/12/2026)

Mêmes règles qu'avant (montant minimal, solde, frais calculés par le serveur, code PIN pour un retrait, validation par l'établissement au-delà du seuil) ; seule l'apparence change.

- **Composants réutilisables** (`lib/core/widgets/argent_widgets.dart`) : `SaisieMontant` (montant en grand, centré, groupé par milliers pendant la saisie, montants rapides 5 000 / 10 000 / 20 000 / 50 000 surlignés quand ils correspondent), `CarteOperateur`, `CarteRecapitulatif`, `NoteInfo`, `EncadreInfo`. Ils serviront aussi aux coffres.
- **Un seul opérateur affiché** : l'argent part toujours du numéro confirmé par l'établissement (ou y arrive), il n'y a donc pas de choix MTN / Airtel. L'opérateur a une pastille à sa couleur, avec son nom écrit.
- **Montant** : pour un retrait, le disponible s'affiche dans une pastille au-dessus. Une note explique d'où vient l'argent et où il va.
- **Récapitulatif** : le montant en grand, puis les frais, l'opérateur et le total crédité ou débité.
- **Suivi** : grande pastille d'état (en attente sur le téléphone, reçu, refusé, envoyé à l'établissement), qui change en fondu, et rappel du montant et de l'opérateur.
- **Retour** : sur tous les écrans, un bouton rond blanc (même libellé « Retour » pour le lecteur d'écran).
- **Vérification** : 94 tests de l'application (nouveau : saisie groupée, montants rapides, opérateur unique) ; nouveau parcours `parcours-argent-app.mjs` (dépôt MTN de 12 500 FCFA, retrait Airtel de 10 000 FCFA avec code PIN, captures `argent-app-*.png`) ; les autres parcours de l'application rejoués, conformes.

## Refonte de l'application : Historique (24/12/2026)

- **Groupé par jour** : « Aujourd’hui », « Hier », puis « 22 décembre » (avec l'année si ce n'est pas l'année en cours). Chaque ligne n'indique plus que l'heure, puisque le jour est dans le titre.
- **Filtres** : Toutes, puis seulement les familles présentes dans l'historique du client (Dépôts, Retraits, Tontines, Coffres, Collectes). Un filtre ne mène donc jamais à une liste vide. La liste change en fondu.
- **Couleurs par famille**, comme sur l'accueil (même règle `familleOperation`).
- **Retraits en attente de l'établissement** : un encadré bleu clair en haut, avec le montant et la date de chaque demande.
- Pas de recherche : les opérations récentes tiennent sur un écran, et les filtres suffisent.
- **Vérification** : 96 tests de l'application (nouveaux : jours relatifs, groupement et filtre) ; `parcours-argent-app.mjs` ouvre l'historique de Ben après son retrait et filtre ses retraits (captures `argent-app-08` et `09`).

## Refonte de l'application : Coffres et Épargner (24/12/2026)

Principe : plus de style recodé écran par écran. Les écrans s'assemblent à partir de **composants communs** (`app_widgets.dart`, `argent_widgets.dart`) qui portent l'apparence. Un réglage fait une fois profite à tous les écrans, y compris ceux qui ne sont pas encore refaits.

- **Nouveaux composants communs** :
  - `PageOnglet` : page d'onglet avec grand titre et bouton d'action rond ;
  - `CarteTouchable` : carte qui s'enfonce au toucher, annoncée comme un bouton ;
  - `CarteAjout` : « + Nouveau … » ;
  - `TuileIcone` : icône sur une tuile arrondie ;
  - `BarreProgression` : se remplit à l'affichage ;
  - `degradeMarque` et `degradeDe(couleur)`.
- **Composants revus pour toute l'application** :
  - `CarteDegrade` : plus ronde, plus aérée, ombre teintée ;
  - `infoRow` : texte plus grand, valeurs alignées à droite, chiffres à chasse fixe ;
  - `EmptyState` : tuile arrondie ;
  - `SaisieMontant` : pastille « Tout », montants rapides au-delà du maximum masqués.
- **Mes coffres** : grand titre avec bouton « + » ; carte bleue « Épargné dans vos coffres » dont le montant défile ; pastilles « N coffres sur M permis par votre offre » et « N bloqués » ; une carte par projet (catégorie, état, montant sur l'objectif, pourcentage, barre animée) ; carte « Nouveau coffre » ; note sur le déblocage anticipé quand un coffre est bloqué.
- **Épargner** (accueil) : nouvel écran, comme sur la maquette. On choisit le coffre (cartes à bouton radio, progression), puis le montant (montants rapides et « Tout », dans la limite de l'épargne disponible). On voit « Pris sur votre épargne disponible », puis viennent le récapitulatif et la confirmation. Avec un seul coffre, il est choisi d'office. Sans coffre : « Créez d'abord un coffre ».
- **Ajouter, retirer d'un coffre** : même saisie que pour déposer ; récapitulatif avec la pastille du coffre et le montant en grand ; déblocage anticipé expliqué dans un encadré ; résultat avec une grande pastille.
- **Détail d'un coffre** : en-tête dans la couleur de la catégorie, montant qui défile, détails relus.
- Règles inchangées : contrôle du disponible et du contenu du coffre, frais et délai du déblocage anticipé, code PIN pour un retrait.
- **Vérification** : 97 tests de l'application (nouveau : Épargner) ; `visite-coffres.mjs` étendu à Épargner (captures `coffres-01` à `11`) ; tous les parcours de l'application rejoués, conformes.

## Refonte de l'application : Tontines (24/12/2026)

Mêmes règles qu'avant (cotisation, garantie, prélèvement automatique, exclusion, invitations) ; mêmes libellés pour les actions.

- **Liste** (`PageOnglet`) : grand titre ; carte bleue de la prochaine cotisation (rouge si elle est en retard) ; deux actions en cartes, « Rejoindre avec un code » et « Créer une tontine » (selon l'offre) ; invitations reçues ; une carte par groupe (état en pastille, cagnotte par tour en grand, rythme, barre d'avancement animée) ; limite de l'offre dans une note.
- **Détail d'une tontine** :
  - en-tête bleu (gris si la tontine est terminée), avec « Reçu à chaque tour par le bénéficiaire » en grand, la cagnotte et la commission, et la barre « Tour N sur M » ;
  - « Ma situation » en carte, avec des avertissements courts et une icône (retard, garantie à reconstituer, risque d'exclusion), et le prélèvement automatique sur une tuile ;
  - membres numérotés dans des pastilles rondes, la mienne en bleu ;
  - calendrier des tours en frise : pastille numérotée, pleine pour le tour en cours, reliée au tour suivant ;
  - bandeaux d'information plus lisibles ; boutons Garder / Exclure et Refuser / Accepter à taille de bouton secondaire.
- **Vérification** : 97 tests de l'application ; `parcours-tontines-app.mjs`, `parcours-exclusion-app.mjs`, `parcours-invitations-app.mjs`, `parcours-notifications-app.mjs`, `parcours-app-mobile.mjs` et `parcours-collectes-app.mjs` conformes (captures `tontines-app-*`, `exclusion-*`, `invitations-app-*`).

## Refonte de l'application : Collectes (24/12/2026)

Mêmes règles qu'avant (validateur, commission, retrait maximum, double approbation, clôture) ; mêmes libellés pour les actions.

- **Composant partagé** : la carte d'action des Tontines devient `CarteAction` (`app_widgets.dart`), utilisée par les Tontines et les Collectes. `SaisieMontant` reçoit le texte lu par le lecteur d'écran (`semantique`).
- **Liste** (`PageOnglet`) : carte « Mes dons » rose avec montant animé ; deux actions en cartes, « Contribuer avec un code » et « Créer une collecte » ; retraits à valider dans un encadré ; une carte par collecte (titre complet, catégorie et état en pastille, montant collecté en grand, barre d'avancement animée).
- **Fiche d'une collecte** : en-tête à la couleur de la catégorie, avec barre animée ; message de réussite sur fond vert ; code à partager avec bouton « Copier » ; retrait à valider dans une carte bordée de bleu ; carte « Gestion de la collecte » ; retraits avec une icône par état ; contributions avec initiale ; « Clore la collecte » en rouge.
- **Contribuer** : code saisi en grand, mis en majuscules pendant la saisie ; aperçu de la collecte avec barre d'avancement ; montant en grand avec montants rapides ; option anonyme en carte. La référence de la contribution reste la même tant que le montant ne change pas (pas de double contribution si l'on réessaie).
- **Demander un retrait** : récapitulatif (disponible, commission, retrait maximum) ; montant en grand avec la pastille « Tout » (le retrait maximum) ; commission prélevée en note ; même règle de référence.
- **Nouvelle collecte** : catégories en pastilles avec icône, pleines de leur couleur une fois choisies ; aides en notes ; option « Montrer le total » en carte.
- **Vérification** : 97 tests de l'application ; `parcours-collectes-app.mjs`, `parcours-notifications-collectes-securite.mjs`, `parcours-tontines-app.mjs` et `parcours-app-mobile.mjs` conformes (captures `collectes-app-*`, `notif-collectes-*`).

## Refonte de l'application : Profil et Sécurité (24/12/2026)

Mêmes actions qu'avant ; la logique du code PIN, de l'empreinte, des appareils et de la déconnexion n'a pas changé.

- **Composants partagés** (`app_widgets.dart`) : `LigneMenu` (tuile d'icône, titre, précision, flèche ou élément à droite), `GroupeMenu` (lignes dans une carte, séparées par un trait fin) et `BandeauSucces` (message de réussite, aussi utilisé par la fiche d'une collecte).
- **Profil** (`PageOnglet`) : carte d'identité centrée avec initiales sur un rond bleu, nom, téléphone, pastille « Identité vérifiée » (orange si elle reste à faire) et numéro de compte d'épargne avec un bouton « Copier » ; groupes Mon compte, Sécurité et Informations ; « Se déconnecter » en rouge. Les éléments apparaissent l'un après l'autre.
- **Sécurité du compte** : en-tête vert « Compte protégé » ; méthodes (empreinte avec interrupteur, code PIN, mot de passe ou Google), appareils connectés avec « Déconnecter » en rouge, dernières connexions (alertes en rouge), conseil en note. « Changer mon mot de passe » utilise la même barre de titre que les autres pages.
- **Vérification** : 97 tests de l'application ; `visite-app.mjs`, `parcours-notifications-collectes-securite.mjs`, `parcours-connexion-mobile.mjs`, `parcours-app-mobile.mjs` et `parcours-collectes-app.mjs` conformes (captures `visite-05-profil`, `visite-10-securite`).

## Refonte de l'application : entrée dans l'application (24/12/2026)

Les écrans d'entrée (présentation, création du compte, connexion, mot de passe oublié) suivaient déjà les maquettes validées le 09/12/2026, avec leur propre style (en-tête bleu ondulé, titre bleu et vert). Ils ne sont donc pas refaits : seuls leurs défauts visibles sont corrigés.

- **Présentation** :
  - photos à coins arrondis ;
  - illustration et texte regroupés au centre de l'écran (plus de grand vide entre les deux) ;
  - dans les cartes d'exemple, le pourcentage passe sur la ligne du titre, et les montants tiennent sur une ligne.
- **Erreur de compte** (compte inachevé, lecture impossible) : grande tuile d'icône, titre, explication et bouton « Se déconnecter » aux composants communs.
- **Vérification** : 97 tests de l'application ; `parcours-app-mobile.mjs` (création du compte) et `parcours-connexion-mobile.mjs` conformes. Les trois pages de présentation ont été vérifiées sur grand et petit écran.

## Refonte de l'application : code PIN (24/12/2026)

La logique ne change pas : longueurs 4 ou 6, refus des codes trop simples, blocage après 5 erreurs, vérification par le serveur avec l'opération.

- **Pavé numérique** (`clavier_pin.dart`) :
  - touches en ronds blancs avec une ombre douce, qui s'enfoncent légèrement au toucher, avec une petite vibration ;
  - touches un peu plus petites sur un écran bas, pour que le pavé tienne sans défiler ;
  - points du code qui « gonflent » à la saisie et tremblent après un code erroné (sans animation si le téléphone les réduit) ;
  - message d'erreur centré, avec son icône au début de la phrase.
- **Choix du code** : tuile d'icône en tête (cadenas, puis coche à la confirmation) ; choix « 4 chiffres » / « 6 chiffres » en pastilles communes.
- **Confirmation d'une opération** (feuille du bas) et **changement du code PIN** : même tuile d'icône en tête.
- **Écran de verrouillage** : l'erreur de chargement reprend la pastille rouge des autres alertes.
- **Tests** : la saisie des tests du verrou fait défiler jusqu'à la touche avant de la toucher, comme sur un petit écran ; le message d'erreur est cherché par son contenu (l'icône fait partie du texte).
- **Vérification** : 97 tests de l'application ; `parcours-app-mobile.mjs`, `parcours-connexion-mobile.mjs`, `parcours-argent-app.mjs`, `parcours-tontines-app.mjs`, `parcours-collectes-app.mjs` et `parcours-notifications-collectes-securite.mjs` conformes (captures `app-01b-code-pin`, `tontines-app-04a-code-pin`).

## Refonte de l'application : vérification d'identité (24/12/2026)

Même dossier envoyé qu'avant (mêmes champs, mêmes contrôles, mêmes photos, même envoi vers Storage puis vers l'établissement).

- **En-tête** : carte bleue (verte dès le niveau 2) avec le niveau en grand, ce qu'il permet, une frise des trois niveaux (rond coché quand il est atteint) et ce qu'apporte le niveau suivant.
- **État du dossier** (en examen, à compléter, refusé, validé) : carte avec une tuile d'icône à la couleur de l'état.
- **Formulaire en cartes** :
  - étape 1 : « Votre établissement », puis « Votre identité » ; sexe en pastilles « Femme » / « Homme » (un second appui retire le choix) ;
  - étape 2 : « Votre pièce d'identité », puis « Photos » : miniature arrondie, pastille « Photo ajoutée », bouton « Ajouter » ou « Reprendre » ;
  - barre d'étapes animée ; rappel de l'identité sur fond bleu clair ; envoi des photos signalé dans un encadré bleu.
- **Confidentialité** : la note sur l'usage des photos utilise le composant commun.
- **Vérification** : 97 tests de l'application ; `parcours-app-mobile.mjs` conforme, de l'inscription à la validation du dossier dans le portail puis au niveau 2 affiché en direct (captures `app-02b-identite-informations`, `app-03-dossier-rempli`, `app-04-dossier-en-examen`, `app-05-niveau-2`).

## Refonte de l'application : notifications (24/12/2026)

Mêmes notifications, mêmes liens vers les écrans (invitation, tontine, collecte, sécurité), même « Tout marquer comme lu ».

- **Liste regroupée par jour** comme l'historique (« AUJOURD'HUI », « HIER », date) : une carte par jour, une ligne par notification, séparées par un trait fin. Les groupes apparaissent l'un après l'autre.
- **Ligne** : tuile d'icône à la couleur de la sorte de notification, titre, texte en gris, heure à droite (la date pour les plus anciennes).
- **Non lues** : fond bleu clair, titre en gras, heure en bleu et point bleu ; leur nombre est rappelé en tête de liste. Le passage à « lue » se fait en fondu.
- **Lecteur d'écran** : même annonce qu'avant (« Non lue. Titre. Texte… »).
- **Vérification** : 97 tests de l'application (le test de la liste attend la fin de l'apparition) ; `parcours-notifications-app.mjs` et `parcours-notifications-collectes-securite.mjs` conformes (captures `notifications-app-02-liste`, `notif-collectes-01-liste-validateur`).

## Refonte de l'application : écrans secondaires (24/12/2026)

Mêmes champs, mêmes contrôles et mêmes règles qu'avant (cotisation de 500 à 1 000 000 FCFA, 3 à 20 membres, garantie d'une cotisation, coffre bloqué avec date obligatoire…).

- **Composants partagés** (`app_widgets.dart`) : `PuceIcone` (catégorie avec icône, pleine de sa couleur une fois choisie ; utilisée pour les collectes et les coffres) et `CarteSection` (partie d'un formulaire dans une carte, avec tuile d'icône et titre ; utilisée aussi par la vérification d'identité). `AccordReglement` (case « J'ai lu le règlement », sur fond vert une fois cochée) sert à « Rejoindre » et à « Invitation ».
- **Nouvelle tontine** : cartes « Votre tontine », « Cotisation et rythme » (fréquence en pastilles), « Membres » (boutons ronds − / + autour du nombre, ordre de passage en pastilles) ; règles dans un récapitulatif dont la dernière ligne est la cagnotte de chaque tour ; garantie expliquée en note.
- **Rejoindre une tontine** : code saisi en grand et en majuscules ; aperçu avec la cagnotte en grand et une barre des places prises ; règlement avec une tuile d'icône ; état « déjà membre » ou « demande envoyée » dans un encadré.
- **Invitation reçue** : en-tête bleu ; aperçu et règlement qui apparaissent l'un après l'autre ; garantie à verser en note. La carte d'invitation des listes s'enfonce au toucher, comme les autres cartes.
- **Nouveau coffre** : cartes « Votre projet » (catégories en pastilles) et « Objectif et date » (conseil d'épargne mensuelle dans un encadré) ; blocage avec une tuile cadenas et une note sur les conditions.
- **Tests** :
  - le test du nouveau coffre utilise une surface de téléphone plus haute (formulaire plus long) ;
  - l'outil des parcours (`outils-app.mjs`) fait défiler la page quand un bouton reste introuvable : sur le web, Flutter n'expose au lecteur d'écran que ce qui est proche de l'écran.
- **Vérification** : 97 tests de l'application ; `parcours-tontines-app.mjs`, `parcours-invitations-app.mjs`, `parcours-notifications-app.mjs`, `parcours-collectes-app.mjs` et `visite-coffres.mjs` conformes (captures `invitations-app-05-invitation-reglement`, `tontines-app-05-rejoindre-reglement`, `coffres-02-creation`).

## Choix de l'établissement dans « Finaliser mon profil » (29/12/2026)

**Constat.** En ligne, le seul établissement (MUCODEC) était encore « En intégration ». L'application ne propose que les établissements « Actif » : la liste était vide et le client restait bloqué, avec un simple message rouge. « Continuer » répondait « Choisissez votre établissement. » sans rien à choisir. La liste n'était lue qu'une fois, sans « Réessayer ». **Pour débloquer en ligne** : Portail → Administration NTÊMO → EMF partenaires → MUCODEC → « Statut du partenariat » = Actif.

Mêmes règles qu'avant : seuls les établissements « Actif » sont proposés, et le serveur refuse toujours un établissement fermé.

- **Carte « Votre établissement »** (`identity_screen.dart`) : une carte par établissement (`CarteEtablissement` : sigle, raison sociale, ville, coche une fois choisi) à la place du menu déroulant.
  - Un seul établissement : il est choisi d'office, avec la mention « C'est le seul établissement ouvert pour le moment ».
  - Un choix qui n'est plus ouvert est oublié au rechargement.
- **Liste vide ou illisible** : explication (« Ouverture des comptes très bientôt » ou « Liste indisponible ») et bouton « Réessayer », qui relit la liste sans quitter l'écran. « Continuer » est désactivé tant qu'aucun établissement n'est ouvert.
- **Lecteur d'écran** : chaque carte est un bouton annoncé « sigle, raison sociale · ville, choisi ».
- **Établissements d'essai** (émulateurs seulement, `admin-tools/seed-clients-emulateur.mjs`) :
  - « EMF Essai » (Caisse d'Essai de Pointe-Noire, Actif) : troisième choix ;
  - « EMF Intégration » (Mutuelle en Intégration, Dolisie, En intégration) : ne doit jamais apparaître dans l'application.
- **Tests** :
  - 103 tests de l'application, dont la liste vide puis « Réessayer », la liste illisible, et le choix parmi trois cartes ;
  - visite dans la vraie application : trois établissements proposés, « EMF Intégration » masqué, choix d'un toucher, liste vide puis activation et « Réessayer » ;
  - `parcours-app-mobile.mjs` choisit désormais une carte au lieu du menu.

## Caméra intégrée et selfie automatique (30/12/2026)

**Constat.** Pour le selfie et la pièce, l'application ouvrait l'appareil photo du téléphone, une application à part. Sur beaucoup d'Android, le système ferme alors NTÊMO pour libérer de la mémoire : au retour, la photo est perdue et le client « sort » de l'écran.

- **Caméra intégrée** (`camera_identite.dart`, paquets `camera` et `google_mlkit_face_detection`) : l'application reste au premier plan. La caméra est rendue au système en arrière-plan et reprise au retour.
  - **Selfie** : caméra avant, voile sombre percé d'un ovale. La détection du visage se fait sur le téléphone : rien n'est envoyé avant que le client ne valide.
    - Les consignes s'adaptent : « Approchez-vous un peu », « Centrez votre visage », « Regardez droit vers l'écran », « Gardez les yeux ouverts », « Une seule personne à l'écran »…
    - Quand le visage est bien placé et immobile pendant environ une seconde, le contour se remplit en vert et la photo se prend seule, avec une vibration. Le déclencheur reste disponible.
  - **Pièce** (recto, verso) : caméra arrière, cadre au format carte, prise au déclencheur. La galerie reste possible.
  - **Aperçu** avant envoi : « Reprendre » ou « Utiliser ».
  - **Caméra refusée ou muette** (10 s sans réponse) : message et « Réessayer », au lieu d'un écran noir.
- **Mêmes règles qu'avant** : photos de 5 Mo au plus, recto et selfie obligatoires, même envoi au serveur. Sur le web (essais), l'ancien choix de fichier est conservé.
- **Tests** : 110 tests de l'application, dont ceux de la position du visage (aucun, plusieurs, hors cadre, trop loin, trop près, de travers, yeux fermés, bien placé) et de la caméra indisponible. La prise automatique se vérifie sur un vrai téléphone.

## Invitations sur WhatsApp, sans quitter l'application (30/12/2026)

Avant, l'organisateur copiait le code, ouvrait WhatsApp, puis collait le message.

- **« Inviter sur WhatsApp »** sur la tontine (en préparation, pour tout membre qui voit le code) et sur la collecte ouverte. Le message est déjà écrit :
  - tontine : nom, cotisation, rythme, nombre de membres, code, et où le saisir (« Rejoindre avec un code ») ;
  - collecte : titre, objectif, code, et où le saisir (« Contribuer avec un code »).
  L'organisateur choisit un contact ou un groupe WhatsApp.
- **« Prévenir »** à côté de chaque invitation par numéro en attente : la discussion avec ce numéro s'ouvre directement, avec un message qui dit que l'invitation attend dans l'application.
- **Sans quitter NTÊMO** (Android) : WhatsApp s'ouvre par sa fenêtre de partage, PAR-DESSUS l'application (canal `ntemo/whatsapp` dans `MainActivity.kt`). Après l'envoi, ou avec le bouton retour, le client revient sur le même écran. WhatsApp ne peut pas être affiché *dans* une autre application.
- **Sans WhatsApp** : menu de partage du téléphone (SMS, Messenger…). Sur le web et l'iPhone pour l'instant, le message est copié, avec « Message copié : collez-le dans WhatsApp ou dans un SMS. ».
- **Mêmes règles qu'avant** : seul le créateur invite par numéro ; une demande reçue par code attend toujours son accord. Le message ne contient que ce qui était déjà partagé. L'envoi automatique, sans appui de l'organisateur, demanderait l'API payante WhatsApp Business : non retenu.
- **Fichiers** : `services/partage_whatsapp.dart` (messages, numéro, partage), `core/widgets/bouton_whatsapp.dart` (bouton), `AndroidManifest.xml` (WhatsApp et WhatsApp Business déclarés pour Android 11 et plus).
- **Tests** : 113 tests de l'application, dont le contenu des messages, la discussion ouverte avec le bon numéro et le message copié quand le partage est impossible.

## Menu, mode sombre, anglais et inscription en trois étapes (31/12/2026)

Travail fait hors de cette session, relu avant d'être gardé.

- **Menu client** (bouton en haut de l'accueil) : profil, sécurité, préférences, aide, déconnexion (`navigation/menu_client.dart`).
- **Préférences de l'appareil** : thème (clair, sombre ou celui du téléphone) et langue (français ou anglais), gardés sur l'appareil (`core/preferences_app.dart`, `screens/profil/preferences_screen.dart`). L'anglais ne couvre encore que l'accueil, le menu et le profil : le reste des écrans reste en français.
- **Accueil refait** : solde, raccourcis et modules (coffres, tontines, collectes) en cartes (`core/widgets/module_accueil.dart`).
- **Inscription en trois étapes** : 1. numéro, prénom et date de naissance ; 2. mot de passe ; 3. conditions et test anti-robot. Les contrôles sont les mêmes qu'avant (majorité, mot de passe, Turnstile, conditions en vigueur).
- **Corrigé à la relecture** :
  - accueil juste après la validation de l'identité : il affichait « Compte d'épargne indisponible » le temps que le serveur ouvre le compte. Il affiche maintenant « Ouverture de votre compte » et se recharge seul toutes les 3 secondes, au plus 10 fois ;
  - mode sombre : cartes de choix (coffre à alimenter, dates, puces) et décision sur un retrait de collecte, qui restaient blanches avec un texte clair ;
  - parcours `tests-e2e/parcours-app-mobile.mjs` mis à jour pour l'inscription en trois étapes.
- **Non gardé dans le dépôt** : le dossier `apercus-ntemo/` (images d'aperçu, 2,9 Mo), laissé sur le poste.
- **Tests** : 113 tests de l'application ; tous les parcours de l'application dans le navigateur.

## Code PIN redemandé pendant la vérification d'identité (31/12/2026)

Un client qui prenait ses photos ou remplissait son dossier voyait le code PIN réapparaître au milieu. Ce n'était pas une panne, mais un verrou trop strict :
- **saisie au clavier** : le clavier du téléphone ne touche pas l'écran de l'application, donc taper le numéro de la pièce ne comptait pas comme une activité. Après 5 minutes, le PIN revenait ;
- **galerie de photos** : le temps passé à choisir une photo dans une autre application comptait comme de l'inactivité.

Correction (`services/verrou.dart`, `screens/identity/identity_screen.dart`) :
- pendant qu'un champ de texte est actif, le délai passe de 5 à **15 minutes** ;
- passer d'un champ à l'autre compte comme une activité ;
- la galerie et la caméra intégrée sont des **sorties voulues** : au retour, pas de PIN si elles ont duré moins de **10 minutes**. Au-delà, le PIN est demandé, car le téléphone a peut-être été laissé sans surveillance.

Le verrou reste le même ailleurs : 5 minutes sans toucher l'écran. Tests : 5 nouveaux tests du verrou (galerie, sortie trop longue, sortie en échec, saisie, cas ordinaire).

## Supprimer mon compte, et Profil refait (31/12/2026)

- **« Supprimer mon compte »** en bas du Profil (`screens/profil/supprimer_compte_screen.dart`). Le client lit ce qu'il perd et ce qui est gardé, tape « SUPPRIMER », puis son code PIN.
- **Refusée tant qu'il reste quelque chose à régler**, avec la liste de ce qu'il faut faire (`serveur/src/suppressionCompte.ts`) :
  - argent sur l'épargne, coffre ouvert, opération mobile money en cours, retrait en validation ;
  - tontine en recrutement ou en cours, collecte non soldée dont il est responsable ;
  - compte bloqué, suspendu ou gelé : il faut contacter l'établissement.
- **Effets** (fonction `clientSupprimerCompte`) :
  - connexion, mot de passe, PIN, appareils et jetons de notification sont effacés ;
  - le compte d'épargne est clôturé au registre (solde nul) ;
  - le numéro est libéré : une nouvelle inscription avec ce numéro est possible ;
  - un dossier d'identité en attente sort de la file de l'établissement ;
  - l'action est inscrite au journal d'audit.
- **Ce qui est gardé** : la fiche, les pièces et l'historique restent chez l'établissement, marqués « Clôturé », pour ses obligations de vigilance. Une fiche clôturée n'est plus retenue comme validateur de collecte et ne bloque plus l'inscription d'un même numéro.
- **Profil refait** d'après la maquette fournie, aux couleurs de l'application :
  - carte centrée : avatar rond, nom, téléphone, profession et ville, état de l'identité, numéro de compte copiable ou bouton « Vérifier mon identité » ;
  - lignes séparées : identité et historique ; langue et apparence ; sécurité ; textes légaux.
- **Tests** : 119 tests de l’application, 166 du serveur, et le parcours `tests-e2e/parcours-suppression-compte.mjs`. Ce parcours couvre le refus avec de l'argent, le mot de confirmation et le PIN, les effets de la suppression, la connexion refusée ensuite et la nouvelle inscription avec le même numéro.

## Comptes utilisateurs (administration NTÊMO) (31/12/2026)

- **Nouveau module « Comptes utilisateurs »** (menu Suivi), ouvert au super-administrateur, à l'administrateur et au support. Il liste toutes les personnes inscrites à l'application : nom, téléphone, établissement choisi, niveau d'identité, mode de connexion (téléphone ou Google), date d'inscription, statut.
- **Chiffres** : inscrits, identité vérifiée, en inscription, sans établissement, comptes supprimés. Le filtre par établissement donne le nombre d'inscrits de chacun.
- **Filtres** : recherche sans accents (nom, téléphone, e-mail, numéro de compte), établissement (ou « sans établissement »), statut, niveau. Le bouton « Détails » ouvre la fiche.
- **Lecture seule** : les décisions sur un client restent à son établissement. Côté EMF, le module « Clients et KYC » montrait déjà les clients de chaque établissement : il n'a pas été changé.
- **Fichiers** : `web/src/pages/admin/utilisateurs/UtilisateursModule.tsx`, `web/src/services/utilisateurs.ts` et `utilisateursFiltres.ts`. Aucune règle Firestore changée : le personnel NTÊMO lisait déjà les fiches.
- **Tests** : 4 tests des filtres et chiffres ; parcours `tests-e2e/parcours-utilisateurs-admin.mjs`, qui vérifie la liste, les filtres, la fiche, l'accès du support et le refus pour le commercial.

## Nouveau design : plus clair, plus animé (31/12/2026)

D'après les maquettes fournies : beaucoup de blanc, des cartes en bleu vif ou bleu très clair, des ombres douces. Les couleurs restent celles de NTÊMO.

- **Pages d'accueil** (avant l'inscription) : trois illustrations dessinées dans l'application, sans image (`core/widgets/illustrations.dart`). Elles bougent doucement :
  - une tirelire où tombe une pièce ;
  - un groupe autour d'une cagnotte ;
  - une carte, un billet et le bouclier du code PIN.

  Le titre est aligné à gauche. En bas : « Passer », les points de progression et une flèche ronde ; la dernière page a un grand bouton « Commencer ». Les pages ne défilent plus seules, et les anciennes photos sont retirées (112 Ko de moins).
- **Socle** : fond blanc, cartes bleu très clair sans bordure, pastilles d'icônes rondes.
- **Barre du bas** : quatre onglets (Accueil, Coffres, Tontines, Collectes), avec une pastille qui glisse sous l'onglet actif. Le bouton **« + »** central ouvre les actions rapides, adaptées à la situation du client :
  - déposer, retirer, épargner, nouveau coffre ;
  - créer ou rejoindre une tontine ;
  - créer une collecte ou y contribuer avec un code ;
  - vérifier son identité, tant qu'elle ne l'est pas.

  Le Profil s'ouvre par l'avatar de l'accueil et par le menu ; il a un bouton retour.
- **Accueil** :
  - carte du solde en dégradé bleu vif, avec des cercles décoratifs ;
  - nouvelle grille **« Mes activités »** (coffres, tontines, collectes, historique) avec des barres de progression : objectifs des coffres, tour de la tontine en cours ;
  - un squelette animé pendant le chargement du compte.
- **Coffres** : chaque coffre est une carte aux proportions d'une carte bancaire, dans le dégradé de sa catégorie, avec **NTÊMO Fin** à la place du réseau de paiement. On y lit la catégorie, le montant et la progression vers l'objectif. En bas : le nom du coffre et son échéance (« Bloqué jusqu'au », « Échéance » ou « Libre »). Il n'y a pas de faux numéro de carte, pour ne pas faire croire à une carte de paiement. Un reflet traverse la carte à son arrivée. La même carte, en grand, sert d'en-tête à la page du coffre.
  En haut de l'écran Coffres, le total épargné n'est plus une grande carte bleue : avec un seul coffre, on voyait deux cartes bleues presque pareilles l'une sur l'autre. Le total est maintenant écrit en grand, sans carte, avec des puces claires (nombre de coffres, coffres bloqués). Les seules cartes de l'écran sont celles des coffres.
- **Profil** : grand en-tête bleu, avec l'avatar, le nom, l'état de l'identité et trois chiffres (niveau, coffres, tontines), puis le numéro de compte copiable.
- **Animations** :
  - fondu et léger glissement au changement d'onglet ;
  - le « + » pivote en croix et les actions arrivent en cascade ;
  - les barres se remplissent et les cartes s'enfoncent au toucher.

  Toutes s'arrêtent si le téléphone demande moins d'animations.
- **Tests** : 119 tests de l’application. Les parcours dans le navigateur cliquent sur « Passer », et ouvrent le Profil par l'avatar.

### Inscription et connexion retouchées

Constat sur l'inscription en mode sombre : le bouton « Continuer » se voyait à peine, le champ de la date ne ressemblait pas aux autres, et le lien « Se connecter » coupait le formulaire. Corrections, communes à l'inscription, à la connexion et au mot de passe oublié :

- **Bouton principal** : dégradé bleu vif avec une ombre, texte blanc lisible (contraste d'au moins 5:1), dans les deux modes. Pendant l'envoi, il garde sa couleur.
- **Champs** : la date de naissance a le même fond et le même contour que les autres champs.
- **Téléphone** : l'indicatif **+242** est écrit au début du champ.
- **En-tête** : petite pastille bleue, titre et sous-titre alignés à gauche, comme les pages d'accueil ; l'en-tête prend moins de place.
- **Liens** : « Déjà un compte ? Se connecter » et « Pas encore de compte ? » sont tout en bas. Les liens (parrainage, « Lire le texte ») utilisent le bleu du thème, lisible sur fond sombre.
- **Mode sombre** : le trait « ou », le bandeau d'erreur, l'encadré « Connecté avec Google » et la fenêtre « Vérifiez votre numéro » suivent les couleurs du thème au lieu de couleurs claires fixes.

### Une seule carte pour l'argent : la carte NTÊMO Fin

Toutes les cartes qui montrent de l'argent ont maintenant le même style, celui des coffres. C'est le composant commun `CarteNtemo` (`core/widgets/carte_ntemo.dart`) :
- proportions d'une carte bancaire et dégradé ;
- marque **NTÊMO Fin** en haut à droite ;
- motif discret et reflet à l'arrivée.

Il est utilisé pour :
- **Accueil** : le solde total épargné, avec le bouton pour masquer les montants ;
- **Coffres** : chaque coffre, dans la couleur de sa catégorie, et l'en-tête de la page d'un coffre ;
- **Tontines** : la prochaine cotisation (en rouge si elle est en retard) et l'en-tête d'une tontine (bleu, ou ardoise une fois terminée) ;
- **Collectes** : « Mes dons » et l'en-tête d'une collecte (couleur de la catégorie, ou ardoise une fois close).

Les cartes qui ne montrent pas d'argent gardent leur style : identité, sécurité, invitation, et les tuiles « Mes activités » qui servent à naviguer.

### Page Coffres repensée, en-tête de l'accueil et code PIN

La page Coffres répétait le même chiffre : « Épargné dans vos coffres : 0 FCFA », puis une carte à 0 FCFA, sans dire quoi faire. Elle est repensée.

- **Sans coffre** : plus de « 0 FCFA ». La tirelire animée en francs CFA, « Épargnez pour vos projets », puis des projets à choisir d'un geste : Maison, Études, Voyage, Urgence, Commerce, Fête, Véhicule. Le formulaire s'ouvre avec la catégorie et un nom proposé (« Ma maison », « Fonds d'urgence »…). Un grand bouton « Créer mon premier coffre » complète l'écran.
- **Avec des coffres** : les cartes NTÊMO Fin défilent de gauche à droite comme dans un portefeuille ; la suivante dépasse et des points indiquent la position. Sous la carte choisie, une phrase dit où en est le projet : coffre vide, conseil par mois, reste à épargner, objectif atteint ou déblocage en cours. Trois gestes ronds suivent : **Ajouter**, **Retirer** (grisé si le coffre est vide) et **Détails**.
- Le **total** n'apparaît qu'à partir de deux coffres ; avec un seul, il répéterait la carte.
- **Accueil** :
  - l'en-tête est réorganisé comme sur les grandes applications : les initiales du client dans un rond bleu à liseré blanc, à gauche (elles ouvrent le profil), « Bonjour 👋 » et le prénom à côté, la cloche et le menu dans des boutons ronds à droite ;
  - la tuile « Coffres » de « Mes activités » devient claire comme les autres : la seule carte bleue de l'accueil est celle du solde.
- **Code PIN** :
  - des points ronds au lieu de cases : vides, pleins avec un petit rebond, rouges après une erreur ;
  - de grandes touches rondes et douces, sans bordure, sur un pavé resserré au centre ;
  - une pastille ronde en dégradé pour les opérations ;
  - sur l'écran de déverrouillage, les initiales du client avec un petit cadenas, et les liens « Code PIN oublié ? » et « Changer de compte » côte à côte.

### Flèches de retour, menu en sections et animations

- **Flèches de retour partout** :
  - les onglets Coffres, Tontines et Collectes ont une flèche ronde à gauche du titre, comme le Profil, qui ramène à l'accueil ;
  - le bouton retour du téléphone ramène aussi à l'accueil depuis n'importe quel onglet ;
  - un de ces écrans ouvert par-dessus un autre (depuis l'accueil, une notification…) a sa flèche automatiquement ;
  - les autres écrans l'avaient déjà.

  Seuls l'accueil, l'écran de verrouillage et les pages de présentation n'en ont pas : il n'y a rien derrière.
- **Page Coffres** :
  - sous le titre, le nombre de coffres permis par l'offre ;
  - à partir de deux coffres, trois chiffres d'ensemble : épargné, objectifs atteints en %, prochaine échéance ;
  - le panneau du coffre choisi a un anneau de progression qui se remplit, un titre (« Coffre vide », « Sur la bonne voie », « Objectif atteint, bravo ! »…) et trois repères côte à côte (objectif, reste, échéance) avant les gestes.
- **Menu (bouton hamburger)** :
  - il s'ouvre **à droite**, du côté de son bouton ;
  - en haut, une carte bleue avec les initiales, le nom, le numéro de compte et « Voir mon profil » ;
  - puis Accueil et des **sections qui se déplient** (une seule ouverte à la fois, celle de l'onglet actif ouverte d'office), chacune avec sa pastille de couleur et un résumé :
    - Mon argent : déposer, retirer, épargner, historique ;
    - Coffres : mes coffres, nouveau coffre ;
    - Tontines : mes tontines, créer, rejoindre avec un code ;
    - Collectes : mes collectes, créer, contribuer avec un code ;
    - Mon compte : profil, notifications, identité, sécurité ;
    - Préférences : apparence et langue.

    Les options apparaissent en glissant, sous un trait.
- **Animations** :
  - entre deux écrans, le nouveau arrive de la droite en fondu et se pose, l'ancien recule un peu en s'assombrissant ;
  - les boutons s'enfoncent sous le doigt, et les boutons principaux vibrent légèrement ;
  - sur tous les écrans ouverts par-dessus un autre, les blocs arrivent en cascade ;
  - la pastille du résultat d'une opération (« Dépôt reçu »…) arrive avec un rebond et un halo.

  Le contenu qui apparaît en fondu reste annoncé au lecteur d'écran, et tout est coupé si le téléphone demande moins d'animations.

### L'argent en francs CFA sur les pages d'accueil

La première page d'accueil montre maintenant de l'argent que les clients reconnaissent :
- la tirelire est redessinée (oreilles arrondies, queue en tire-bouchon, groin, joue rosée) ;
- elle est entourée d'un éventail de billets de 2 000 et 5 000 FCFA et d'une pile de pièces dorées, avec une pièce argentée de 500 F ;
- en boucle, une pièce de 100 F puis un billet de 10 000 F entrent dans la fente.

Sur la troisième page, le billet qui arrive est un billet de 10 000 FCFA.

Les billets et les pièces sont dessinés dans l'application : couleur de la coupure, cadre, médaillon avec un portrait stylisé, valeur, « FRANCS CFA », lignes ondulées. Ils s'inspirent des billets d'Afrique centrale sans reproduire aucun billet réel.

### Pages Tontines et Collectes repensées

Les deux pages suivent maintenant le modèle de la page Coffres.

**Tontines**
- Sans groupe ni invitation, la page présente une illustration : trois proches autour d'un panier de billets et de pièces en FCFA, et à chaque tour une pièce part d'un membre vers le panier. Viennent ensuite le titre « Cotisez ensemble, entre proches », trois étapes « Comment ça marche », le bouton « Créer une tontine » (si l'offre le permet) et le bouton « Rejoindre avec un code ».
- Avec des groupes, l'en-tête indique « N groupes · X en cours » et propose un bouton « + » pour créer une tontine.
- La carte NTÊMO Fin n'apparaît que s'il y a une cotisation à verser (en rouge si elle est en retard). Il n'y a plus de grande carte « 1 groupe ».
- Chaque groupe montre les initiales de ses membres. Pendant le cycle, le bénéficiaire du tour est cerclé d'or. La carte précise aussi à qui revient la cagnotte (« C'est votre tour », « Au tour de Paul ») ou combien de places restent libres.

**Collectes**
- Sans collecte, la page présente une illustration : un bocal de dons où entrent un billet de 10 000 F puis une pièce de 100 F. Viennent ensuite le titre « Rassemblez l'argent d'un projet » et les occasions proposées (Mariage, Deuil, Église…). Chaque occasion ouvre le formulaire avec la catégorie déjà choisie.
- Avec des collectes, l'en-tête indique « N collectes · M que vous gérez » et propose un bouton « + ».
- La carte « Mes dons » n'apparaît que si le client a déjà donné.
- La liste est séparée en deux parties : « Que je gère » et « Auxquelles j'ai contribué ».

### Pages Opérations et Profil repensées

**Opérations** (titre « Mes opérations »)
- En tête, une carte NTÊMO Fin résume le mois en cours : ce qui est entré, ce qui est sorti (sans les opérations échouées), une barre qui montre leur part, et le solde disponible.
- Les filtres par famille sont gardés. Les jours sont groupés dans des cartes claires, avec le total du jour quand il y a plusieurs opérations.
- Toucher une opération ouvre son reçu : montant, statut (réussie, en cours, échouée), date, opérateur, frais, motif d'échec et référence copiable.
- Sans opération, la page montre l'illustration et propose « Faire mon premier dépôt ». Si le compte n'est pas encore ouvert, elle invite à vérifier son identité, comme les autres modules.

**Profil**
- L'en-tête n'est plus une carte bleue. On y voit un grand avatar cerclé, avec un badge vert quand l'identité est vérifiée, puis le nom, le téléphone et la ville, et l'état de l'identité.
- Trois petits chiffres suivent : niveau d'identité, nombre de coffres, nombre de tontines.
- Le compte d'épargne est présenté en carte NTÊMO Fin, comme une carte bancaire : numéro copiable et titulaire.
- Les réglages sont classés en rubriques (Mon compte, Préférences, Sécurité, À propos). La langue et l'apparence choisies s'affichent sous leur ligne.

### Pages Sécurité et Notifications repensées

**Sécurité du compte**
- L'en-tête montre un bouclier dessiné dont le contour se remplit selon les protections actives (code PIN, empreinte, mot de passe ou Google). On y lit « Compte protégé » ou « Protection à renforcer », avec une pastille par protection.
- Le conseil du moment s'affiche dessous : activer l'empreinte si le téléphone le permet, vérifier une alerte récente, ou rappeler quand le code est demandé.
- Les appareils sont listés avec cet appareil en premier (« Utilisé en ce moment »), un point de couleur pour ceux qui sont connectés, et le bouton « Déconnecter » pour les autres.
- Les dernières connexions forment une frise (points reliés, alertes en rouge). Les 6 plus récentes sont affichées, avec un bouton pour tout voir.

**Notifications**
- L'en-tête indique « N non lues » ou « Tout est lu ».
- Des filtres sont proposés : Toutes, Non lues, et Tontines, Collectes, Sécurité quand plusieurs familles sont présentes.
- Les jours sont groupés dans des cartes claires. Une notification non lue est teintée de bleu, avec un point. Le fond des notifications lues n'est plus blanc forcé, ce qui corrige l'affichage en mode sombre.
- Sans notification, une cloche dessinée et une phrase d'explication s'affichent.

### Accueil, dépôt et retrait repensés

**Accueil**
- Barre du haut : l'avatar à gauche (vers le profil), la cloche des notifications et le menu côte à côte à droite. La cloche est toujours affichée, même avant le premier chargement des notifications.
- Le bonjour devient le titre de la page, sous la barre : « Bonjour 👋 », le prénom en grand, puis la date du jour.
- Les quatre gestes (Déposer, Retirer, Épargner, Historique) sont de grandes pastilles rondes, chacune à sa couleur. Déposer est plein, les autres sont teintés.
- Ce qui demande l'attention (invitation, cotisation à payer) vient juste sous les gestes. Chaque rappel a une bande de couleur et un bouton plein.
- Les cartes « Mes activités » prennent la couleur de leur module : orange pour les coffres, bleu pour les tontines, rose pour les collectes, violet pour l'historique.
- Les dernières opérations sont dans un bloc clair, comme sur la page Opérations. Toucher une ligne ouvre l'historique.
- Avant l'ouverture du compte, le parcours (Inscription, Documents, Validation) est une frise : étapes reliées, étape faite en vert, étape en cours en bleu.

**Dépôt et retrait**
- En haut, une frise en trois temps : Montant, Vérification, Validation.
- Une carte NTÊMO Fin montre le solde actuel (dépôt, en vert) ou le disponible (retrait, en bleu).
- Un trajet visuel indique d'où vient l'argent et où il va : numéro mobile money confirmé, flèche, compte d'épargne (ou l'inverse pour un retrait).
- Le récapitulatif reprend le montant en grand, le trajet, puis le montant, les frais et ce qui est crédité ou débité.
- L'écran de suivi suit les couleurs du thème, ce qui le rend lisible en mode sombre.

### Détail d'un coffre et d'une tontine repensés

**Coffre**
- Sous la carte NTÊMO Fin du coffre, un bloc « Vers votre objectif » montre la barre avec ses paliers (25, 50, 75 %), qui se colorent une fois franchis. Il donne aussi le montant épargné sur l'objectif, et trois repères : ce qui reste, l'échéance en compte à rebours (« Dans 12 mois »), et si le retrait est libre ou bloqué.
- Le conseil d'épargne mensuelle et le message « Coffre créé » sont des encarts teintés.
- Un déblocage en cours est mis en avant, en orange, avec « Disponible dans N jours ».
- Les détails ont une icône par ligne. Le lien « Clôturer ce coffre » est en rouge.

**Tontine**
- Sous la carte de la tontine, la roue des tours montre chaque bénéficiaire dans l'ordre, avec ses initiales : les tours versés sont cochés en vert, le tour en cours cerclé d'or. Elle indique aussi combien de tours ont été versés.
- Les membres ont leurs initiales dans une pastille à leur couleur, avec leur rang en petit badge. La même couleur est reprise dans la roue.
- Le règlement a une icône par ligne.
- Toutes les couleurs fixes (textes, traits) suivent maintenant le thème : la page est lisible en mode sombre.

### Collecte, Épargner et Abonnement

**Collecte**
- Sous la carte de la collecte, des repères : le nombre de contributeurs, ce qui reste à réunir et les jours restants avant la clôture.
- Le code à partager est encadré à la couleur de la collecte.
- La gestion (disponible, trésorier, validateur, commission) a une icône par ligne.
- Un retrait à valider montre d'abord son montant en grand.
- Les retraits forment une frise reliée par un trait. Les contributeurs ont une pastille de couleur ; un contributeur anonyme a une icône « masqué ».
- Les couleurs suivent le thème.

**Épargner, ajouter à un coffre, retirer d'un coffre**
- En haut, une barre en trois étapes : Montant, Vérification, Terminé.
- L'argent disponible est sur une carte NTÊMO Fin. Elle est verte pour l'épargne, ou à la couleur du coffre pour un retrait.
- Le choix du coffre montre la barre d'objectif et un cadenas si le coffre est bloqué. Le coffre choisi prend sa couleur et une coche.
- Le récapitulatif montre le trajet de l'argent, de « Mon épargne » vers le coffre, ou l'inverse.

**Abonnement**
- Le Profil a une rubrique « Abonnement » avec le bouton « S'abonner ».
- La page Abonnement montre l'offre actuelle. Elle liste ensuite les offres actives pour les particuliers, lues dans `offres` et classées par ordre. Chaque offre affiche son prix TTC par mois (TVA de `parametres_plateforme/fiscalite`) et ce qu'elle permet.
- Tous les comptes sont aujourd'hui sur l'offre Gratuit : c'est elle que le serveur applique. Le paiement d'un abonnement n'existe pas encore. « S'abonner » l'annonce donc honnêtement comme bientôt disponible, et rien n'est facturé.

**Numéros de version**
- Les numéros de version des CGU et de la politique de confidentialité ne s'affichent plus dans l'app, ni à l'inscription, ni dans le Profil. La version acceptée reste enregistrée.
- Le module Contenus du portail les garde : c'est un outil d'administration.

### Nouveau coffre et Nouvelle collecte repensés

**Commun aux deux**
- En haut, un aperçu en direct : la carte NTÊMO Fin se remplit pendant la saisie (nom ou titre, catégorie, objectif, date).
- Le formulaire est découpé en trois étapes numérotées, dans des blocs clairs à la couleur de la catégorie.
- Les catégories sont une grille de tuiles avec icône. Celle qui est choisie prend sa couleur.
- Des raccourcis d'objectif (100 000, 500 000, 1 million…) et de date (« Dans 6 mois », « 1 an »… pour un coffre ; « Dans 1 semaine », « 1 mois »… pour une collecte) évitent de tout taper.

**Nouveau coffre**
- Choisir une catégorie propose son nom (« Voyage », « Mariage »…), sauf si le client a déjà saisi le sien.
- Le retrait se choisit entre deux options : « Retrait libre » ou « Bloquer jusqu'à la date ». Les conditions de déblocage sont rappelées en dessous.

**Nouvelle collecte**
- Les trois étapes sont L'occasion, Objectif et clôture, puis Sécurité des retraits (le validateur et l'affichage du total).

### Rejoindre une tontine et Contribuer repensés

**Saisie du code (commune aux deux)**
- Un en-tête explique d'où vient le code (SMS ou WhatsApp de l'organisateur).
- Le code se saisit dans un grand champ centré, avec un bouton « Coller ». Le code collé est nettoyé : espaces et tirets retirés, majuscules, 8 caractères au plus.
- Huit repères se remplissent pendant la saisie, et le cadre se colore quand le code est complet. Le lecteur d'écran annonce « N caractères sur 8 ».
- Tant que rien n'est trouvé, trois étapes expliquent la suite.

**Rejoindre une tontine (et écran d'invitation)**
- La tontine trouvée s'affiche sur une carte NTÊMO Fin : nom, organisateur, cagnotte de chaque tour et places prises. En dessous, trois repères : cotisation, membres, ordre de passage.
- Le règlement a une icône par règle.
- La case « J'ai lu le règlement » devient verte une fois cochée.
- L'écran d'invitation reprend ces mêmes blocs.

**Contribuer**
- La collecte trouvée avec un code s'affiche sur une carte à la couleur de son occasion : déjà collecté, objectif, progression et clôture.
- Depuis une collecte, un bandeau « Pour la collecte » rappelle son titre et sa progression.
- Le choix « Contribuer anonymement » se teinte quand il est activé.

### Défauts d'affichage corrigés

**Méthode**
- Un banc d'essai temporaire a affiché une cinquantaine d'écrans et de fenêtres dans plusieurs conditions :
  - téléphone de 320 px et de 360 px de large ;
  - texte normal et texte agrandi à 130 % ;
  - avec une barre d'état simulée.
- Il a relevé chaque débordement, puis a été relancé jusqu'à ce qu'il n'en trouve plus aucun.

**Flèches de retour et titres sous la barre d'état**
- Sur l'accueil et les pages-onglets (Coffres, Tontines, Collectes, Profil, Opérations…), l'en-tête ne réservait pas la place de la barre d'état du téléphone : la flèche de retour et le titre passaient sous l'heure et la batterie. Ces pages la réservent maintenant.
- Le titre de ces pages tient sur une ligne : il rétrécit au lieu de se couper. Le sous-titre est limité à deux lignes.

**Textes qui débordaient, corrigés**
- Cartes NTÊMO Fin : la marque et les pastilles (« En retard ») rétrécissent ; l'en-tête ne garde que son icône si la place manque.
- Carte d'un coffre : l'échéance rétrécit au lieu de pousser le nom hors de la carte.
- Montants en fin de ligne (opérations, contributions, retraits d'une collecte) : ils rétrécissent au lieu de déborder.
- Tontines : les étiquettes d'état, le rythme de cotisation et le suivi des tours cèdent la place. Les boutons Refuser / Accepter d'une demande d'adhésion passent sur leur propre ligne, en deux moitiés.
- Autres endroits :
  - la frise des niveaux de la page Identité ;
  - les pastilles de projets de la page Coffres ;
  - la progression d'un coffre ;
  - l'état d'identité du Profil ;
  - « Votre offre actuelle ».
- Le reçu d'une opération défile s'il est plus haut que l'écran.

**Mode sombre**
- Quelques textes de couleur fixe foncée suivent maintenant le thème : page Identité, titre des documents à l'inscription, code d'invitation d'une tontine.

### Identité et Sécurité repensées (02/01/2027)

**Vérification d'identité**
- Le niveau atteint s'affiche sur une carte NTÊMO Fin : verte dès le niveau 2, bleue avant. On y voit le nom du niveau, la frise des trois niveaux et, dans un encadré, ce que débloque le niveau suivant.
- L'état du dernier dossier est un encadré de la couleur de son statut. Il montre un suivi en trois temps : Envoyé, En examen, puis la décision (Validé, Complément ou Refus).
- Avant la première étape, un bloc « Avant de commencer » liste ce qu'il faut avoir sous la main : la pièce valide, un endroit éclairé, environ 5 minutes.
- Le formulaire est découpé en sections numérotées, qui se suivent d'une étape à l'autre : 1 Votre établissement, 2 Votre identité, puis 3 Votre pièce d'identité, 4 Photos.
- Chaque photo est une tuile qu'on touche pour l'ajouter, avec un aperçu et son état. Au-dessus, « N photos sur N » et une barre d'avancement. La pastille de la section devient verte quand toutes les photos sont prises.
- Mode sombre : le rappel de l'identité saisie, les aperçus vides et la barre d'envoi ne gardent plus un fond clair fixe.

**Sécurité du compte**
- L'en-tête devient une carte NTÊMO Fin :
  - verte quand les trois protections sont actives, orange sinon ;
  - un bouclier blanc se remplit selon les protections actives, avec une barre par protection ;
  - les pastilles des protections sont affichées sur la carte ;
  - le conseil du moment est placé dans un encadré.
- Changer le code PIN : « Étape 1 sur 2 » annonce la suite.
- Changer le mot de passe : un encadré en tête de page conseille un mot de passe unique. Il rappelle qu'une alerte de sécurité confirme le changement (c'est ce que fait le serveur).
- Sur une ligne trop étroite (petit écran, texte agrandi), « Déconnecter » un appareil et « Ajouter / Reprendre » une photo deviennent des boutons icône. Leur libellé reste en infobulle et pour le lecteur d'écran.

**Tests**
- 2 nouveaux tests :
  - Identité : le suivi du dossier et le bloc « Avant de commencer ».
  - Sécurité : protections comptées, appareils, alertes. Cette page reçoit maintenant des données de test sans serveur.
- 124 tests passent.
- Le banc de débordements (320 et 360 px, texte à 100 % et 130 %) ne relève aucun défaut sur ces deux pages.

---

## Réclamations et support dans l'application (02/01/2027)

Le client peut maintenant écrire au support NTÊMO depuis l'application, suivre ses réclamations et répondre au support (SUP-01 à SUP-05). Côté portail, rien ne change : les réclamations arrivent dans Administration > Réclamations, avec le canal « Application ».

### Ce que voit le client
- **« Aide et support »** (Profil > Aide, et menu > Mon compte) :
  - une carte invite à écrire (« Nouvelle réclamation ») et rappelle l'objectif de traitement de 48 heures ;
  - la liste de ses réclamations, avec leur état dans ses mots : Envoyée, En cours de traitement, Votre réponse est attendue, Vérification par votre établissement, Résolue, Non retenue, Clôturée ;
  - 9 questions fréquentes, avec une recherche. Les réponses reprennent les règles de l'application : opération en cours, code PIN oublié, compte bloqué, identité, qui détient l'argent, coffre bloqué, tontine, appareil inconnu, délai de traitement.
- **Nouvelle réclamation**, en trois sections numérotées :
  1. le sujet : dépôt ou retrait, tontine, collecte, compte et identité, offre et frais, sécurité ou fraude, autre ;
  2. les détails : l'opération ou la tontine concernée (facultatif), l'objet et la description ;
  3. jusqu'à 3 photos.
- **Raccourcis** : « Signaler un problème » sur le reçu d'une opération (sujet et opération déjà remplis) et sur le détail d'une tontine (litige, SUP-05).
- **Une réclamation** :
  - une carte avec le numéro (REC-AAAAMMJJ-XXXX, le même que voit le support), l'état, un suivi en trois temps et l'heure visée pour le traitement ;
  - le fil des échanges : sa description, les réponses du support (signées « Support NTÊMO », sans le nom de l'agent) et les changements d'état ;
  - une zone pour répondre, avec des photos. Elle disparaît une fois la réclamation clôturée.
- **Notifications** : le client est prévenu quand le support enregistre une réclamation pour lui, lui répond, attend sa réponse, résout la réclamation ou ne la retient pas. Toucher la notification ouvre la réclamation. Un filtre « Support » s'ajoute à la liste des notifications.

### Comment c'est protégé
- **Exception assumée** à la règle « le client passe par les fonctions du serveur » : l'application écrit directement dans Firestore. Elle le fait dans le cadre prévu par les règles depuis l'étape 8 (déjà testé) :
  - une réclamation à son nom, pour son établissement, au canal « Application » et en priorité normale ;
  - des messages publics en ajout seul, jamais après la clôture ;
  - des pièces jointes déposées avant le message qui les cite, jamais remplacées.
- **Le client ne voit jamais les notes internes** ni le motif d'une escalade : la requête ne demande que les messages publics, et les règles refusent les autres.
- **Un client sans établissement** ne peut pas encore déposer de réclamation (les règles exigent l'établissement du client). L'écran l'invite à le choisir dans « Vérification d'identité ».
- **Les notifications ne contiennent aucun montant**, comme les autres.

### Tests
- Serveur : 1 nouveau test. Il vérifie quels messages préviennent le client (jamais une note interne, l'escalade, la réponse de l'EMF, la clôture ni ses propres messages) et que les textes sont sans montant. 167 tests passent.
- Application : 7 nouveaux tests (questions fréquentes et recherche, liste et états, fil et réponse, réclamation clôturée, envoi avec l'opération, raccourci depuis un reçu, client sans établissement, numéro). 131 tests passent.
- Le banc de débordements ne relève aucun défaut sur les trois nouveaux écrans.

### Mise en ligne
- **Déployer la nouvelle fonction** `onReclamationMessage` (déclencheur sur `reclamations/{id}/messages/{mid}`). Pas de nouvelle règle ni de nouvel index :
  `firebase deploy --only functions:onReclamationMessage --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com`
- Puis installer la nouvelle application.

### Plus tard
- Donner au client d'autres moyens de joindre le support (téléphone, WhatsApp, e-mail). Il faut d'abord que NTÊMO fixe ces coordonnées ; aucune n'est affichée tant qu'elles ne sont pas décidées.
- Ouvrir un PDF joint par le support directement dans l'application (aujourd'hui, son lien est copié pour le navigateur).

---

## Relevé de compte mensuel en PDF (02/01/2027)

Le client peut télécharger le relevé de son compte d'épargne, mois par mois, en PDF (CPT-08).

### Qui y a accès
- **Selon l'offre** (décision du 02/01/2027) : le relevé suit le droit « Relevés téléchargeables » (`RELEVES_TELECHARGEABLES`) de l'offre du client. Tous les clients sont à l'offre Gratuit tant que le paiement des abonnements n'existe pas.
- **Pour l'ouvrir à tous pendant le pilote** : dans le portail, « Offres et commissions », cocher « Relevés téléchargeables » pour l'offre Gratuit. Aucun déploiement n'est nécessaire : le serveur relit l'offre à chaque demande.
- Sans ce droit, l'écran l'explique et propose « Voir les offres ».

### Ce que voit le client
- **« Relevés de compte »** : Historique (bouton en haut à droite), Profil > Mon compte, menu > Mon argent.
- **Les mois proposés** : du mois en cours au mois d'ouverture du compte, 12 au plus, regroupés par année. Le mois en cours est un relevé provisoire, arrêté à l'heure de la demande.
- **Un mois** :
  - le solde de fin de mois, le solde de départ, les crédits et les débits ;
  - les opérations, avec le solde après chacune ;
  - le bouton « Télécharger le PDF » ouvre la feuille de partage du téléphone (enregistrer dans Fichiers ou Drive, envoyer par WhatsApp ou e-mail, imprimer).
- **Le PDF** (A4, plusieurs pages si besoin) contient :
  - la marque et le numéro du relevé (RLV-{compte}-{AAAAMM}) ;
  - l'établissement : sigle, raison sociale et, s'ils sont renseignés, agrément COBAC, adresse et ville ;
  - le titulaire et le numéro de compte ;
  - les quatre chiffres du mois et le tableau des opérations (date, libellé, référence, débit, crédit, solde) ;
  - en pied de page, la date d'édition, le numéro de page et l'invitation à signaler une erreur dans « Aide et support ».

### Comment c'est fait
- **Le serveur établit le relevé** (`clientReleve`) à partir des **écritures du registre** du compte d'épargne, la vérité comptable :
  - le solde de départ est le solde après la dernière écriture avant le mois ;
  - chaque ligne est une écriture, avec le solde après elle ;
  - les bornes du mois sont celles de Brazzaville (UTC+1).
- **Contrôle** : le serveur vérifie que les soldes s'enchaînent ligne après ligne. Un écart signalerait une écriture manquante : le relevé est alors refusé plutôt que remis faux, et l'erreur est journalisée.
- **L'application met en page le PDF** (paquets `pdf` et `printing`) sans recalculer aucun montant. Elle utilise les polices Inter et le logo de l'application.
- Un retrait mobile money refusé par l'opérateur apparaît en deux lignes, comme dans le registre : le débit du retrait, puis « Retrait non abouti : montant restitué ».
- Seul le compte d'épargne figure sur le relevé. L'argent des coffres y apparaît quand il entre ou sort (« Vers le coffre… », « Retrait du coffre… »).
- **Limite** : 2 000 lignes par mois. Au-delà, le relevé est à demander à l'agence.

### Tests
- Serveur : 3 nouveaux tests.
  - Droit de l'offre, format du mois et bornes à Brazzaville (le 31/12 à 23 h 30 UTC est déjà janvier).
  - Mois proposés : du mois en cours à l'ouverture, 12 au plus.
  - Lignes, libellés, totaux et soldes enchaînés ; un écart refuse le relevé.
  - 170 tests passent.
- Application : 5 nouveaux tests.
  - Lecture de la réponse du serveur.
  - Offre sans le droit ; compte pas encore ouvert.
  - Mois par année ; résumé et opérations d'un mois.
  - Vrai PDF produit et confié au partage ; mois sans mouvement.
  - 136 tests passent.
- Un PDF de 60 opérations a été relu page par page : 3 pages, tableau coupé proprement, pied de page numéroté.

### Mise en ligne
1. **Déployer les deux nouvelles fonctions, depuis la racine du dépôt** (`Ntemo-fin`, où se trouve `firebase.json`). Pas de nouvelle règle, pas de nouvel index, pas de migration :
   `firebase deploy --only functions:clientRelevesDisponibles,functions:clientReleve --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com`
2. Si le relevé doit être ouvert à tous pendant le pilote : cocher le droit pour l'offre Gratuit (voir plus haut).
3. Installer la nouvelle application.

### Plus tard
- ~~Garder une copie de chaque relevé envoyé~~ : fait (02/01/2027).
- ~~Envoyer le relevé chaque mois, automatiquement~~ : fait par notification (02/01/2027).

---

## Versements programmés vers un coffre et centre d'aide (02/01/2027)

Le client peut faire partir, chaque semaine ou chaque mois, une somme de son épargne vers un coffre (COF-02). L'application a aussi un centre d'aide : des articles pas à pas, classés par thème, avec une recherche.

### Versements programmés : ce que voit le client
- **Sur la page d'un coffre**, une section « Versement programmé » :
  - sans versement : « Programmer un versement » ;
  - actif : le montant et le rythme (« 5 000 FCFA · le 5 de chaque mois »), la date du prochain versement, et un avertissement si le dernier n'a pas eu lieu ; boutons « Modifier » et « Arrêter » ;
  - suspendu : la raison, et les boutons « Réactiver » et « Arrêter ».
- **L'écran de programmation** a trois étapes :
  1. le montant (100 FCFA au moins) ;
  2. chaque semaine ou chaque mois ;
  3. le jour : du lundi au dimanche, ou du 1 au 28 (le 28 au plus, pour que le versement ait lieu chaque mois, février compris).
- **Avant de confirmer**, l'écran annonce la date du premier versement. Le client confirme avec son **code PIN** : c'est un accord pour débiter son épargne à chaque échéance, comme le prélèvement automatique des tontines.
- **Arrêter** ne demande pas de code, puisque rien ne sort de l'épargne.
- **Notifications**, sans montant, qui ouvrent le coffre quand on les touche :
  - versement effectué ;
  - versement non effectué (épargne insuffisante, ou compte qui ne le permettait pas) ;
  - versement suspendu.
  - Elles ont leur filtre « Coffres » dans la liste des notifications.

### Versements programmés : les règles
- **Quand le versement part** : le jour de l'échéance, à 02 h 00 (le signal de nuit qui lance déjà les tontines et les déblocages). Il part aussi quand le client ouvre l'application ce jour-là, si la nuit ne l'a pas encore fait.
- **Jamais deux fois** : la référence du virement est fixée par le coffre et la date (`vprog-{coffre}-{date}`). Si la nuit et l'ouverture de l'application se croisent, un seul virement est écrit. L'échéance suivante n'est calculée qu'une fois.
- **Un retard ne fait qu'un versement** : si plusieurs échéances sont passées (serveur arrêté, par exemple), un seul versement part, puis la date suivante est fixée après aujourd'hui.
- **Épargne insuffisante, ou compte bloqué, suspendu ou gelé** : rien ne part, et le versement est retenté à l'échéance suivante. **Après trois échecs de suite, il est suspendu.** Le client le réactive depuis le coffre, avec son code PIN. Un versement réussi remet le compteur à zéro.
- **Sans frais** : c'est la même opération que « Ajouter au coffre » (`ALIMENTATION_COFFRE`), écrite dans le registre.
- **Un coffre clôturé** perd son versement programmé.
- **Journal d'audit** :
  - programmation, modification et arrêt par le client ;
  - chaque versement et chaque échec, au nom du système.

### Versements programmés : comment c'est fait
- Les règles pures sont dans `serveur/src/versementsProgrammes.ts` : validation, calendrier, suite après un essai, et ce que voit l'application.
- Les programmations sont gardées dans la collection Firestore `versements_programmes/{coffre}`. Seul le serveur la lit et l'écrit : aucune règle Firestore ne l'ouvre, la règle par défaut refuse tout.
- Nouvelles fonctions :
  - `clientProgrammerVersement` (code PIN) ;
  - `clientArreterVersement` ;
  - `coffresVersementsNuit` (signal de nuit).
- Fonctions modifiées :
  - `clientCompte` : exécute les versements dus avant de lire les soldes, et renvoie le versement de chaque coffre ;
  - `clientCloturerCoffre` : supprime la programmation.
- Les requêtes ne filtrent que sur un champ, donc **aucun index composé** n'est à créer.

### Centre d'aide
- **Où le trouver** :
  - Profil > Aide, « Centre d'aide » ;
  - le menu (Mon compte) ;
  - la page « Aide et support », qui montre maintenant les quatre articles les plus demandés à la place de l'ancienne liste de questions.
- **Sept thèmes, 24 articles** :

  | Thème | Articles |
  |---|---|
  | Premiers pas | 3 |
  | Dépôts et retraits | 4 |
  | Coffres | 4 |
  | Tontines | 4 |
  | Collectes | 2 |
  | Sécurité | 4 |
  | Mon compte | 3 |

- **Chaque article** a un résumé, des étapes numérotées et un encadré « Bon à savoir ». Le bouton « Écrire au support » ouvre une réclamation dont le sujet est déjà choisi.
- **La recherche** porte sur tous les articles et ignore les accents : « bloque » trouve « bloqué ».
- **Le contenu** décrit les règles de l'application telles qu'elles sont, reprises des écrans. Il n'indique aucune coordonnée ni aucune information légale.
- Il est dans `mobile/lib/models/aide.dart` et doit être tenu à jour avec les règles.

### Tests
- Serveur : 4 nouveaux tests.
  - Validation de la programmation (montant, fréquence, jour).
  - Calendrier : hebdomadaire, mensuel, changement de mois et d'année, le 28.
  - Un retard ne fait qu'un versement ; suspension après trois échecs ; un succès remet le compteur à zéro.
  - Textes des notifications, sans montant.
  - 174 tests passent.
- Application : 7 nouveaux tests.
  - Lecture du versement, rythme et échéances (même calcul que le serveur).
  - Recherche sans accents.
  - Coffre sans versement, avec un versement actif, avec un versement suspendu.
  - Formulaire : fréquence, jour, première échéance, montant minimum ; modification.
  - Centre d'aide : thèmes, article, recherche.
  - 142 tests passent.
- Aperçus relus ; aucun débordement à 320 et 360 px de large, avec le texte agrandi à 130 %.

### Mise en ligne
1. **Déployer les fonctions, depuis la racine du dépôt** (le dossier `Ntemo-fin`, où se trouve `firebase.json`, et non `serveur`). Aucune migration SQL, aucune nouvelle règle, aucun nouvel index. Les fonctions du relevé et des réclamations sont reprises dans la même commande, au cas où elles ne seraient pas encore en ligne :
   `firebase deploy --only functions:clientProgrammerVersement,functions:clientArreterVersement,functions:coffresVersementsNuit,functions:clientCompte,functions:clientCreerCoffre,functions:clientCloturerCoffre,functions:clientRelevesDisponibles,functions:clientReleve,functions:onReclamationMessage --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com`
2. Installer la nouvelle application.

### Plus tard
- Laisser le client choisir de ne verser « que jusqu'à l'objectif » du coffre.
- ~~Prévenir la veille d'un versement si l'épargne ne suffit pas~~ : fait (02/01/2027).

---

## Dépôts et retraits MTN Mobile Money et Airtel Money repensés (02/01/2027)

Les écrans « Déposer » et « Retirer » ont été refaits dans l'application. Décision du 02/01/2027 : **repenser les écrans seulement**. Les API des opérateurs restent à brancher ; il faudra pour cela les comptes sandbox MTN MoMo et Airtel Money de l'EMF.

### Ce qui change pour le client
- **Tant que le mobile money est fermé en ligne** (c'est le cas aujourd'hui), l'écran n'affiche plus un simple « Bientôt disponible ». Il montre :
  - la carte de son moyen de paiement : MTN Mobile Money ou Airtel Money, selon son numéro, avec le numéro et la mention « Bientôt disponible ». Le numéro est déjà confirmé : il n'aura rien à refaire ;
  - « Comment ça marchera », en trois étapes (montant et frais annoncés, confirmation, validation sur le téléphone ou versement sur le numéro) ;
  - quoi faire en attendant : déposer en espèces à l'agence, ou pour un retrait, rappeler que l'argent reste sur l'épargne.
  - Avec un numéro qui n'est ni MTN (06) ni Airtel (04, 05), l'écran l'explique.
- **Écran du montant** :
  - en haut, le trajet de l'argent (opérateur et numéro d'un côté, épargne de l'autre), la mention « Numéro confirmé par votre établissement » et le solde ;
  - l'ancien bandeau, dont le titre était coupé, est supprimé ;
  - un message d'erreur s'affiche juste au-dessus du bouton « Continuer » : il reste visible sur un petit écran.
- **Après confirmation**, un suivi en trois étapes : demande envoyée à l'opérateur, validation avec le code secret (dépôt) ou versement par l'opérateur (retrait), argent arrivé.
  - Pour un dépôt, un encadré « Rien ne s'affiche sur votre téléphone ? » donne trois conseils : la carte SIM, le service mobile money, la demande annulée sans débit.
  - Pour un retrait, les textes ne parlent plus d'un code secret à saisir : l'opérateur verse l'argent, et s'il n'y arrive pas, le montant revient sur l'épargne.
- **Le numéro reste celui du compte**, confirmé par l'établissement : le client ne peut pas choisir un autre numéro.

### Rien à déployer côté serveur
Seule l'application change.

### Tests
- Application : 2 nouveaux tests.
  - Dépôt MTN de bout en bout, avec un serveur simulé : montant minimum, frais, confirmation, attente, puis dépôt reçu.
  - Écran fermé pour un numéro Airtel ; numéro hors MTN et Airtel.
  - 144 tests passent.
- Aucun débordement à 320 et 360 px de large, avec le texte agrandi à 130 %.

### Pour ouvrir le mobile money en ligne
Il faut :
- les comptes marchands et les sandbox MTN MoMo et Airtel Money, au nom de l'EMF ;
- leurs clés, saisies par l'équipe dans Secret Manager ;
- le branchement des API côté serveur (demande de paiement, versement, confirmation signée par webhook) ;
- l'ouverture de `modeMobileMoney`.

---

## Coffres partagés et rémunération des coffres bloqués (02/01/2027)

Deux fonctions prévues dans l'analyse arrivent : les **coffres partagés** [COF-05] et la **rémunération des coffres bloqués** [COF-06]. Les règles ci-dessous sont des **propositions, à faire valider par l'EMF**.

### Coffres partagés : ce que voit le client
- **Le propriétaire** ouvre la page de son coffre, section « Coffre partagé », puis « Partager ce coffre ».
  - Une fenêtre rappelle les règles, puis il reçoit un code de 8 caractères à envoyer par SMS ou sur WhatsApp.
  - Il voit chaque participant, ce qu'il a versé et sa part du coffre.
  - Il peut retirer un participant, changer de code ou arrêter le partage.
- **Un proche** va dans l'onglet Coffres, « Rejoindre un coffre partagé », et saisit le code.
  - Il voit le coffre (nom, catégorie, objectif, échéance, nombre de participants) et les règles, puis le rejoint.
  - Ensuite, le coffre apparaît dans « Partagés avec moi ». Sa page montre le montant du coffre, ce que le proche y a versé, et deux actions seulement : « Verser dans ce coffre » et « Quitter ce coffre ».
- Sur la carte du coffre : « partagé » chez le propriétaire, « Coffre d'Awa M. » chez un participant.

### Coffres partagés : les règles
- **Même établissement** : le coffre et ses participants doivent être clients du même EMF.
- **10 participants au plus** par coffre, en plus du propriétaire. Une personne peut participer à 10 coffres partagés au plus.
- **L'argent versé appartient au propriétaire** : lui seul retire, débloque, programme un versement ou clôture.
- **Confidentialité** :
  - les participants ne voient ni le code, ni les autres participants, ni le détail de leurs versements : seulement le montant total et leurs propres versements ;
  - le nom montré aux autres est le prénom suivi de l'initiale du nom (« Awa M. »).
- **Verser dans le coffre d'un proche demande le code PIN**, comme une contribution à une collecte, car l'argent ne revient plus à la personne. Verser dans son propre coffre reste sans PIN.
- **Quitter, être retiré, changer de code** :
  - chacun peut quitter un coffre à tout moment ; ce qu'il a versé y reste ;
  - un participant retiré peut revenir avec le code en cours ;
  - un nouveau code rend l'ancien inutilisable, mais les participants restent.
- **Arrêter le partage ou clôturer le coffre** retire tous les participants.
- **Notifications, sans montant** :
  - au propriétaire, quand quelqu'un rejoint, verse ou part ;
  - au participant, quand il est retiré ou que le partage est fermé.

### Rémunération des coffres bloqués
- **Le taux est réglé par l'EMF** dans le portail (fiche de l'EMF, onglet Paramètres, « Rémunération des coffres bloqués »). C'est un taux annuel entre 0 et 20 %, à 0 par défaut : pas de rémunération.
- **Seul un coffre bloqué est rémunéré.** Son taux est fixé à la création et ne change plus. Un nouveau taux ne vaut que pour les coffres créés ensuite.
- **Calcul** :
  - chaque jour, les intérêts courent sur le solde du coffre à la fin de la journée (heure de Brazzaville), de la création jusqu'à la date de déblocage ;
  - formule : somme des soldes × taux / 365, arrondie au franc inférieur.
- **Versement** :
  - dans le coffre, au début de chaque mois pour le mois écoulé, puis à la date de déblocage pour les derniers jours ;
  - les intérêts restent bloqués avec le coffre ;
  - une période n'est jamais calculée deux fois.
- **Qui paie** : l'EMF, sur un nouveau compte de charges `CHARGES_EMF`. Dans le portail, rubrique Comptes, une carte « Intérêts versés » apparaît dès le premier versement.
- **Ce que voit le client** :
  - à la création d'un coffre bloqué, le taux et un exemple (« environ 3 500 FCFA sur un an pour 100 000 FCFA ») ;
  - sur la page du coffre, le taux, les intérêts déjà versés, ce qui est acquis depuis le dernier versement, et la date du prochain versement ;
  - une notification « Intérêts versés ».
- **Avant un retrait ou une clôture**, les intérêts d'une période terminée sont d'abord versés. Un coffre clôturé avant la fin du mois ne reçoit pas les intérêts de ce mois.

### Comment c'est fait
- **Base du registre** : nouveau fichier `sql/008_coffres_partages_interets.sql`.
  - Compte `CHARGES_EMF` et type d'opération `INTERETS_COFFRE`.
  - Dans `coffres` : le taux (protégé par la base, comme la date de déblocage) et le code de partage.
  - Tables `coffre_participants` et `interets_coffres` : on y ajoute des lignes, on n'en supprime jamais.
  - Il faut PostgreSQL 17 ou plus (le registre en ligne est en version 18).
  - Le code actuellement en ligne continue de marcher avec ce fichier appliqué : vérifié sur une base de test.
- **Serveur** :
  - six nouvelles fonctions : `clientPartagerCoffre`, `clientArreterPartageCoffre`, `clientApercuCoffrePartage`, `clientRejoindreCoffre`, `clientQuitterCoffre`, `clientRetirerParticipantCoffre` ;
  - une tâche de nuit, `coffresInteretsNuit` ;
  - `clientCompte` renvoie aussi les coffres rejoints, le partage et les intérêts ;
  - chaque action est écrite dans le journal d'audit.
- **Règles Firestore** : le taux est un paramètre facultatif de l'EMF, entre 0 et 20 %.
- **Centre d'aide** : deux nouveaux articles, « Épargner à plusieurs dans un coffre » et « Les intérêts d'un coffre bloqué ».

### Tests
- **Serveur, sur une vraie base PostgreSQL** (178 tests passent) :
  - partage, versements des participants, retrait réservé au propriétaire, départ puis retour, clôture ;
  - places limitées, autre EMF refusé, nouveau code, arrêt du partage ;
  - intérêts jour par jour, versés au mois puis à la date de déblocage, une seule fois, payés par l'EMF, registre équilibré ;
  - découpage des périodes et arrondis.
- **Règles Firestore** : un test pour le taux (accepté à 3,5 %, refusé à 25 %). Il tourne dans l'émulateur : à lancer par l'équipe avec `cd tests-regles && npm test`.
- **Portail** : 91 tests passent.
- **Application** : 7 nouveaux tests, 151 passent.
  - Lecture des données du serveur, taux écrit « 3,5 % », « d'Awa ».
  - Page de mon coffre (rémunération, partage, code, participants).
  - Page du coffre d'un proche (verser ou quitter, jamais retirer).
  - Liste « Partagés avec moi ».
  - Rejoindre avec un code.
  - Taux annoncé à la création.
- **Affichage** : aucun débordement à 320 et 360 px de large, avec le texte agrandi à 130 %.

### Mise en ligne
L'ordre compte :
1. **D'abord la base** : appliquer `sql/008_coffres_partages_interets.sql` avec `outils/migrer.ts`, voir « Mettre le serveur en ligne » plus bas.
2. **Ensuite les fonctions et les règles**, depuis la racine du dépôt :
   ```bash
   cd ~/Documents/Ntemo-fin && firebase deploy --only functions,firestore:rules --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
   ```
3. **Puis le site** (réglage du taux dans le portail) : `firebase deploy --only hosting` avec les mêmes `--project` et `--account`.
4. **Enfin la nouvelle APK.**

### À faire valider par l'EMF
- **Le taux**, qui engage l'EMF. Vérifier aussi qu'il est compatible avec sa convention de compte et avec la réglementation COBAC.
- **Les règles du partage** : l'argent versé appartient au propriétaire, 10 participants au plus, même établissement.
- **Les textes légaux à compléter** : les CGU devront mentionner le partage et la rémunération.

### Plus tard
- ~~Laisser un participant programmer ses propres versements vers un coffre partagé~~ : fait (02/01/2027).
- ~~Afficher les intérêts dans le relevé mensuel~~ : fait (02/01/2027).

---

## Vérification des pièces d'identité et du selfie (02/01/2027)

Avant, l'application acceptait n'importe quelle image comme pièce d'identité : une photo de la galerie, un paysage, la pièce d'une autre personne. Pour le selfie, le cadre « bougeait » : l'écran tournait avec le téléphone, et l'ovale affiché ne correspondait pas à la zone vraiment contrôlée. La photo envoyée était l'image entière, pas ce qu'il y avait dans le cadre.

Deux contrôles s'ajoutent désormais à l'examen de l'agent de l'EMF, qui reste **le seul à décider** :
1. **sur le téléphone**, au moment de la photo : ML Kit lit la pièce (texte, photo du titulaire) et le visage du selfie, sans rien envoyer ;
2. **sur le serveur**, après l'envoi : Google Cloud Vision relit les photos et les compare avec ce que le client a saisi.

### Ce que voit le client
- **Caméra seulement pour la pièce et le selfie** sur le téléphone : plus de choix « galerie ». La galerie reste proposée sur le web et pour le justificatif de domicile.
- **L'écran reste en portrait** pendant la prise : il ne tourne plus quand le client incline le téléphone.
- **Le cadre affiché est exactement la zone gardée** : la photo envoyée est recadrée sur le cadre (une petite marge en plus), redressée et allégée (1 600 px de large au plus).
- **Pièce** :
  - le cadre au format carte a des coins épais pour aligner les bords ;
  - le téléphone lit la pièce en direct et guide le client : « Gardez toute la pièce dans le cadre », « Approchez la pièce du téléphone », « Tenez le téléphone immobile », « Pièce non reconnue : montrez le recto, côté photo » ;
  - la photo se prend **toute seule** quand c'est bien une pièce, dans le cadre et immobile pendant environ une seconde (photo nette) ; le déclencheur reste disponible.
- **Selfie** :
  - le visage est contrôlé par rapport à l'ovale affiché, quelle que soit la taille de l'écran ;
  - le client doit **cligner des yeux** : une photo imprimée ou affichée sur un autre écran ne cligne pas ;
  - un instant de travers ne remet plus tout à zéro : la progression recule doucement ;
  - les consignes ne clignotent plus : elles changent seulement après quelques images identiques.
- **Après la photo**, l'application relit la photo recadrée et affiche le résultat : « Pièce reconnue » (avec ce qui a été lu : numéro, nom, bande MRZ, photo) ou « Pièce non reconnue » et un conseil.
  - Une pièce non reconnue ne peut pas être utilisée tout de suite : il faut la reprendre.
  - Après 3 essais, « Utiliser quand même » apparaît (pièce abîmée, reflet tenace). La photo part avec la mention « non reconnue » et l'agent la regarde de près.
- La liste des photos indique « Pièce reconnue », « Visage vérifié » ou « Non reconnue ».

### Ce que voit l'agent de l'EMF
Dans l'examen d'un dossier, une nouvelle carte **« Contrôles automatiques »**, à côté de la comparaison :
- les alertes en tête, par exemple « Le numéro saisi n'a pas été trouvé sur la pièce », « Aucun visage détecté sur le selfie », « Le téléphone n'a pas reconnu le verso (envoyé après 3 essais) », « Selfie pris sans le clignement des yeux demandé » ;
- un tableau oui/non :
  - recto et verso reconnus comme une pièce ;
  - photo du titulaire sur le recto ;
  - numéro, nom, prénoms et date de naissance retrouvés sur la pièce ;
  - un seul visage sur le selfie ;
  - ce qu'a vu le téléphone du client ;
- « Rien à signaler » quand tout concorde. La lecture arrive quelques secondes après l'envoi, et la carte se met à jour seule.

### Comment la pièce est reconnue
Mêmes règles sur le téléphone (`mobile/lib/services/controle_piece.dart`) et sur le serveur (`serveur/src/verificationPiece.ts`) :
- **Recto, ou page photo du passeport** : une photo du titulaire ou une bande MRZ, et du texte de pièce. Le texte de pièce, c'est au moins deux mots comme « République », « Congo », « Carte », « Identité », « Nom », « Naissance », « Passeport »…, ou le numéro saisi.
- **Verso** : la bande MRZ (les lignes avec des « < »), ou du texte de pièce.
- **Numéro** : les espaces, tirets et points sont ignorés ; les confusions de lecture O/0 et I/1 sont tolérées.
- **Nom et prénoms** : sans accents ni majuscules.
- **Date de naissance** : écrite en clair (12/03/1990, 12.03.1990…) ou dans la MRZ (900312).

### Confidentialité
- Le texte lu sur la pièce **n'est pas gardé** : seulement des oui/non et des nombres.
- Le résultat est dans une nouvelle collection, `verifications_kyc/{dossier}`. **Seuls l'EMF et les auditeurs** peuvent la lire, pas le client (il ne voit pas ce qui a été contrôlé), et seul le serveur y écrit.
- Les contrôles envoyés par le téléphone sont filtrés par le serveur : il ne garde que les indicateurs attendus.
- Les photos sont envoyées à Google Cloud Vision pour la lecture. **La politique de confidentialité et les CGU devront le mentionner** (Google comme sous-traitant, lecture automatique des pièces).

### Limites, à connaître
- Ces contrôles écartent les erreurs et les tricheries simples : paysage, capture d'écran d'autre chose, pièce d'une autre personne, selfie sans visage.
- Ils **ne prouvent pas qu'une pièce est authentique** : une photocopie couleur ou un faux bien fait peut passer.
- Ils **ne comparent pas le visage du selfie à la photo de la pièce**. Cela demanderait un prestataire spécialisé de vérification d'identité, avec un contrat et un coût par dossier, à étudier avec l'EMF.
- L'agent reste donc le contrôle final : il compare les visages et regarde la pièce.

### Comment c'est fait
- **Application** :
  - dépendances `google_mlkit_text_recognition` (lecture du texte, sur le téléphone) et `image` (recadrage) ;
  - `camera_identite.dart` revu : portrait verrouillé, correspondance exacte écran ↔ image de la caméra (miroir pour la caméra avant), lecture en direct de la pièce, clignement, recadrage hors du fil de l'interface, relecture de la photo recadrée ;
  - nouveau type de prise « document » pour le justificatif de domicile (cadre A4, sans lecture).
- **Serveur** :
  - `clientSoumettreKyc` crée aussi `verifications_kyc/{dossier}` avec les contrôles du téléphone ;
  - nouvelle fonction `onDossierKycCree`, qui lit le recto, le verso et le selfie avec Cloud Vision (texte et visages) et écrit la synthèse ;
  - si l'API ne répond pas, la carte l'indique (« l'API Cloud Vision n'est pas activée », « quota atteint ») et l'agent examine les photos lui-même ;
  - dans l'émulateur, la lecture n'est pas faite.
- **Règles Firestore** : `verifications_kyc` lisible par l'EMF et les auditeurs, écriture interdite depuis les applications.
- **Portail** : carte « Contrôles automatiques » dans `ClientsModule.tsx`, logique dans `services/kycControles.ts`.

### Tests
- **Serveur** : 7 nouveaux tests, 185 passent. Ils couvrent la pièce reconnue ou non, le numéro, le nom et la date retrouvés, les alertes, le filtrage des contrôles du téléphone et les messages quand Cloud Vision ne répond pas.
- **Règles Firestore** : un test pour `verifications_kyc`. Il tourne dans l'émulateur : à lancer par l'équipe avec `cd tests-regles && npm test`.
- **Portail** : 1 nouveau test, 92 passent.
- **Application** : 10 nouveaux tests, 161 passent. Ils couvrent :
  - la reconnaissance (recto, verso, paysage, feuille vide) ;
  - le cadrage ;
  - le clignement ;
  - les consignes stables ;
  - la correspondance écran ↔ image ;
  - le recadrage d'une vraie image JPEG.
- **À tester sur un téléphone** (la caméra ne marche pas dans les tests automatiques) : prise de la pièce (recto, verso), passeport, selfie avec clignement, pièce non reconnue puis « Utiliser quand même ».

### Mise en ligne
1. **Activer l'API Cloud Vision** (une fois) :
   ```bash
   gcloud services enable vision.googleapis.com --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
   ```
   Le compte de service des fonctions a déjà les droits nécessaires. Le coût se compte par image (trois par dossier) ; les premières images de chaque mois sont gratuites. Vérifier le tarif en cours sur la page de Cloud Vision.
2. **Fonctions et règles**, depuis la racine du dépôt :
   ```bash
   cd ~/Documents/Ntemo-fin && firebase deploy --only functions,firestore:rules --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
   ```
3. **Le site** (carte de l'agent) : `firebase deploy --only hosting` avec les mêmes `--project` et `--account`.
4. **La nouvelle APK.**

Les dossiers déjà envoyés n'ont pas de contrôles : la carte l'indique.

### Plus tard
- Comparer le selfie à la photo de la pièce avec un prestataire de vérification d'identité, si l'EMF le souhaite.
- ~~Lire aussi les dates de délivrance et d'expiration sur la pièce~~ : fait (02/01/2027).

---

## Relevés mensuels, versements des participants, dates de la pièce et APK allégée (02/01/2027)

Ce lot reprend les améliorations laissées « pour plus tard » dans les lots précédents.

**Décision du 02/01/2027** : l'abonnement payant se paiera **par MTN Mobile Money ou Airtel Money**. L'application l'annonce déjà. Le paiement sera construit quand les API des opérateurs seront branchées.

### Relevé de compte : envoyé chaque mois et gardé à l'identique
- **Chaque nuit**, une nouvelle tâche (`relevesMensuelsNuit`) établit le relevé du mois qui vient de se terminer, pour chaque compte d'épargne ouvert avant la fin de ce mois.
  - Elle le garde, puis prévient le client : « Relevé de compte disponible ».
  - La notification ouvre directement le relevé du mois, et ne contient aucun montant.
  - Un compte déjà traité est passé : la tâche peut tourner plusieurs nuits de suite sans rien refaire ni renvoyer.
  - Rien n'est envoyé si le relevé téléchargeable n'est pas inclus dans l'offre.
- **Copie gardée** :
  - un mois terminé est établi une seule fois, à la première demande du client ou par l'envoi mensuel ;
  - il est ensuite redonné **à l'identique**, même si le nom de l'établissement ou les coordonnées du client ont changé depuis ;
  - le mois en cours n'est jamais gardé, puisqu'il change encore.
- **Où** : collection `releves_compte/{compte}_{AAAAMM}`, avec une empreinte SHA-256 du contenu.
  - Seul le serveur la lit et l'écrit ; les règles Firestore ferment déjà tout ce qui n'est pas ouvert.
  - C'est le contenu du relevé qui est gardé, pas le fichier PDF : l'application refait le même PDF à partir de lui.
  - Ce choix s'écarte du modèle de données (table `releves_compte` avec `pdf_path`) : il évite une migration et un générateur de PDF sur le serveur.

### Relevé : les coffres et leurs intérêts
- Nouvelle section **« Mes coffres »**, sur l'écran du relevé et dans le PDF. Pour chaque coffre ouvert pendant le mois, elle donne :
  - le solde au début et à la fin du mois ;
  - les versements, les retraits et les **intérêts reçus** ;
  - la mention « clôturé », le cas échéant.
- Le PDF indique le total des intérêts versés par l'établissement dans le mois.
- **Contrôle** : pour chaque coffre, début + versements + intérêts − retraits doit donner la fin. Sinon le relevé est refusé plutôt que remis faux, comme pour l'épargne.
- Les relevés gardés avant ce lot n'ont pas cette section : l'application l'accepte.

### Versements programmés
- **La veille de chaque échéance**, le client est prévenu si son épargne ne suffit pas : « Versement programmé demain ». Il a ainsi le temps de déposer.
  - Une seule notification par échéance, sans montant.
  - Pas de rappel pour un versement suspendu.
- **Les participants d'un coffre partagé** peuvent programmer leurs propres versements vers le coffre d'un proche, avec le même écran et le même code PIN.
  - Chacun a sa propre programmation (`versements_programmes/{coffre}_{personne}`), et ses versements ont leur propre référence : ils ne se confondent jamais avec ceux du propriétaire le même jour.
  - L'écran rappelle que l'argent appartient ensuite au propriétaire du coffre.
  - La programmation d'un participant s'arrête seule quand il quitte le coffre, quand il en est retiré, quand le partage est arrêté ou quand le coffre est clôturé.

### Vérification de la pièce : dates de délivrance et d'expiration
- Cloud Vision cherche aussi sur la pièce les dates de délivrance et d'expiration saisies par le client, en clair ou dans la bande MRZ.
- Dans le portail, la carte « Contrôles automatiques » a deux lignes de plus. Une alerte apparaît si la date d'expiration (ou de délivrance) saisie n'est pas sur la pièce.

### APK allégée
- Les modèles ML Kit (lecture des pièces, visages) ne sont plus embarqués. Les **services Google Play** du téléphone les fournissent, et les téléchargent dès l'installation de l'application.
- Tailles : environ 31 Mo pour arm64-v8a au lieu de 56 Mo, c'est-à-dire moins qu'avant la vérification des pièces (43 Mo).
- **Limite** : sur un téléphone sans services Google Play (certains Huawei récents), la lecture automatique n'a pas lieu. La caméra reste utilisable avec le déclencheur, et le serveur relit quand même la pièce avec Cloud Vision.

### Pas fait
- **Comparer le selfie à la photo de la pièce.** Il faut pour cela un prestataire de vérification d'identité, avec un contrat et un coût par dossier. Rien n'est branché tant que l'EMF n'en a pas choisi un.

### Tests
- **Serveur** : 190 tests passent. Nouveaux tests :
  - résumé des coffres sur une vraie base PostgreSQL (versements et intérêts) ;
  - contrôle des soldes des coffres ;
  - copie et envoi du mois précédent ;
  - identifiants et références des versements de participants ;
  - rappel de la veille ;
  - notifications (mois écrit en toutes lettres, sans montant) ;
  - dates de la pièce.
- **Portail** : 92 tests passent.
- **Application** : 163 tests passent. Nouveaux tests :
  - section « Mes coffres », à l'écran et dans le PDF ;
  - versement programmé d'un participant ;
  - lien et icônes des nouvelles notifications.
- **Affichage** : aucun débordement à 320 et 360 px de large, texte agrandi à 130 %.

### Mise en ligne
1. **Fonctions**, depuis la racine du dépôt. Pas de migration, pas de nouvelle règle, pas de nouvel index :
   ```bash
   cd ~/Documents/Ntemo-fin && firebase deploy --only functions --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
   ```
2. **Le site** (deux lignes de plus dans la carte de l'agent) : `firebase deploy --only hosting`, avec les mêmes `--project` et `--account`.
3. **La nouvelle APK.**

Le premier envoi mensuel aura lieu la nuit qui suit la mise en ligne, pour le mois écoulé.

---

## Rappels des pièces à refaire et consultation hors ligne (02/01/2027)

### Rappels aux clients dont la pièce n'est pas valable
- **Dès la décision de l'agent**, le client reçoit une notification :
  - dossier validé ;
  - dossier à compléter ;
  - ou dossier refusé.
  Le motif choisi par l'agent y figure (140 caractères au plus). Toucher la notification ouvre l'écran « Vérification d'identité ».
- **Si rien n'est renvoyé**, un rappel part 3 jours après la décision, puis un « dernier rappel » 7 jours après.
  - Les rappels s'arrêtent dès qu'un nouveau dossier est envoyé.
  - Ils s'arrêtent aussi si le niveau demandé est déjà atteint ou si le compte n'est plus actif.
- **Pas de rappel** :
  - pour un refus définitif (client mineur, fraude, pièce falsifiée) ;
  - ni pour le refus posé automatiquement à la suppression d'un compte.
- Chaque notification a une clé unique : elle ne part jamais deux fois, même si la tâche de nuit est rejouée.

### Consultation hors ligne
- **Sans réseau**, le client ouvre l'application avec son code PIN ou son empreinte, vérifiés sur le téléphone. Il retrouve les données de sa dernière connexion :
  - solde et historique ;
  - coffres, tontines et collectes ;
  - notifications ;
  - relevés déjà ouverts (les 3 derniers) ;
  - centre d'aide.
- Un bandeau indique « Hors ligne · données du … — consultation seulement ».
- **Les opérations d'argent sont bloquées**, avec une explication :
  - dépôt, retrait, transfert, cotisation ;
  - réglages protégés par le code PIN.
- **Au retour du réseau**, tout est relu automatiquement (essai toutes les 30 secondes). L'appareil est revérifié :
  - déconnecté à distance : le client est sorti ;
  - compte bloqué : l'écran de blocage s'affiche.
- **Sécurité** :
  - les données gardées sont chiffrées par le coffre du système (Keystore Android, Trousseau iPhone), au nom du client ;
  - le code PIN n'est jamais gardé, seulement une empreinte salée (PBKDF2-HMAC-SHA256, 60 000 tours) ;
  - tout est effacé à la déconnexion, ou après 5 codes erronés sans réseau.
- **Limites** :
  - pour ouvrir l'application hors ligne, le client doit avoir saisi son code PIN au moins une fois avec une connexion sur ce téléphone, depuis cette version ;
  - un code PIN changé sur un autre appareil reste l'ancien hors ligne sur celui-ci, jusqu'à la prochaine saisie en ligne ;
  - le solde affiché hors ligne peut ne plus être à jour.

### Tests
- **Serveur** : 193 tests passent. Nouveaux tests : notifications de décision et de rappel, calendrier des rappels (3 et 7 jours, arrêt dès un nouveau dossier, refus définitif).
- **Portail** : 92 tests passent.
- **Application** : 174 tests passent. Nouveaux tests :
  - empreinte du code PIN (vecteur de référence), 5 essais puis effacement ;
  - données gardées par client, 3 relevés au plus, effacement ;
  - ouverture hors ligne sans appel au serveur, revérification au retour du réseau ;
  - bandeau, opération d'argent refusée hors ligne ;
  - icônes des notifications d'identité.
- **Affichage** : aucun débordement à 320 et 360 px de large, texte agrandi à 130 %, en clair et en sombre.

### Mise en ligne
1. **Fonctions**, depuis la racine du dépôt. Pas de migration, pas de nouvelle règle, pas de nouvel index :
   ```bash
   cd ~/Documents/Ntemo-fin && firebase deploy --only functions --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
   ```
2. **La nouvelle APK.**

Les clients déjà concernés avant la mise en ligne sont rattrapés la première nuit. Tout dossier à compléter ou refusé (pour une raison corrigible) dans les 30 derniers jours, et resté sans suite, reçoit un seul rappel : le dernier dû. Au-delà de 30 jours, rien n'est envoyé.

---

## Outils pour l'équipe technique

### Développer sans toucher aux données réelles (mode émulateur)

Firebase fournit une copie locale de la base et de l'authentification. Il faut **Java 21 ou plus récent** : sur ce poste, Java 25 est installé, mais SDKMAN impose Java 17 par défaut. D'où le `export` ci-dessous.

```bash
# Terminal 1 : le registre financier (PostgreSQL local), puis les émulateurs avec les Cloud Functions
cd serveur && npm install && node outils/pg-dev.ts demarrer && node outils/seed-registre.ts && npm run build && cd ..
export JAVA_HOME=/usr/lib/jvm/java-25-openjdk PATH=/usr/lib/jvm/java-25-openjdk/bin:$PATH
# --project : le même identifiant que le site et les scripts de démonstration (sans lui, la connexion échoue)
firebase emulators:start --only auth,firestore,storage,functions --project project-11ec6340-9952-4350-aed

# Terminal 2 : créer les comptes de démonstration (mot de passe : demo1234),
# puis des clients avec leurs dossiers KYC
node admin-tools/seed-emulateur.mjs
node admin-tools/seed-clients-emulateur.mjs

# Terminal 3 : lancer le site branché sur les émulateurs
cd web && npm run dev:emulateurs
```

Comptes de démonstration (`@demo.local`) :
- `superadmin`, `admin`, `support`, `commercial` (NTÊMO) ;
- `gestionnaire`, `valideur` et `conformite` (EMF `emf-demo`) ;
- `gestionnaire-autre` (EMF `emf-autre`) ;
- `auditeur`. L'interface des émulateurs (http://127.0.0.1:4000) permet de voir les données.

> En mode émulateur, évitez d'ouvrir plus de 2 ou 3 onglets de l'application en même temps. L'émulateur fonctionne en HTTP/1.1, et Chrome limite à 6 les connexions simultanées vers un même serveur : au-delà, les lectures restent bloquées. Ce problème n'existe pas en production, où Firestore utilise HTTP/2.

### Lancer l'application mobile sur les émulateurs

```bash
cd mobile
flutter run --dart-define=EMULATEURS=true                     # simulateur Android (voit l'ordinateur en 10.0.2.2)
flutter run -d web-server --web-port 5180 --dart-define=EMULATEURS=true   # dans le navigateur
```
- **Bandeau « MODE TEST »** : il s'affiche sur l'écran de connexion. Le mode émulateur est refusé hors du mode debug.
- **Connexion** : numéro d'un client de démonstration (par exemple 06 555 00 11) et mot de passe `demo1234`. Le test anti-robot est simulé.
- **Vrai téléphone** : ajouter `--dart-define=EMULATEUR_HOTE=<adresse IP de l'ordinateur>`. Les émulateurs doivent alors écouter sur le réseau (`"host": "0.0.0.0"` dans `firebase.json`, en local seulement).
- **Contrôles** : `flutter analyze` et `flutter test`.

### Rejouer les parcours dans le navigateur

Le premier script de démonstration (`seed-emulateur.mjs`) **vide d'abord la base de l'émulateur**. Relancer les deux scripts redonne donc toujours exactement les mêmes données de départ.

Avec les émulateurs démarrés, les données de démonstration rechargées et le site lancé (`npm run dev:emulateurs`), lancez les parcours **dans cet ordre** :
```bash
cd tests-e2e && npm install
# D'abord ceux qui comptent sur les données de départ :
node parcours-ambassadeurs.mjs
node parcours-tableau.mjs
node parcours-tableau-emf.mjs
node parcours-audit.mjs
node parcours-registre.mjs
node parcours-rapprochement.mjs
node parcours-facturation.mjs
# Puis ceux qui modifient les données (dossiers validés, réclamations traitées…) :
# (conformite et guichet AVANT kyc et validations, qui créent une alerte et débitent un client)
node parcours-conformite.mjs
node parcours-guichet.mjs
node parcours-reclamations.mjs
node parcours-kyc.mjs
node parcours-tontines.mjs
node parcours-validations.mjs
node parcours-avoirs.mjs
node parcours-pieces-jointes.mjs
node parcours-listes.mjs
node parcours-taches.mjs
node parcours-regles-tontine.mjs
node parcours-personnel.mjs
node parcours-journal.mjs   # altère volontairement le journal : recharger les données ensuite
# L'application mobile (inscription → dossier → validation dans le portail) :
node parcours-connexion-mobile.mjs # connexion : création de compte, mot de passe, suspension, mot de passe oublié, Google
node parcours-mobile-client.mjs   # appels de l'application, cas d'erreur compris
node parcours-app-mobile.mjs      # la vraie application Flutter, lancée en web sur le port 5180
node parcours-argent-mobile.mjs   # dépôts, retraits, plafonds, double validation, cloisonnement
node parcours-coffres-mobile.mjs  # coffres : création, limite, blocage, déblocage anticipé, clôture
node parcours-tontines-mobile.mjs # tontines : offre, code, membres, garanties, cotisations, retards, fin de cycle
node parcours-tontines-app.mjs    # tontines dans la vraie application : cotiser, rejoindre avec un code, accepter
node parcours-securite-mobile.mjs # sécurité du compte : code PIN, empreinte, appareils, blocage, réinitialisation
node parcours-collectes-mobile.mjs # collectes : création, code, contributions, retraits, double validation, clôture
node parcours-collectes-app.mjs    # collectes dans la vraie application : créer, contribuer, demander et approuver un retrait
node parcours-exclusion-prelevement.mjs # tontines : prélèvement automatique (PIN), exclusion après retards, cagnotte recalculée
node parcours-exclusion-app.mjs    # les mêmes, dans la vraie application : interrupteur, « Retards répétés », vue de l'exclu
# Enfin, après avoir rechargé les données (registre et émulateurs) : il attend les premiers numéros d'avoir
node parcours-reglement-avoirs.mjs
```
Les captures d'écran sont enregistrées dans `tests-e2e/captures/`.

**Protection :** un parcours refuse de démarrer si le site visé n'est pas en mode émulateur (`tests-e2e/garde.mjs`). Si un `npm run dev` ordinaire occupe déjà le port 5173, lancez `npm run dev:emulateurs -- --port 5174 --strictPort`, puis les parcours avec `BASE_URL=http://localhost:5174`.

### Tester le calcul des frais

```bash
cd web && npm test
```

### Tester le registre financier

Il faut PostgreSQL installé localement (`initdb` et `pg_ctl`). Une base jetable est créée et détruite à chaque lancement.
```bash
cd serveur && npm install && npm test
```

### Tester les règles de sécurité

```bash
export JAVA_HOME=/usr/lib/jvm/java-25-openjdk PATH=/usr/lib/jvm/java-25-openjdk/bin:$PATH
cd tests-regles && npm test
```

### Publier les règles de sécurité et les index en ligne

Après chaque modification de `firestore.rules`, `storage.rules` ou `firestore.indexes.json`, et une fois les tests passés :
```bash
firebase deploy --only firestore:rules,firestore:indexes --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
# Storage : uniquement après le passage à l'offre Blaze et l'activation de Storage dans la console
firebase deploy --only storage --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
```

### Mettre le serveur en ligne

1. Si le dossier `serveur/sql/` a reçu un nouveau fichier, l'appliquer au registre en ligne. Il faut deux terminaux.

   **Terminal 1** : ouvrir le tunnel, puis le laisser ouvert.
   ```bash
   cloud-sql-proxy --port 5434 --token "$(gcloud auth print-access-token --account testnetdeveloper61@gmail.com)" project-11ec6340-9952-4350-aed:africa-south1:ntemo-registre
   ```

   **Terminal 2** : appliquer les fichiers.
   ```bash
   cd serveur
   read -rsp "Mot de passe postgres : " PGPASSWORD; echo; export PGPASSWORD
   REGISTRE_URL="postgresql://postgres@127.0.0.1:5434/ntemo?sslmode=disable" node outils/migrer.ts
   unset PGPASSWORD
   ```
2. Déployer :
   ```bash
   firebase deploy --only functions --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
   ```
3. Pour changer le mot de passe du registre, le modifier d'abord dans Cloud SQL. Ensuite, lancer `firebase functions:secrets:set REGISTRE_MDP` (avec les mêmes `--project` et `--account`), puis redéployer.

### Mettre le site web en ligne (Firebase Hosting)

```bash
firebase deploy --only hosting --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
```
- **Construction** : le site est d'abord construit (`npm --prefix web run build`), puis publié depuis `web/dist`. Il est servi à l'adresse https://project-11ec6340-9952-4350-aed.web.app.
- **Liens directs** : toutes les adresses renvoient vers `index.html`, ce qui permet d'ouvrir directement un lien comme `/admin/tableau`.
- **Cache** : les pages ne sont jamais gardées en cache, pour qu'une nouvelle version s'affiche tout de suite. Les fichiers de `/assets/`, dont le nom change à chaque version, sont gardés en cache un an.
- **Sécurité** : en-têtes `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, HSTS et `Permissions-Policy`. Une politique de sécurité du contenu (CSP) reste à ajouter.
- **Retour en arrière** : depuis la console Firebase, rubrique Hosting, puis Historique des versions.


### Construire l'IPA avec Codemagic (iPhone)

Une IPA ne peut pas être construite sous Linux. Codemagic la construit sur un Mac dans le cloud, en suivant le fichier `codemagic.yaml` à la racine du dépôt. Elle est ensuite envoyée sur TestFlight, d'où on l'installe sur un iPhone.

**Déjà prêt dans le projet**
- L'identifiant de l'app iOS est `com.ntemoconsulting.NtemoFin`, le même que sur Android et dans Firebase.
- Le `Podfile` vise iOS 15. Les autorisations caméra, photos et Face ID sont expliquées au client. Les notifications sont déclarées (droit `aps-environment`, réveil `remote-notification`).

**À faire une fois**
1. **Apple** : un compte Apple Developer (99 $/an).
   - Dans « Certificates, Identifiers & Profiles », créer l'identifiant `com.ntemoconsulting.NtemoFin` avec la capacité **Push Notifications**.
   - Dans App Store Connect, créer l'app « NTÊMO Fin » avec cet identifiant.
2. **Clé API App Store Connect**.
   - Dans App Store Connect, aller dans « Utilisateurs et accès », puis « Intégrations », puis « Clés API ». Créer une clé avec le rôle « App Manager ».
   - Dans Codemagic, la déposer dans « Team settings », puis « Integrations », puis « Developer Portal », sous le nom **`ntemo_asc`**. Le fichier `.p8` ne se télécharge qu'une fois : le garder en lieu sûr, ne jamais le mettre dans le dépôt.
3. **Notifications** : dans le portail Apple, créer une clé APNs. La déposer dans la console Firebase, rubrique « Paramètres du projet », onglet « Cloud Messaging », section « Application Apple ».
4. **Firebase iOS** : ajouter une app iOS au projet Firebase, avec l'identifiant `com.ntemoconsulting.NtemoFin`. Puis, dans `mobile/` :
   ```bash
   dart pub global activate flutterfire_cli
   flutterfire configure --project project-11ec6340-9952-4350-aed --platforms=android,ios,web
   ```
   - Cette commande remplace la configuration iOS de `lib/firebase_options.dart`, qui reprenait jusqu'ici celle du web, et ajoute `web/firebase-messaging-sw.js` (notifications du site en arrière-plan). L'app démarre Firebase à partir de `firebase_options.dart` : le fichier `GoogleService-Info.plist` n'est pas nécessaire. *(Fait le 31/12/2026.)*
5. **Connexion Google sur iPhone** : `ios/Runner/Info.plist` déclare l'identifiant iOS (`GIDClientID`) et son adresse de retour (`com.googleusercontent.apps.…` dans `CFBundleURLSchemes`), repris de `iosClientId`. Si `flutterfire configure` change cet identifiant, il faut mettre ces deux valeurs à jour. *(Fait le 31/12/2026.)*
6. **Codemagic** : ajouter le dépôt GitHub, puis choisir la configuration par fichier (`codemagic.yaml`).

**Lancer une construction**
- Depuis Codemagic : « Start new build », workflow « iOS · TestFlight », en choisissant la branche.
- Ou en poussant une étiquette qui commence par `ios-` : `git tag ios-1.0.0 && git push origin ios-1.0.0`.

Avant de construire, Codemagic vérifie les points 4 et 5 (configuration iOS distincte du web, identifiant Google présent dans `Info.plist`). S'il en manque un, il s'arrête avec un message clair, plutôt que de livrer une app où la connexion Google ou les notifications ne marcheraient pas.
