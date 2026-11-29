# NTÊMO Fin : analyse des acteurs, des tables et des relations

Sources : *Présentation NTEMO Fin (corrigée)* et *Cahier des charges v1.0 (novembre 2026)*.
Les références entre crochets (`[KYC-04]`, `[RG-06]`, `[SFD-02]`) renvoient aux exigences du cahier des charges.

---

## 1. Les principes qui structurent tout le modèle

Ces six règles décident de la forme des tables. Elles viennent directement des deux documents.

| # | Principe | Conséquence sur les données |
|---|----------|-----------------------------|
| P1 | **NTÊMO ne détient jamais l'argent.** Les fonds sont dans les livres de l'EMF partenaire `[7.1, SFD-04]`. | La plateforme tient un **registre miroir**. Chaque compte a une référence vers le compte réel de l'EMF (`ref_core_banking`). En cas d'écart, l'EMF fait foi `[RG-01]`. |
| P2 | **Aucun crédit sans confirmation signée de l'opérateur** `[RG-02, SFD-01]`. | Une table `operations` avec un cycle de statuts strict, et une table `callbacks_operateur` qui garde le message brut et la vérification de signature. |
| P3 | **Une opération n'est jamais enregistrée deux fois** `[SFD-02]`. | `operations.reference_unique` (clé d'idempotence), avec contrainte d'unicité. `callbacks_operateur.ref_externe` unique. |
| P4 | **Comptabilité en partie double** `[9.1]`. | Chaque mouvement d'argent = 1 `operation` + au moins 2 `ecritures` (débit et crédit) dont la somme s'équilibre. Les soldes se calculent à partir des écritures. |
| P5 | **Cloisonnement strict entre EMF** `[RG-10]`. | Presque chaque table métier porte un `emf_id`. Toute requête du portail EMF est filtrée dessus. |
| P6 | **Traçabilité non modifiable, 10 ans** `[SFD-10, 8]`. | Les écritures et le journal d'audit sont en **ajout seul** (jamais de UPDATE ni de DELETE). Le journal est chaîné par hash. |

Conventions :
- les montants sont des **entiers en FCFA (XAF)**, puisque le franc CFA n'a pas de centimes ; aucun `float` ;
- `id` est un UUID, sauf `utilisateurs.id`, qui reprend l'UID Firebase Auth ;
- toutes les tables ont `created_at` et `updated_at`, que je ne répète pas ci-dessous ;
- « Lot » indique quand la table est nécessaire : **MVP**, **L2** ou **L3**.

---

## 2. Les acteurs et leur interface

### 2.1 Trois familles d'acteurs

