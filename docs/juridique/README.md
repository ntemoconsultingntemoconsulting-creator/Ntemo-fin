# Documents légaux : projets à faire valider

Les 4 fichiers `.txt` de ce dossier sont des **projets** de documents légaux. Le texte est simple, prêt à coller dans *Plateforme → FAQ et documents légaux* (portail web, compte administrateur NTÊMO). L'application l'affiche tel quel.

| Fichier | Type dans l'administration |
|---|---|
| `CGU.txt` | Conditions générales d'utilisation |
| `CONFIDENTIALITE.txt` | Politique de confidentialité |
| `REGLEMENT_TONTINE.txt` | Règlement type des tontines |
| `REGLEMENT_COLLECTE.txt` | Règlement des collectes |

> **Attention (10/12/2026) : `CGU.txt` et `CONFIDENTIALITE.txt` contiennent des informations de test fictives** (« NTÊMO FIN TEST », RCCM « TEST », `support@example.com`, `+242 06 000 00 00`), pour pouvoir tester l'inscription. Avant l'ouverture au public, il faut les remplacer par les vraies informations de la société, retirer la ligne « VERSION DE TEST », puis publier une nouvelle version de chaque texte.

## Avant toute publication

1. **Relecture par un juriste** qui connaît le droit congolais et les règlements CEMAC et COBAC. Ces textes engagent NTÊMO et les EMF partenaires.
2. **Compléter chaque `[À COMPLÉTER : …]`** : raison sociale, RCCM, adresse, contacts, durées, taux, et les règles métier encore ouvertes. Tant qu'il en reste un, **l'administration refuse la publication**.
3. **Faire valider par l'EMF partenaire** les règles qui le concernent :
   - le montant de la garantie de tontine ;
   - la cotisation du bénéficiaire ;
   - l'usage des pénalités ;
   - la sortie d'un membre exclu ;
   - les commissions ;
   - la restitution en cas d'annulation d'une collecte.
   Il doit aussi vérifier que ces textes sont cohérents avec **sa convention de compte**.

## Textes à vérifier par le juriste

Les projets restent volontairement généraux. Le juriste doit confirmer les références exactes et les ajouter s'il le juge utile :
- **la réglementation de la microfinance** dans la CEMAC (règlement COBAC sur les conditions d'exercice et de contrôle de l'activité de microfinance) ;
- **la lutte contre le blanchiment des capitaux et le financement du terrorisme** dans la CEMAC, dont la durée de conservation de 10 ans ;
- **les services de paiement** dans la CEMAC ;
- **la loi congolaise sur la protection des données à caractère personnel**, l'autorité compétente et les formalités à accomplir, notamment pour l'hébergement en Afrique du Sud.

## Ce que les textes décrivent

Ils décrivent le fonctionnement réel de la plateforme :
- NTÊMO ne détient jamais l'argent : l'EMF fait foi ;
- un dépôt n'est crédité qu'après la confirmation de l'opérateur ;
- les plafonds dépendent du niveau KYC ;
- au-delà d'un seuil, deux validations sont requises ;
- les écritures ne se modifient pas ;
- les données sont hébergées en `africa-south1` ;
- le support répond sous 48 h ;
- les retraits de collecte demandent deux responsables, et une demande expire après 48 h ;
- la garantie de tontine reste bloquée pour un membre qui a déjà reçu son tour ;
- le tirage au sort est traçable.

Si une règle change dans le code, il faut mettre ces textes à jour.
