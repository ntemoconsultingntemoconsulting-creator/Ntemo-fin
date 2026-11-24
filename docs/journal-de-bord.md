# NTÊMO Fin : journal de bord du développement

Ce document explique, étape par étape, **ce qui a été construit, pourquoi, et comment le vérifier**. Il sert à présenter l'avancement à l'équipe, à la direction ou à un EMF partenaire.

Le plan général (12 étapes pour l'interface web) se trouve dans [analyse-modele-donnees.md](analyse-modele-donnees.md), § 10.

---

## Vue d'ensemble

| Étape | Contenu | État |
|---|---|---|
| 1 | Socle : connexion du personnel, rôles, espaces, journal d'audit | ✅ Terminée (sauf modification des rôles depuis le web) |
| 2 | EMF partenaires : fiche, paramètres, plafonds KYC, frais, agences, comptes, convention | ✅ Terminée |
| 3 à 12 | Offres, clients et KYC, opérations, tontines, validations, réclamations, rapprochement, conformité, facturation, tableaux de bord | À venir |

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

- Ajouter ou modifier un rôle **depuis l'écran web** (nécessite les Cloud Functions).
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

## Outils pour l'équipe technique

### Développer sans toucher aux données réelles (mode émulateur)

Firebase fournit une copie locale de la base et de l'authentification. Il faut **Java 21 ou plus récent** : sur ce poste, Java 25 est installé, mais SDKMAN impose Java 17 par défaut. D'où le `export` ci-dessous.

```bash
# Terminal 1, à la racine du projet : démarrer les émulateurs
export JAVA_HOME=/usr/lib/jvm/java-25-openjdk PATH=/usr/lib/jvm/java-25-openjdk/bin:$PATH
firebase emulators:start --only auth,firestore

# Terminal 2 : créer les comptes de démonstration (mot de passe : demo1234)
node admin-tools/seed-emulateur.mjs

# Terminal 3 : lancer le site branché sur les émulateurs
cd web && npm run dev:emulateurs
```

Comptes de démonstration : `superadmin@`, `admin@`, `support@`, `gestionnaire@` (EMF `emf-demo`) et `auditeur@demo.local`. L'interface des émulateurs (http://127.0.0.1:4000) permet de voir les données.

> En mode émulateur, évitez d'ouvrir plus de 2 ou 3 onglets de l'application en même temps. L'émulateur fonctionne en HTTP/1.1, et Chrome limite à 6 les connexions simultanées vers un même serveur : au-delà, les lectures restent bloquées. Ce problème n'existe pas en production, où Firestore utilise HTTP/2.

### Tester le calcul des frais

```bash
cd web && npm test
```

### Tester les règles de sécurité

```bash
export JAVA_HOME=/usr/lib/jvm/java-25-openjdk PATH=/usr/lib/jvm/java-25-openjdk/bin:$PATH
cd tests-regles && npm test
```

### Publier les règles de sécurité en ligne

Après chaque modification de `firestore.rules`, et une fois les tests passés :
```bash
firebase deploy --only firestore:rules --project project-11ec6340-9952-4350-aed --account testnetdeveloper61@gmail.com
```
