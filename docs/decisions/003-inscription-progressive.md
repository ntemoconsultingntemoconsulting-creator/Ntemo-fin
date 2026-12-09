# Décision 003 : une inscription courte, puis une vérification d'identité progressive

**Date :** 10/12/2026 · **Statut :** adoptée

## Contexte

Depuis la décision 002, la création du compte dans l'application demandait tout de suite une quinzaine de champs : numéro, mot de passe, établissement (EMF), nom, prénoms, date de naissance, sexe, ville, quartier, profession, parrainage, conditions, test anti-robot. Ce n'est qu'ensuite, depuis l'accueil, que le client envoyait sa pièce d'identité et un selfie.

Deux défauts :
- **Trop de champs avant d'entrer** : chaque champ demandé trop tôt fait abandonner des personnes qui voulaient seulement découvrir l'application.
- **Identité en deux endroits** : le nom et l'adresse étaient saisis à l'inscription, la pièce plus tard. L'EMF les compare mieux quand ils arrivent ensemble.

## Décision

1. **« Commencer » mène à la création du compte.** Une personne déjà inscrite reste connectée et ne revoit pas l'accueil. Le lien « J'ai déjà un compte : me connecter » reste en bas de l'écran.
2. **Création du compte en un seul écran court** :
   - numéro de téléphone ;
   - mot de passe et confirmation, ou « Continuer avec Google » ;
   - prénom ;
   - date de naissance : elle vérifie la majorité et sert de preuve pour « mot de passe oublié » ;
   - code de parrainage, facultatif, affiché à la demande ;
   - acceptation des conditions générales et de la politique de confidentialité ;
   - test anti-robot.
3. **Le client relit son numéro** avant l'envoi (« Vérifiez votre numéro : +242 06 … »). Sans SMS, c'est la seule protection contre une faute de frappe.
4. Le client entre alors dans l'application au **niveau 1 (inscrit)**, **sans établissement**. Il peut découvrir l'application, mais pas déposer d'argent.
5. **« Ouvrez votre compte d'épargne »**, depuis l'accueil, en deux étapes :
   - **Vos informations** : établissement (choisi d'office s'il n'y en a qu'un), nom, prénoms et date de naissance (repris de l'inscription), sexe, ville, quartier, profession ;
   - **Votre pièce et vos photos** : type et numéro de la pièce, dates, recto, verso, selfie.

   Le serveur reçoit l'identité **avec le dossier** (`clientSoumettreKyc`, champ `identite`). Il complète la fiche et crée le dossier dans la même transaction. L'identité peut être corrigée à chaque nouveau dossier, tant que le compte d'épargne n'est pas ouvert.
6. **Validation par l'EMF, sans changement** : l'agent vérifie la pièce, confirme le numéro avec le client (décision 002), puis le compte passe au niveau 2 et le compte d'épargne est ouvert.

## Compatibilité

Le serveur accepte toujours l'ancien formulaire complet, avec l'établissement et l'identité dès l'inscription. Les anciennes versions de l'application et les outils de test continuent donc de fonctionner.

**Il faut déployer le serveur avant de publier la nouvelle application** : l'ancien serveur refuserait le formulaire court.

## Écart avec le cahier des charges

KYC-01 décrit une inscription qui recueille l'identité et le choix de l'EMF. Ces informations sont maintenant recueillies **au dépôt du dossier KYC (KYC-02 à KYC-05)**, juste avant la vérification par l'EMF. Le niveau de contrôle est le même : **aucune opération d'argent avant la validation du dossier**.

## Conséquences

- **Inscrits sans établissement** : un inscrit qui n'a pas encore ouvert son compte d'épargne n'a pas d'établissement. Le portail d'un EMF ne le voit donc pas. Il apparaît chez l'EMF choisi dès l'envoi de son dossier. Le personnel NTÊMO le voit dans ses listes.
- **Sans conditions publiées**, l'inscription reste fermée (« Inscriptions bientôt ouvertes »). C'est voulu : personne ne s'inscrit sans pouvoir accepter les conditions.
- Les tontines, les collectes et les coffres exigent déjà un compte d'épargne ouvert : rien ne change pour eux.
- **Réclamations** : la règle Firestore exige l'EMF du client. Un inscrit sans établissement ne peut donc pas encore déposer de réclamation depuis l'application. Il passe par le support : téléphone, WhatsApp ou e-mail.

## Options écartées

- **Garder l'inscription en 3 étapes**, qui demande tout dès le début : plus d'abandons, pour un contrôle identique.
- **Ne demander que le numéro et le mot de passe** : sans date de naissance, impossible de vérifier l'identité si le mot de passe est oublié avant le dépôt du dossier.
