# Ntemo-fin (Monorepo Flutter & Web)

Ce projet comprend deux applications avec support complet de Firebase :

- **`mobile/`** : Application mobile développée en **Flutter** (Android / iOS / Desktop / Web).
- **`web/`** : Application web développée avec **React + TypeScript + Vite**.

---

## 📱 1. Application Mobile (`mobile/`)

- **Framework :** Flutter (Dart)
- **Dépendances Firebase :**
  - `firebase_core`
  - `firebase_auth`
  - `cloud_firestore`
- **Fichier de configuration :** `mobile/lib/firebase_options.dart`
- **Lancer :**
  ```bash
  cd mobile
  flutter run
  ```

Pour configurer automatiquement Firebase avec votre compte Google :
```bash
cd mobile
dart pub global activate flutterfire_cli
flutterfire configure
```

---

## 💻 2. Application Web (`web/`)

- **Framework :** React 19 + TypeScript + Vite
- **Dépendances Firebase :**
  - `firebase` (SDK officiel modulaire)
- **Fichier de configuration :** `web/src/firebase/config.ts` et variables d'environnement `web/.env`
- **Lancer :**
  ```bash
  cd web
  npm run dev
  ```

---

## ☁️ Liaison Firebase commune

Si vous souhaitez partager les mêmes données d'authentification et base de données Firestore entre le projet Flutter et le projet Web :
1. Créez un seul projet sur la [Console Firebase](https://console.firebase.google.com).
2. Ajoutez une application **Android** / **iOS** (pour Flutter) et une application **Web** (pour React).
3. Renseignez les identifiants générés dans chaque sous-dossier respectif (`mobile/lib/firebase_options.dart` et `web/.env`).

---

## 🔌 Données Firebase (mobile)

Les écrans de l'application mobile lisent et écrivent en temps réel dans Firebase.

### Mise en route (console Firebase)
1. **Authentication** → activer le fournisseur **E-mail/Mot de passe**.
2. **Firestore Database** et **Storage** → créer la base et le bucket.
3. Déployer les règles depuis la racine du dépôt :
   ```bash
   firebase deploy --only firestore:rules,storage
   ```
4. (Facultatif) Créer le document `config/app` pour remplacer les valeurs par défaut :
   | Champ | Défaut |
   |---|---|
   | `emfName` | `[NOM DE L’EMF]` |
   | `operatorFee` | `[FRAIS] FCFA` |
   | `levelLimits` | `[50000, 200000, 1000000]` (plafond de retrait / jour, niveaux 1-3) |
   | `emfThreshold` | `100000` (au-delà : validation EMF) |
   | `tontineCommission` | `1` (%) |
   | `agentCeiling` | `1000000` |

### Modèle de données
| Collection | Contenu |
|---|---|
| `users/{uid}` | profil, `balance` (solde disponible), `wallets`, `kyc`, `security`, `pin` (haché + salé) |
| `users/{uid}/vaults` | coffres (objectif, épargné, date de déblocage) |
| `users/{uid}/transactions` | dépôts, retraits, cotisations |
| `users/{uid}/devices`, `/logins` | appareils et historique de connexion |
| `tontines/{id}` | membres, tour en cours, paiements du tour (`payments`) |
| `campaigns/{id}` | collectes et leurs `contributions` |
| `agents/{uid}` | profil agent (`name`, `zone`, `ceiling`) et `collects` |
| `config/app` | paramètres globaux |
| Storage `kyc/{uid}/` | pièce d'identité (recto, verso) et selfie |

### Rôles gérés par l'administrateur
- **Agent** : mettre `role: "agent"` sur `users/{uid}` et créer `agents/{uid}`
  (`name`, `zone`, `ceiling`). L'entrée « Espace agent » apparaît alors dans « Plus ».
- **Vérification d'identité** : après examen des documents, passer `kyc.level` à `2`
  et `kyc.status` à `"verified"` (ou `"rejected"`).
- **Validateur d'une collecte** : renseigner `validator.name` / `validated` sur la collecte.

### Limites connues (à traiter côté serveur avant la production)
- Les paiements Mobile Money (MTN, Airtel) sont **simulés** : un dépôt ou une cotisation
  est crédité immédiatement. L'intégration opérateur doit passer par des Cloud Functions.
- Le solde et les montants des coffres sont écrits par l'application : un client
  modifié pourrait les falsifier. Déplacer ces mouvements vers des Cloud Functions.
- Le versement d'un tour de tontine au bénéficiaire et la validation EMF des gros
  retraits ne sont pas automatisés.
- L'option biométrie est enregistrée comme préférence mais pas encore appliquée.