1. **Clients** (application mobile) : ils ont un compte d'épargne chez un EMF.
2. **Personnel** (interfaces web d'administration) : NTÊMO d'un côté, EMF de l'autre.
3. **Rôles de groupe** : ce ne sont pas des comptes séparés. Un même client *devient* créateur de tontine, trésorier ou responsable de communauté **dans le contexte d'un groupe**.

Cette distinction est importante : le « trésorier » n'est pas un type d'utilisateur, c'est un **rôle porté sur une collecte ou une communauté**.

### 2.2 Tableau des acteurs

| Acteur | Famille | Interface | Rôle technique | Périmètre | Lot |
|--------|---------|-----------|----------------|-----------|-----|
| **Super administrateur NTÊMO** | Personnel NTÊMO | Web `/admin` | `SUPER_ADMIN` | Toute la plateforme. Crée les autres administrateurs, branche les EMF, règle les paramètres globaux. | MVP |
| **Administrateur NTÊMO** | Personnel NTÊMO | Web `/admin` | `ADMIN_NTEMO` | Offres, commissions, règles de tontine, contenus, supervision `[ADM-01..07]` | MVP |
| **Support NTÊMO** | Personnel NTÊMO | Web `/admin/support` | `SUPPORT_NTEMO` | Réclamations, litiges, assistance `[SUP-04/05]` | MVP |
| **Commercial / responsable des ambassadeurs** | Personnel NTÊMO | Web `/admin` | `COMMERCIAL_NTEMO` | Tableaux de bord commerciaux, ambassadeurs `[ADM-05]` | MVP |
| **Ambassadeur NTÊMO** | Personnel NTÊMO (terrain) | Mobile (ou web léger) | `AMBASSADEUR` | Inscriptions, parrainages, statistiques `[KYC-09]` | MVP |
| **Gestionnaire EMF** | Personnel EMF | Web `/emf` | `GESTIONNAIRE_EMF` | Clients, KYC, comptes, rapprochements, trésorerie, **son EMF seulement** `[EMF-01..04, 10, 12]` | MVP |
| **Valideur EMF** (2ᵉ signature) | Personnel EMF | Web `/emf` | `VALIDEUR_EMF` | Retraits au-delà du seuil, réapprovisionnements `[EMF-11, SFD-05]` | MVP |
| **Responsable conformité EMF** | Personnel EMF | Web `/emf/conformite` | `CONFORMITE_EMF` | Alertes LBC, KYC renforcé, déclarations de soupçon `[EMF-05]` | MVP |
| **Agent collecteur EMF** | Personnel EMF (terrain) | Mobile Agent, hors ligne | `AGENT_EMF` | Dépôts en espèces, reçus, remise de caisse `[AGT-01..07]` | L2 |
| **Auditeur** | Externe | Web `/audit`, lecture seule | `AUDITEUR` | Journaux et rapports, sur un ou plusieurs EMF | MVP |
| **Client (utilisateur)** | Client | Mobile | `CLIENT` | Coffres, tontines, collectes, dépôts et retraits | MVP |
| **Créateur de tontine** | Rôle de groupe | Mobile | `tontine_membres.role = CREATEUR` | Paramètre la tontine, valide les membres, gère les retards `[TON-01..07]` | MVP |
| **Trésorier / validateur de collecte** | Rôle de groupe | Mobile (+ web) | `collecte_responsables.role` | Double validation des retraits `[COT-04, RG-07]` | MVP |
| **Responsable de communauté** | Rôle de groupe | Web `/communaute` + mobile | `communaute_membres.role` | Espace d'église ou d'association, collectes, rapports `[COM-01..06]` | L2 |
| **Contributeur invité** | Non inscrit | Lien web public | aucun | Contribue à une collecte sans compte `[COT-02]` | MVP |

> **Décision à prendre : le contributeur invité.** `[COT-02]` autorise la participation « sans être membre de la communauté ». Cela peut vouloir dire « sans être membre du groupe » (simple) ou « sans compte NTÊMO » (paiement anonyme, ce qui pose une question LBC pour l'EMF). Je propose : **un compte KYC de niveau 1 suffit (téléphone vérifié)**, ce qui reste léger tout en restant conforme.

### 2.3 Organisation de l'application web (notre priorité)

Une seule application React, avec des espaces séparés selon le rôle (claims Firebase Auth) :

```
/login                 → personnel : e-mail + mot de passe + 2e facteur
/admin/*               → SUPER_ADMIN, ADMIN_NTEMO, SUPPORT_NTEMO, COMMERCIAL_NTEMO
/emf/*                 → GESTIONNAIRE_EMF, VALIDEUR_EMF, CONFORMITE_EMF   (filtré par emf_id)
/audit/*               → AUDITEUR (lecture seule)
/communaute/*          → responsables de communauté (L2)
/c/:code               → page publique de contribution à une collecte
```

---

## 3. Vue d'ensemble des domaines

| # | Domaine | Nombre de tables | Lot |
|---|---------|------------------|-----|
| A | Organisation et référentiel EMF | 8 | MVP |
| B | Identité, accès et sécurité | 13 | MVP |
| C | KYC et conformité | 7 | MVP / L2 |
| D | Comptes, opérations et registre (le cœur financier) | 9 | MVP |
| E | Coffres d'épargne | 4 | MVP / L2 |
| F | Tontines | 6 | MVP |
| G | Cotisations et collectes | 5 | MVP |
| H | Communautés | 4 | L2 |
| I | Collecte terrain (agents) | 4 | L2 |
| J | Offres, abonnements, commissions et facturation | 9 | MVP |
| K | Notifications | 4 | MVP / L2 |
| L | Support, réclamations et contenus | 5 | MVP |
| M | Ambassadeurs et parrainage | 2 | MVP |
| N | Scoring et microcrédit | 6 | L3 |
| O | Audit et technique | 4 | MVP |

---

## 4. Les tables, domaine par domaine

### A. Organisation et référentiel EMF

**`emf`** : établissement de microfinance partenaire `[ADM-01]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| raison_sociale, sigle | text | |
| numero_agrement_cobac | text unique | |
| adresse, ville, telephone, email | text | |
| statut | enum | `EN_ONBOARDING`, `ACTIF`, `SUSPENDU`, `RESILIE` |
| logo_url, couleur_primaire, couleur_secondaire, nom_commercial | text | Marque blanche `[EMF-09]`, L2 |
| core_banking_type, core_banking_endpoint | text | Connexion au système comptable |

**`emf_parametres`** : réglages propres à chaque EMF, versionnés
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| emf_id | FK → emf | |
| seuil_retrait_double_validation | int | `[EMF-11]` |
| delai_retrait_anticipe_jours, frais_retrait_anticipe_pct | int / decimal | `[RG-08]` |
| taux_remuneration_coffre_bloque | decimal | `[COF-06]`, L2 |
| heure_cloture_journee | time | `[RG-04]` |
| date_effet, date_fin | date | Historique des réglages |

**`plafonds_kyc`** : plafonds par niveau de vérification `[KYC-04, RG-03]`
| Colonne | Type |
|---|---|
| id, emf_id (FK) | |
| niveau | int (1, 2, 3) |
| solde_max, depot_max_operation, retrait_max_operation, cumul_max_jour, cumul_max_mois, nb_operations_max_jour | int |

**`grilles_frais`** : frais affichés avant chaque opération `[CPT-04]`
| Colonne | Type | Note |
|---|---|---|
| id, emf_id (FK) | | |
| type_operation | enum | `DEPOT_MM`, `RETRAIT_MM`, `RETRAIT_ANTICIPE`… |
| operateur | enum | `MTN`, `AIRTEL`, `TOUS` |
| mode | enum | `FIXE`, `POURCENTAGE`, `PALIER` |
| valeur, minimum, maximum | int / decimal | |
| tranche_min, tranche_max | int | Pour les paliers |
| payeur | enum | `CLIENT`, `NTEMO`, `EMF` (le point « à trancher » de la présentation, diapo 16) |

**`conventions_emf`** : convention NTÊMO–EMF `[7.5, FAC-04]`
| Colonne | Type |
|---|---|
| id, emf_id (FK) | |
| date_debut, date_fin, statut | |
| part_ntemo_commission_pct | decimal (ex. 60 %) |
| licence_mode | enum `FORFAIT`, `VOLUME`, `MIXTE` (L2) |
| licence_forfait_mensuel, licence_prix_par_client | int |
| document_url | text (contrat signé) |

**`agences`** : agences de l'EMF (retrait en agence si la plateforme s'arrête, rattachement des agents)
`id, emf_id, nom, ville, adresse, telephone`

**`comptes_marchands`** : comptes MoMo et Airtel ouverts **au nom de l'EMF** `[7.2, SFD-03, SFD-07]`
| Colonne | Type | Note |
|---|---|---|
| id, emf_id (FK) | | |
| operateur | enum `MTN`, `AIRTEL` | |
| numero_marchand | text | |
| ref_secret_coffre | text | **Référence** vers le coffre-fort de secrets, jamais la clé elle-même |
| seuil_liquidite_haut | int | Au-delà : remontée vers la banque |
| seuil_liquidite_bas | int | En dessous : alerte de réapprovisionnement |
| compte_registre_id | FK → comptes | Son reflet dans le registre |

**`comptes_bancaires_emf`** : `id, emf_id, banque, iban_ou_rib, compte_registre_id`

---

### B. Identité, accès et sécurité

**`utilisateurs`** : les **clients** de l'application mobile
| Colonne | Type | Note |
|---|---|---|
| id | text PK | UID Firebase Auth |
| emf_id | FK → emf | L'EMF qui tient son compte |
| telephone | text **unique** | Identifiant principal `[KYC-01]` |
| email | text nullable | |
| nom, prenoms, date_naissance, sexe | | `[KYC-02]` |
| adresse, ville, quartier, profession | text | |
| langue | enum `fr`, `ln`, `kg` | Lingala et kituba prévus `[8]` |
| niveau_kyc | int (0 à 3) | Recopié depuis le dossier KYC validé |
| statut | enum | `EN_INSCRIPTION`, `ACTIF`, `BLOQUE`, `SUSPENDU`, `CLOTURE` |
| code_parrainage_personnel | text unique | |
| parrainage_id | FK → parrainages nullable | |
| photo_url | text | |

**`personnel`** : comptes des interfaces web (NTÊMO et EMF)
| Colonne | Type | Note |
|---|---|---|
| id | text PK | UID Firebase Auth |
| organisation | enum `NTEMO`, `EMF`, `EXTERNE` | |
| emf_id | FK nullable | Obligatoire si `organisation = EMF` |
| email unique, telephone, nom, prenoms, fonction | | |
| statut | enum `INVITE`, `ACTIF`, `DESACTIVE` | |
| mfa_active | bool | Authentification forte du personnel `[9.1]` |
| derniere_connexion | timestamp | |

**`roles`** : `code` (PK), `libelle`, `portee` (`PLATEFORME`, `EMF`), `description`
**`permissions`** : `code` (PK), ex. `kyc.valider`, `retrait.valider_seuil`, `offre.modifier`, `audit.lire`
**`roles_permissions`** : `role_code` (FK), `permission_code` (FK)
**`affectations_roles`** : `personnel_id` (FK), `role_code` (FK), `emf_id` (FK nullable, pour limiter le périmètre), `accorde_par`, `date_debut`, `date_fin`

> Avec Firebase, les rôles actifs sont recopiés dans les **custom claims** (`{role, emf_id}`) par une Cloud Function. Les règles de sécurité et le web lisent ces claims. La table reste la source de vérité.

**`securite_compte`** : un enregistrement par client `[SEC-01, SEC-02, SEC-05]`
`utilisateur_id (PK, FK), pin_hash, pin_longueur (4|6), tentatives_echouees, verrouille_jusqua, biometrie_active, pin_modifie_le`

**`appareils`** `[SEC-03]`
`id, utilisateur_id (FK), device_id, modele, systeme, version_app, push_token, de_confiance (bool), enregistre_le, dernier_acces, revoque_le`

**`historique_connexions`** `[SEC-06]`
`id, utilisateur_id ou personnel_id, appareil_id, ip, localisation_approx, succes (bool), motif_echec, date`

**`sessions`** : pour la déconnexion à distance `[SEC-06]`
`id, utilisateur_id, appareil_id, debut, derniere_activite, expire_le, revoquee_le`

**`otp_operations`** : codes SMS pour les **opérations sensibles** `[RG-09, SFD-09]`. Le code de connexion lui-même passe par Firebase Auth (téléphone).
`id, utilisateur_id, but (CHANGEMENT_TELEPHONE, CHANGEMENT_PIN, NOUVEL_APPAREIL, AJOUT_BENEFICIAIRE…), code_hash, expire_le, tentatives, consomme_le`

**`moyens_paiement`** : les numéros mobile money du client (« Mes comptes » dans le profil)
`id, utilisateur_id, operateur (MTN|AIRTEL), numero, nom_titulaire_verifie, par_defaut (bool), verifie_le, statut`

**`documents_legaux`** : CGU, politique de confidentialité, règlement type des tontines, par version
`id, type, version, contenu_url, date_effet, actif`

**`consentements`** `[KYC-08, TON-09, NOT-05]`
`id, utilisateur_id, document_legal_id (FK), type (CGU, CONFIDENTIALITE, MARKETING, REGLEMENT_TONTINE), objet_id (ex. tontine), accepte (bool), date, ip, appareil_id`

---

### C. KYC et conformité

**`dossiers_kyc`** `[KYC-02..05]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| utilisateur_id, emf_id | FK | |
| niveau_demande | int | |
| type_piece | enum | `CNI`, `PASSEPORT`, `CARTE_CONSULAIRE`, `PERMIS`… |
| numero_piece, date_delivrance, date_expiration | | |
| statut | enum | `SOUMIS`, `EN_REVUE`, `VALIDE`, `REFUSE`, `A_COMPLETER` |
| motif_refus | text | Obligatoire si refus `[KYC-05]` |
| revu_par | FK → personnel | |
| revu_le | timestamp | |

**`documents_kyc`** `[KYC-03]`
`id, dossier_kyc_id, type (PIECE_RECTO, PIECE_VERSO, SELFIE, JUSTIF_DOMICILE), storage_path, hash_sha256, taille, date`

**`controles_sanctions`** (L2) `[KYC-06]`
`id, utilisateur_id, fournisseur, resultat (AUCUN, CORRESPONDANCE_POSSIBLE, CONFIRME), est_ppe (bool), details_json, date`

**`regles_surveillance`** : détection des opérations inhabituelles `[SFD-08]`
`id, emf_id, code (FRACTIONNEMENT, MONTANT_ELEVE, FREQUENCE_ANORMALE…), parametres_json, actif`

**`alertes_lbc`** `[EMF-05]`
`id, emf_id, utilisateur_id, operation_id (nullable), regle_id, score_risque, statut (NOUVELLE, EN_ANALYSE, CLASSEE_SANS_SUITE, DECLAREE), traite_par, commentaire, traitee_le`

**`declarations_soupcon`** `[EMF-05]`
`id, alerte_id (FK), emf_id, reference_externe, date_envoi, statut, document_url, auteur_id`

**`demandes_validation`** et **`decisions_validation`** : le moteur générique de **double validation** `[RG-07, EMF-11, SFD-05, COT-04]`
| `demandes_validation` | |
|---|---|
| id, emf_id | |
| objet_type | enum `RETRAIT_COLLECTE`, `RETRAIT_SEUIL`, `REAPPRO_MARCHAND`, `KYC_RENFORCE` |
| objet_id | uuid |
| nb_validations_requises | int (2) |
| statut | enum `EN_ATTENTE`, `APPROUVEE`, `REJETEE`, `EXPIREE` |
| demande_par, expire_le | |

| `decisions_validation` | |
|---|---|
| id, demande_id (FK) | |
| valideur_type (UTILISATEUR / PERSONNEL), valideur_id | |
| decision (APPROUVE / REJETE), commentaire, date | |
| **contrainte** : unique(demande_id, valideur_id), et le valideur ≠ le demandeur | |

---

### D. Comptes, opérations et registre : le cœur financier

C'est le domaine le plus critique. Tout mouvement d'argent, quel que soit le module, passe par ici.

**`comptes`** : registre miroir de **tous** les comptes de l'EMF `[7.2]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| emf_id | FK | |
| type | enum | `EPARGNE_CLIENT`, `COFFRE`, `GROUPE_TONTINE`, `GARANTIE_TONTINE`, `GROUPE_COLLECTE`, `GROUPE_COMMUNAUTE`, `MARCHAND_MTN`, `MARCHAND_AIRTEL`, `BANQUE_EMF`, `CAISSE_AGENT`, `PRODUITS_EMF`, `TRANSIT` |
| titulaire_type | enum | `UTILISATEUR`, `TONTINE`, `COLLECTE`, `COMMUNAUTE`, `EMF`, `AGENT` |
| titulaire_id | text | |
| compte_parent_id | FK → comptes | Un coffre est un sous-compte du compte d'épargne |
| ref_core_banking | text | Numéro du compte dans le système de l'EMF |
| solde_disponible, solde_bloque | int | **Cache** recalculé depuis les écritures |
| statut | enum | `OUVERT`, `GELE`, `CLOTURE` |
| ouvert_le, cloture_le | | |

**`operations`** : chaque mouvement d'argent `[RG-02]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| reference_unique | text **unique** | Clé d'idempotence `[SFD-02]` |
| emf_id | FK | |
| type | enum | voir la liste ci-dessous |
| statut | enum | `INITIEE` → `EN_ATTENTE_OPERATEUR` → `REUSSIE` / `ECHOUEE` / `ANNULEE` |
| montant, frais, montant_net | int | |
| canal | enum | `APP`, `WEB`, `AGENT`, `USSD`, `SYSTEME` |
| initiateur_type, initiateur_id | | Client, personnel, agent ou système |
| operateur | enum nullable | `MTN`, `AIRTEL` |
| numero_mobile_money | text | |
| ref_operateur | text | |
| contexte_type, contexte_id | | `COFFRE`, `TONTINE_TOUR`, `COTISATION_DUE`, `COLLECTE`, `ABONNEMENT`… |
| operation_parente_id | FK | Ex. la commission rattachée à un versement de tour |
| demande_validation_id | FK nullable | Si un seuil est dépassé |
| agent_id, latitude, longitude, id_hors_ligne | | Collecte terrain `[AGT-04, AGT-07]` |
| motif_echec | text | |
| initiee_le, confirmee_le | timestamp | |

Types d'opération : `DEPOT_MM`, `RETRAIT_MM`, `DEPOT_ESPECES`, `ALIMENTATION_COFFRE`, `DEBLOCAGE_COFFRE`, `RETRAIT_ANTICIPE_COFFRE`, `COTISATION_TONTINE`, `VERSEMENT_TOUR`, `DEPOT_GARANTIE`, `RESTITUTION_GARANTIE`, `MOBILISATION_GARANTIE`, `PENALITE`, `CONTRIBUTION_COLLECTE`, `RETRAIT_COLLECTE`, `PAIEMENT_ABONNEMENT`, `COMMISSION`, `FRAIS`, `TRANSFERT_INTERNE` (L2), `REMONTEE_BANQUE`, `REAPPRO_MARCHAND`, `DECAISSEMENT_CREDIT` (L3), `REMBOURSEMENT_CREDIT` (L3).

**`ecritures`** : la partie double, en **ajout seul**
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| operation_id | FK | |
| compte_id | FK | |
| sens | enum `DEBIT`, `CREDIT` | |
| montant | int > 0 | |
| solde_apres | int | |
| date_valeur | timestamp | |
| **contrainte** | | Pour chaque opération, Σ débits = Σ crédits |

> Exemple : une cotisation de tontine de 10 000 FCFA donne **débit** `EPARGNE_CLIENT` 10 000 et **crédit** `GROUPE_TONTINE` 10 000. Un tour versé de 100 000 FCFA avec 1 % de commission donne **débit** `GROUPE_TONTINE` 100 000, **crédit** `EPARGNE_CLIENT` (bénéficiaire) 99 000 et **crédit** `PRODUITS_EMF` 1 000.

**`callbacks_operateur`** `[SFD-01]`
`id, operateur, ref_externe (unique), operation_id (FK), payload_brut (json), signature_valide (bool), statut_operateur, recu_le, traite_le`

**`recus`** `[CPT-05]`
`id, operation_id (FK unique), numero_recu, pdf_path, sms_envoye_le, contenu_sms`

**`releves_compte`** `[CPT-08]`
`id, utilisateur_id, compte_id, annee, mois, pdf_path, genere_le`

**`rapprochements`** `[EMF-04, RG-04, SFD-06]`
| Colonne | Type |
|---|---|
| id, emf_id, date_journee | unique(emf_id, date_journee) |
| statut | `EN_COURS`, `ECARTS`, `JUSTIFIE`, `CLOTURE` |
| total_plateforme, total_mtn, total_airtel, total_caisses, total_core_banking | int |
| ecart_total | int |
| cloture_par, cloture_le | |

**`ecarts_rapprochement`**
`id, rapprochement_id, operation_id (nullable), source (MTN, AIRTEL, CORE, CAISSE), type_ecart (MANQUANT_PLATEFORME, MANQUANT_OPERATEUR, MONTANT_DIFFERENT, DOUBLON), montant, justification, resolu_par, resolu_le`

**`soldes_tresorerie`** : photographie quotidienne de la trésorerie `[EMF-10]`
`id, emf_id, date, compte_id (marchand, banque, caisse), solde_constate, encours_du_clients, taux_couverture`

---

### E. Coffres d'épargne

**`coffres`** `[COF-01..04]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| utilisateur_id | FK | Propriétaire |
| compte_id | FK → comptes (type `COFFRE`) | |
| nom, icone, categorie | text | Maison, études, véhicule, voyage, urgence… |
| montant_objectif | int | |
| date_cible | date | Date de déblocage |
| est_bloque | bool | `[COF-04]` |
| est_partage | bool | `[COF-05]`, L2 |
| statut | enum | `ACTIF`, `OBJECTIF_ATTEINT`, `DEBLOQUE`, `CLOTURE` |

> Le montant épargné et le pourcentage **ne sont pas stockés** dans le coffre : ils se lisent dans `comptes.solde_disponible`, ce qui évite les incohérences.

**`versements_programmes`** : un seul mécanisme pour les coffres et les tontines `[COF-02, TON-05]`
`id, utilisateur_id, cible_type (COFFRE, TONTINE), cible_id, montant, frequence (QUOTIDIENNE, HEBDOMADAIRE, MENSUELLE), jour_execution, source (COMPTE_EPARGNE, MOBILE_MONEY), moyen_paiement_id, prochaine_execution, actif, derniere_execution_statut`

**`demandes_deblocage`** `[RG-08]`
`id, coffre_id, montant, frais_appliques, disponible_le, statut (DEMANDEE, EN_DELAI, EXECUTEE, ANNULEE), operation_id`

**`coffre_contributeurs`** (L2) `[COF-05]`
`coffre_id, utilisateur_id, role (PROPRIETAIRE, CONTRIBUTEUR), ajoute_le`

---

### F. Tontines

**`tontines`** `[TON-01..09]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| emf_id | FK | |
| createur_id | FK → utilisateurs | |
| compte_groupe_id, compte_garantie_id | FK → comptes | |
| nom, description | text | |
| montant_cotisation | int | |
| frequence | enum | `HEBDOMADAIRE`, `QUINZAINE`, `MENSUELLE` |
| nb_membres | int | |
| date_debut | date | |
| mode_ordre | enum | `FIXE_CREATEUR`, `TIRAGE_AU_SORT` `[TON-02]` |
| montant_garantie | int | Une cotisation d'avance, selon la présentation |
| taux_commission | decimal | 1 % par défaut `[RG-05]` |
| penalite_retard_montant, delai_grace_jours | int | `[TON-07]` |
| nb_retards_avant_exclusion | int | |
| prelevement_auto_autorise | bool | |
| reglement_id | FK → documents_legaux | `[TON-09]` |
| code_invitation | text unique | Lien et QR code `[TON-03]` |
| statut | enum | `BROUILLON`, `RECRUTEMENT`, `EN_COURS`, `SUSPENDUE`, `TERMINEE`, `ANNULEE` |

**`tontine_membres`**
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| tontine_id, utilisateur_id | FK | unique(tontine_id, utilisateur_id) |
| role | enum | `CREATEUR`, `MEMBRE` |
| statut | enum | `INVITE`, `DEMANDE`, `VALIDE`, `REFUSE`, `ACTIF`, `EXCLU`, `SORTI` |
| rang_passage | int | unique(tontine_id, rang_passage) |
| garantie_operation_id | FK → operations | `[TON-04]` |
| garantie_statut | enum | `A_VERSER`, `BLOQUEE`, `MOBILISEE`, `RESTITUEE` |
| a_recu_son_tour | bool | Sert à appliquer `[RG-06]` |
| consentement_id | FK → consentements | Règlement accepté |
| valide_par, valide_le | | |

**`tirages_au_sort`** : transparence du tirage
`id, tontine_id, graine, algorithme, resultat_json, effectue_le, effectue_par`

**`tontine_tours`** : un tour par bénéficiaire
`id, tontine_id, numero, date_echeance, beneficiaire_membre_id, montant_attendu, montant_collecte, commission, montant_verse, statut (A_VENIR, EN_COLLECTE, COMPLET, VERSE, EN_DEFAUT), operation_versement_id`

**`cotisations_dues`** : une ligne par membre et par tour `[TON-08]` (« qui a payé »)
`id, tour_id, membre_id, montant_du, date_limite, montant_paye, statut (A_PAYER, PAYEE, EN_RETARD, COUVERTE_GARANTIE, IMPAYEE), operation_id, payee_le`

**`incidents_tontine`** `[TON-07]`
`id, tontine_id, cotisation_due_id, membre_id, type (RELANCE, PENALITE, MOBILISATION_GARANTIE, EXCLUSION), montant, operation_id, auteur_type, date, commentaire`

> La note de fiabilité `[TON-10]` (L2) se **calcule** à partir de `cotisations_dues` et `incidents_tontine` : pas de table propre au début.

---

### G. Cotisations et collectes

**`collectes`** `[COT-01..06]`
| Colonne | Type | Note |
|---|---|---|
| id | uuid PK | |
| emf_id | FK | |
| createur_id | FK → utilisateurs | |
| communaute_id | FK nullable | L2 |
| compte_groupe_id | FK → comptes | |
| titre, description, image_url | | |
| categorie | enum | `MARIAGE`, `DEUIL`, `EGLISE`, `ASSOCIATION`, `PROJET`, `URGENCE` |
| montant_objectif | int nullable | |
| mode_montant | enum | `LIBRE`, `SUGGERE`, `FIXE` |
| montant_suggere | int | |
| frequence | enum | `UNIQUE`, `HEBDOMADAIRE`, `MENSUELLE` |
| date_cloture | date | |
| afficher_montants, afficher_noms | bool | `[COT-03]` |
| taux_commission | decimal | Prélevé **au retrait** `[RG-05]` |
| code_partage | text unique | Lien, QR code, WhatsApp |
| statut | enum | `OUVERTE`, `CLOTUREE`, `SOLDEE`, `ANNULEE` |

**`collecte_responsables`** `[COT-04]`
`collecte_id, utilisateur_id, role (TRESORIER, VALIDATEUR)`. **Contrainte** : le trésorier et le validateur sont deux personnes différentes.

**`contributions`**
`id, collecte_id, utilisateur_id (nullable si invité), nom_affiche, telephone, montant, anonyme (bool), operation_id, date`

**`retraits_collecte`** `[RG-07]`
`id, collecte_id, montant, commission, beneficiaire_moyen_paiement_id, motif, demande_validation_id, operation_id, statut (DEMANDE, VALIDE, REJETE, EXECUTE)`

**`rapports_collecte`** `[COT-05]`
`id, collecte_id, periode_debut, periode_fin, pdf_path, partage_le`

---

### H. Communautés (L2)

**`communautes`** `[COM-01, COM-06]`
`id, emf_id, nom, type (EGLISE, ASSOCIATION, MUTUELLE, RESSORTISSANTS, ENTREPRISE), logo_url, description, ville, compte_groupe_id, abonnement_id, statut`

**`communaute_membres`** `[COM-02]`
`id, communaute_id, utilisateur_id, role (RESPONSABLE, TRESORIER, VALIDATEUR, MEMBRE), groupe_id (nullable), statut, rejoint_le`

**`communaute_groupes`** : sous-groupes (chorale, jeunesse, quartier…)
`id, communaute_id, nom`

**`annonces_communaute`** `[COM-05]`
`id, communaute_id, auteur_id, titre, contenu, cible_groupe_id, publiee_le`

> Les collectes récurrentes (dîmes, offrandes `[COM-03]`) sont des `collectes` avec un `communaute_id` et une `frequence` : pas de nouvelle table.

---

### I. Collecte terrain : agents (L2)

**`agents`** `[AGT-01, AGT-05]`
`id, personnel_id (FK), emf_id, agence_id, zone_id, compte_caisse_id (FK → comptes CAISSE_AGENT), plafond_caisse, statut`

**`zones`** : `id, emf_id, nom, description, perimetre_geojson`

**`sessions_caisse`** `[AGT-06]`
`id, agent_id, date, solde_ouverture, total_collecte, montant_remis, ecart, statut (OUVERTE, REMISE, RAPPROCHEE, ECART), receptionne_par, receptionne_le`

**`tournees`** `[AGT-07]`
`id, agent_id, date, trace_geojson, nb_operations`

---

### J. Offres, abonnements, commissions et facturation

**`offres`** `[FAC-01]`
`id, code (GRATUIT, STANDARD, PREMIUM, COMMUNAUTES), nom, prix_mensuel_ht, cible (PARTICULIER, COMMUNAUTE), actif, ordre_affichage`

**`offre_droits`** : ce que chaque offre autorise (contenu de la diapo 15)
`offre_id, droit_code, limite`
Exemples : `COFFRES_MAX = 3` (Gratuit), `CREER_TONTINE = 0` (Gratuit) ou `1` (Standard), `TONTINES_MAX = null` (Premium, illimité), `RELEVES_TELECHARGEABLES`, `RAPPELS_AUTO_MEMBRES`, `STATS_AVANCEES`, `SUPPORT_PRIORITAIRE`.

**`abonnements`** `[FAC-02]`
`id, titulaire_type (UTILISATEUR, COMMUNAUTE), titulaire_id, offre_id, statut (ACTIF, EN_RETARD, SUSPENDU, RESILIE), debut, fin_periode_courante, renouvellement_auto, moyen_paiement_id, prochaine_tentative`

**`paiements_abonnement`**
`id, abonnement_id, periode_debut, periode_fin, montant_ht, tva, montant_ttc, operation_id, facture_id, statut`

**`regles_commission`** `[ADM-03, RG-05]`
`id, emf_id (nullable = règle globale), type (TOUR_TONTINE, RETRAIT_COLLECTE), taux, minimum, maximum, date_effet, date_fin`

**`commissions`** `[FAC-03, FAC-04]`
`id, emf_id, operation_source_id, type, montant_total, part_ntemo, part_emf, periode (AAAA-MM), statut (CALCULEE, INCLUSE_RELEVE, FACTUREE, REGLEE)`

**`releves_commissions`** `[EMF-13]`
`id, emf_id, periode, total_commissions, part_ntemo, statut (BROUILLON, ENVOYE, VALIDE_EMF, CONTESTE), valide_par, valide_le, facture_id`

**`factures`** `[FAC-05, FAC-06]`
`id, numero (unique, séquence sans trou), emetteur (NTEMO), destinataire_type (UTILISATEUR, COMMUNAUTE, EMF), destinataire_id, date_emission, periode, montant_ht, taux_tva (0,189), montant_tva, montant_ttc, statut (EMISE, PAYEE, ANNULEE), pdf_path`

**`lignes_facture`**
`id, facture_id, libelle, quantite, prix_unitaire_ht, montant_ht`

---

### K. Notifications

**`notifications`** `[NOT-01, NOT-02]`
`id, destinataire_type, destinataire_id, type (OPERATION, ECHEANCE, OBJECTIF_ATTEINT, SECURITE, MARKETING…), canal (PUSH, SMS, WHATSAPP, IN_APP), titre, message, objet_type, objet_id, statut_envoi (EN_ATTENTE, ENVOYEE, ECHEC), envoyee_le, lue_le`

**`preferences_notification`** `[NOT-03]` (l'écran Paramètres de la présentation)
`utilisateur_id (PK), push_actif, rappels_cotisations, sms_alertes, whatsapp_actif, marketing_actif`

**`modeles_message`** : textes externalisés et traduits
`id, code, canal, langue, sujet, contenu (avec variables), actif`

**`campagnes`** (L2) `[NOT-05]`
`id, titre, canal, filtre_cible_json, modele_id, programmee_le, statut, cree_par, nb_envoyes`

---

### L. Support, réclamations et contenus

**`reclamations`** `[SUP-02..05]`
`id, numero, utilisateur_id, emf_id, categorie (OPERATION, TONTINE_LITIGE, COLLECTE, COMPTE, ABONNEMENT, AUTRE), operation_id, tontine_id, collecte_id, description, priorite, statut (OUVERTE, EN_COURS, ESCALADEE_EMF, RESOLUE, REJETEE, CLOTUREE), assigne_a, echeance_sla, escaladee_le, resolue_le`

**`reclamation_messages`**
`id, reclamation_id, auteur_type, auteur_id, contenu, interne (bool, note invisible du client), date`

**`pieces_jointes`** : table générique
`id, objet_type, objet_id, nom_fichier, storage_path, type_mime, taille, depose_par`

**`articles_faq`** `[SUP-01, ADM-07]`
`id, categorie, question, reponse, langue, ordre, publie`

**`annonces_plateforme`** `[ADM-07]`
`id, titre, contenu, cible (TOUS, EMF, OFFRE), debut, fin, publiee`

---

### M. Ambassadeurs et parrainage

**`ambassadeurs`**
`id, personnel_id ou utilisateur_id, code_parrainage (unique), zone, statut, taux_prime`

**`parrainages`** `[KYC-09]`
`id, parrain_type (AMBASSADEUR, COMMUNAUTE, UTILISATEUR), parrain_id, filleul_utilisateur_id (unique), code_utilise, date, devenu_payant_le`

---

### N. Scoring et microcrédit (L3, à concevoir en détail plus tard)

`modeles_score` (version, description, variables, validé par l'EMF `[CRD-07]`) ·
`scores` (utilisateur_id, modele_id, valeur, facteurs_json, calcule_le) ·
`demandes_credit` (utilisateur_id, emf_id, montant, duree, motif, statut, decide_par `[CRD-04, RG-11]`) ·
`credits` (demande_id, compte_id, montant, taux, date_decaissement, statut) ·
`echeances_credit` (credit_id, numero, date, capital, interets, statut) ·
`relances_credit` (echeance_id, canal, date).

---

### O. Audit et technique

**`journal_audit`** `[ADM-06, SFD-10]`, en ajout seul
`id, horodatage, acteur_type, acteur_id, role, emf_id, action (ex. KYC_VALIDE, OFFRE_MODIFIEE, RETRAIT_APPROUVE), objet_type, objet_id, valeur_avant_json, valeur_apres_json, ip, user_agent, hash_precedent, hash`

> Chaque ligne contient le hash de la précédente : si quelqu'un modifie une ligne, la chaîne casse et on le détecte.

**`parametres_plateforme`** : `cle (PK), valeur_json, description, modifie_par, modifie_le`
**`executions_taches`** : suivi des traitements planifiés (rappels, rapprochement, remontée bancaire, renouvellements) : `id, tache, debut, fin, statut, details`
**`sequences`** : numérotation sans trou des factures, reçus et réclamations : `cle, valeur_courante`

---

## 5. Les relations

### 5.1 Cardinalités principales

| Relation | Cardinalité | Remarque |
|---|---|---|
| EMF → utilisateurs | 1 → N | Un client appartient à **un seul** EMF |
| EMF → personnel (EMF) | 1 → N | |
| personnel ↔ roles | N ↔ N | via `affectations_roles`, éventuellement limitée à un EMF |
| utilisateur → dossiers_kyc | 1 → N | Un dossier par demande de niveau |
| utilisateur → comptes (EPARGNE_CLIENT) | 1 → 1 | Ouvert automatiquement après validation du KYC `[KYC-07]` |
| compte épargne → comptes COFFRE | 1 → N | via `compte_parent_id` |
| utilisateur → coffres | 1 → N | |
| coffre → compte | 1 → 1 | |
| tontine → compte groupe / compte garantie | 1 → 1 chacun | |
| tontine ↔ utilisateurs | N ↔ N | via `tontine_membres` |
| tontine → tontine_tours | 1 → N | N = nombre de membres |
| tour × membre → cotisations_dues | 1 → N | Une ligne par membre et par tour |
| tontine_tour → bénéficiaire | N → 1 | `beneficiaire_membre_id` |
| collecte ↔ utilisateurs (responsables) | N ↔ N | via `collecte_responsables` |
| collecte → contributions | 1 → N | |
| collecte → retraits_collecte → demandes_validation | 1 → N → 1 | |
| communaute → collectes | 1 → N | L2 |
| operation → ecritures | 1 → N (≥ 2) | Partie double |
| operation → callbacks_operateur | 1 → N | Plusieurs messages possibles, une seule ref_externe |
| operation → recu | 1 → 1 | |
| operation → commission | 1 → 0..1 | |
| EMF → rapprochements | 1 → N | Un par jour |
| abonnement → offre | N → 1 | |
| offre ↔ droits | 1 → N | |
| EMF → releves_commissions → facture | 1 → N → 1 | |
| utilisateur → reclamations | 1 → N | |

### 5.2 Schéma du cœur du système

```mermaid
erDiagram
    EMF ||--o{ UTILISATEURS : "tient le compte de"
    EMF ||--o{ PERSONNEL : emploie
    EMF ||--o{ COMPTES : "détient"
    EMF ||--o{ COMPTES_MARCHANDS : possede
    EMF ||--o{ PLAFONDS_KYC : fixe
    EMF ||--o{ RAPPROCHEMENTS : "clôture chaque jour"
    PERSONNEL }o--o{ ROLES : "affectations_roles"

    UTILISATEURS ||--o{ DOSSIERS_KYC : soumet
    UTILISATEURS ||--o{ APPAREILS : utilise
    UTILISATEURS ||--o{ MOYENS_PAIEMENT : enregistre
    UTILISATEURS ||--|| COMPTES : "compte épargne"
    UTILISATEURS ||--o{ COFFRES : cree
    COFFRES ||--|| COMPTES : "sous-compte"

    UTILISATEURS ||--o{ TONTINE_MEMBRES : participe
    TONTINES ||--o{ TONTINE_MEMBRES : regroupe
    TONTINES ||--o{ TONTINE_TOURS : planifie
    TONTINE_TOURS ||--o{ COTISATIONS_DUES : genere
    TONTINE_MEMBRES ||--o{ COTISATIONS_DUES : doit
    TONTINES ||--|| COMPTES : "compte groupe"

    COLLECTES ||--o{ CONTRIBUTIONS : recoit
    COLLECTES ||--o{ COLLECTE_RESPONSABLES : "tresorier + validateur"
    COLLECTES ||--o{ RETRAITS_COLLECTE : "sorties"
    RETRAITS_COLLECTE ||--|| DEMANDES_VALIDATION : "double validation"
    COLLECTES ||--|| COMPTES : "compte groupe"

    OPERATIONS ||--|{ ECRITURES : "partie double"
    COMPTES ||--o{ ECRITURES : mouvemente
    OPERATIONS ||--o{ CALLBACKS_OPERATEUR : confirme
    OPERATIONS ||--o| COMMISSIONS : genere
    OPERATIONS ||--o| RECUS : produit

    UTILISATEURS ||--o{ ABONNEMENTS : souscrit
    OFFRES ||--o{ ABONNEMENTS : "est souscrite"
    OFFRES ||--o{ OFFRE_DROITS : autorise
    UTILISATEURS ||--o{ RECLAMATIONS : depose
```

### 5.3 Circuit d'un dépôt mobile money (lecture des tables dans l'ordre)

1. `operations` est créée avec le statut `INITIEE` et une `reference_unique`. On contrôle `plafonds_kyc` et on affiche `grilles_frais`.
2. Demande envoyée à MTN ou Airtel → statut `EN_ATTENTE_OPERATEUR`.
3. Le client confirme avec son code mobile money.
4. Arrivée d'un `callbacks_operateur` → vérification de la signature → recherche de l'opération par `ref_externe`.
5. Statut `REUSSIE` → 2 `ecritures` : débit `MARCHAND_MTN`, crédit `EPARGNE_CLIENT` → mise à jour du cache de solde.
6. `recus` et `notifications` (push et SMS) → ligne dans `journal_audit`.
7. Le soir, `rapprochements` compare la plateforme, l'opérateur et le core banking.

---

## 6. Cycles de vie (machines à états)

| Objet | États |
|---|---|
| Opération | `INITIEE → EN_ATTENTE_OPERATEUR → REUSSIE` ou `ECHOUEE`, et `ANNULEE` (seulement avant confirmation) |
| Dossier KYC | `SOUMIS → EN_REVUE → VALIDE` ou `REFUSE` ou `A_COMPLETER → SOUMIS` |
| Tontine | `BROUILLON → RECRUTEMENT → EN_COURS → TERMINEE`, plus `SUSPENDUE` et `ANNULEE` |
| Membre de tontine | `INVITE` ou `DEMANDE → VALIDE → ACTIF → SORTI` ou `EXCLU` ; `REFUSE` |
| Cotisation due | `A_PAYER → PAYEE`, ou `EN_RETARD → PAYEE`, `COUVERTE_GARANTIE` ou `IMPAYEE` |
| Tour de tontine | `A_VENIR → EN_COLLECTE → COMPLET → VERSE`, ou `EN_DEFAUT` |
| Collecte | `OUVERTE → CLOTUREE → SOLDEE`, ou `ANNULEE` |
| Demande de validation | `EN_ATTENTE → APPROUVEE` ou `REJETEE` ou `EXPIREE` |
| Rapprochement | `EN_COURS → ECARTS → JUSTIFIE → CLOTURE` (aucune clôture tant qu'un écart n'est pas justifié) |
| Réclamation | `OUVERTE → EN_COURS → (ESCALADEE_EMF) → RESOLUE` ou `REJETEE → CLOTUREE` |
| Abonnement | `ACTIF → EN_RETARD → SUSPENDU`, ou `RESILIE` |

---

## 7. Règles de gestion transformées en contraintes

| Règle | Où elle s'applique |
|---|---|
| `[RG-02]` aucun crédit avant confirmation | Les écritures ne sont créées que lors du passage à `REUSSIE`, par le serveur uniquement |
| `[RG-03]` plafonds selon le niveau de KYC | Contrôle serveur avant `INITIEE` : `utilisateurs.niveau_kyc` + `plafonds_kyc` |
| `[RG-04]` clôture bloquée en cas d'écart | Impossible de passer `rapprochements` à `CLOTURE` s'il reste un `ecarts_rapprochement` non résolu |
| `[RG-05]` commission prélevée au tour ou au retrait | Créée dans la même opération que `VERSEMENT_TOUR` ou `RETRAIT_COLLECTE` |
| `[RG-06]` garantie bloquée pour qui a reçu son tour | Aucune `RESTITUTION_GARANTIE` si `a_recu_son_tour` est vrai et que la tontine n'est pas `TERMINEE` |
| `[RG-07]` deux responsables distincts | `decisions_validation` unique par valideur ; valideur ≠ demandeur ; 2 approbations requises |
| `[RG-08]` déblocage anticipé | `demandes_deblocage` avec délai et frais issus de `emf_parametres` |
| `[RG-09]` données sensibles = OTP + notification | `otp_operations` consommé, puis `notifications` (type SECURITE) |
| `[RG-10]` cloisonnement entre EMF | `emf_id` sur chaque table ; filtrage obligatoire selon le claim `emf_id` |
| `[SFD-04]` NTÊMO sans droit de virement | Aucun rôle NTÊMO n'a la permission `operation.executer_paiement` |

---

## 8. Incohérences et questions ouvertes entre les deux documents

Ces points sont à trancher **avant** de figer les tables concernées.

| # | Constat | Proposition |
|---|---------|-------------|
| 1 | **Connexion** : l'écran de la présentation montre « téléphone **ou e-mail** + **mot de passe** + Google », alors que le cahier impose **téléphone + OTP SMS + PIN** `[KYC-01, SEC-01]`. | Clients : téléphone + OTP + PIN (+ biométrie). Personnel web : e-mail + mot de passe + 2ᵉ facteur. Pas de connexion Google pour les clients. |
| 2 | **Épargne d'urgence** : présente dans les chiffres (27,5 M FCFA par mois) mais absente des écrans (annexe, point 3). | C'est le **solde disponible du compte d'épargne**, retirable à tout moment, par opposition aux coffres bloqués. Pas de table en plus. |
| 3 | **Un client, un seul EMF ?** Le multi-EMF (L2) pose la question d'une tontine dont les membres seraient dans des EMF différents. | MVP : un seul EMF partenaire ; tous les membres d'une tontine ou d'une collecte sont dans le même EMF que le compte de groupe. |
| 4 | **Qui paie les frais des opérateurs** (diapo 16) | Colonne `grilles_frais.payeur` : le choix se fait par paramètre, sans changer le code. |
| 5 | **Partage de la commission NTÊMO / EMF** | `conventions_emf.part_ntemo_commission_pct` |
| 6 | **TVA** : le cahier indique 18 % plus centimes additionnels, la présentation 18,9 %. | Stocker `taux_tva = 0,189` dans `parametres_plateforme` et le recopier dans chaque facture. |
| 7 | **Offre Gratuit** : la diapo 15 dit qu'on ne peut pas *créer* de tontine sans payer, mais la diapo 20 (modèle revu) met en avant les coffres gratuits et les commissions. | La table `offre_droits` permet de changer ces règles pendant le pilote sans toucher au code. |
| 8 | **Contributeur invité** (`[COT-02]`) | KYC de niveau 1 minimum (voir § 2.2). |
| 9 | **Agent** et **ambassadeur** : l'application mobile Agent est prévue en L2 ; rien n'est dit sur l'outil des ambassadeurs. | Ambassadeur : un tableau de bord web léger dès le MVP (statistiques de parrainage). |

---

## 9. Choix technique : Firebase et données financières

Le projet utilise aujourd'hui **Firebase (Auth + Firestore)**. Le cahier recommande **PostgreSQL avec un registre en partie double** `[9.1]`. Les deux peuvent coexister :

| Besoin | Outil recommandé |
|---|---|
| Authentification (OTP téléphone, e-mail du personnel, claims de rôle) | **Firebase Auth** |
| Pièces KYC, reçus PDF, relevés | **Firebase Storage** (règles strictes) |
| Notifications push | **Firebase Cloud Messaging** `[9.2]` |
| Logique serveur, callbacks des opérateurs, tâches planifiées | **Cloud Functions** (ou une API NestJS) |
| **Registre financier** (comptes, opérations, écritures, rapprochements, factures) | **PostgreSQL**, par exemple via **Firebase Data Connect / Cloud SQL** : transactions ACID, contraintes, rapports COBAC en SQL |
| Données « vivantes » à faible enjeu (notifications in-app, annonces, préférences) | Firestore possible |

> **Décision prise le 24/11/2026 :** registre financier dans PostgreSQL, voir [decisions/001-registre-financier.md](decisions/001-registre-financier.md).

**Ma recommandation :** ne pas mettre le registre financier dans Firestore. Les contraintes d'unicité, l'équilibre débit/crédit, les jointures pour le rapprochement et l'exigence d'audit sur 10 ans se traitent bien plus sûrement en SQL. Si l'on garde Firestore pour tout, il faut au minimum que **seules les Cloud Functions** écrivent dans les collections financières (le client et le web n'ont que la lecture), et que chaque mouvement passe par une transaction Firestore.

> La décision vous appartient. Elle change la façon dont on écrira la couche de données côté web, mais **pas** le modèle ci-dessus, qui reste valable dans les deux cas.

---

## 10. Plan de progression : le web d'abord

Chaque étape produit quelque chose d'utilisable et s'appuie sur la précédente.

| Étape | Contenu | Tables | Exigences |
|---|---|---|---|
| **1. Socle** | Routage par espace (`/admin`, `/emf`, `/audit`), connexion du personnel, garde de rôles (claims), mise en page | `personnel`, `roles`, `permissions`, `affectations_roles`, `journal_audit` | ADM-02, ADM-06 |
| **2. EMF partenaires** | CRUD des EMF, paramètres, plafonds KYC, frais, convention, comptes marchands | `emf`, `emf_parametres`, `plafonds_kyc`, `grilles_frais`, `conventions_emf`, `agences`, `comptes_marchands` | ADM-01 |
| **3. Offres et contenus** | Offres et droits, règles de commission, FAQ, documents légaux, annonces | `offres`, `offre_droits`, `regles_commission`, `articles_faq`, `documents_legaux`, `annonces_plateforme` | FAC-01, ADM-03, ADM-07 |
| **4. Clients et KYC (portail EMF)** | Liste des clients, file de validation KYC avec visionneuse de pièces, refus motivé, ouverture de compte | `utilisateurs`, `dossiers_kyc`, `documents_kyc`, `comptes` | EMF-02, EMF-03, KYC-05, KYC-07 |
| **5. Registre et opérations** | Consultation des comptes, des opérations et des écritures ; supervision des échecs | `comptes`, `operations`, `ecritures`, `callbacks_operateur`, `recus` | ADM-04, CPT-01 |
| **6. Tontines et collectes (supervision)** | Vues des tontines (tours, qui a payé), des collectes, des contributions | domaines F et G | EMF-01, EMF-12, TON-08 |
| **7. Double validation** | File des retraits et réapprovisionnements à valider | `demandes_validation`, `decisions_validation` | EMF-11, SFD-05 |
| **8. Réclamations** | Traitement, SLA, escalade vers l'EMF, litiges de tontine | domaine L | SUP-04, SUP-05 |
| **9. Rapprochement et trésorerie** | Rapprochement quotidien, écarts, clôture, tableau de trésorerie | `rapprochements`, `ecarts_rapprochement`, `soldes_tresorerie` | EMF-04, EMF-10 |
| **10. Conformité** | Alertes LBC, déclarations de soupçon | domaine C (fin) | EMF-05 |
| **11. Facturation** | Commissions, relevés mensuels pour les EMF, factures avec TVA | domaine J | FAC-03..06, EMF-13 |
| **12. Tableaux de bord** | Indicateurs du pilote (actifs mensuels, conversion, rétention, défaut, réclamations) | lectures agrégées | ADM-05, EMF-01, § 1.3 |

Ensuite : l'application mobile client (inscription, coffres, tontines, collectes), qui écrira dans les mêmes tables.
