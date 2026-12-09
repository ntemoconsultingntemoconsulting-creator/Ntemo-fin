# Décision 002 : la connexion des clients sans SMS

**Date :** 09/12/2026 · **Statut :** adoptée

## Contexte

Jusqu'au lot 6, le client de l'application mobile se connectait par **code SMS** (Firebase Auth, numéro de téléphone). Le cahier des charges le prévoit : KYC-01 (« inscription par numéro de téléphone avec vérification OTP ») et SEC-01 (connexion par OTP).

En pratique, le SMS posait plusieurs problèmes :
- sur un vrai téléphone Android, la vérification échouait (`invalid-app-credential`) tant que Play Integrity, les empreintes de l'application et App Check n'étaient pas tous en place ;
- chaque SMS est facturé, et des robots peuvent en déclencher en masse (« SMS pumping ») ;
- la livraison des SMS au Congo n'est pas toujours fiable.

## Décision

1. **Connexion par numéro de téléphone et mot de passe, ou avec Google.** Plus aucun SMS.
2. **Inscription** : le client remplit ses informations (avec un mot de passe, sauf s'il passe par Google), puis valide. **La seule vérification à l'inscription est un test anti-robot**, y compris pour Google.
3. **Anti-robot : Cloudflare Turnstile.** Il est demandé à l'inscription, à la connexion et pour le mot de passe oublié. Le serveur vérifie chaque jeton auprès de Cloudflare (secret `TURNSTILE_SECRET`, contrôle de l'action). Un jeton ne sert qu'une fois.
4. **Le numéro est confirmé par l'EMF**, pas par SMS. L'agent coche « Le numéro … est bien celui du client » en validant le dossier KYC. Les règles Firestore refusent la validation sans cette case. **Aucune opération d'argent avant la validation du dossier.**
5. **Mot de passe ou code PIN oublié** : test anti-robot, date de naissance, puis numéro de la pièce d'identité si l'identité a été vérifiée. **Après 5 erreurs, seule l'agence peut aider.** Le compteur d'erreurs est le même pour le mot de passe et le code PIN.
6. **Mot de passe** : de 8 à 64 caractères, au moins une lettre et un chiffre, ni répétitif ni trop courant. Seule son empreinte (scrypt, avec un sel propre au client) est conservée. **5 erreurs suspendent la connexion 15 minutes.**
7. **Le code PIN reste obligatoire** pour ouvrir l'application et valider les opérations (SEC-02 à SEC-06). Le réinitialiser exige une connexion de moins de 10 minutes.

## Écart avec le cahier des charges

**KYC-01 et SEC-01 demandent un OTP par SMS. Cette décision s'en écarte volontairement.** La preuve que le numéro appartient au client vient de l'agent de l'EMF, au moment du KYC, et non plus d'un SMS. Si la COBAC ou un EMF partenaire exige un OTP, il pourra être ajouté à la validation du dossier ou aux opérations sensibles, sans changer la connexion.

## Conséquences

- **Avant la validation du dossier**, un compte peut exister avec un numéro qui n'appartient pas à son auteur. Il ne peut alors rien faire avec de l'argent. Un numéro ne peut être pris que par un seul compte : en cas de litige, l'agence tranche.
- Plus de coût de SMS. Turnstile est gratuit.
- **Mise en ligne** : créer le widget Turnstile (clé du site dans l'application, secret dans Secret Manager), activer le fournisseur Google dans Firebase Auth, et autoriser le compte de service des fonctions à créer des jetons de connexion (`roles/iam.serviceAccountTokenCreator`).
- Il n'y avait pas de vrai client inscrit par SMS : aucune reprise de comptes n'est nécessaire.
- **Reste à faire** : le déblocage par l'agence depuis le portail EMF, après 5 erreurs d'identité.

## Options écartées

- **Garder le SMS** (Firebase ou un fournisseur local) : coût, fiabilité et blocages décrits plus haut.
- **reCAPTCHA** (Google) : plus intrusif pour l'utilisateur et moins respectueux de la vie privée que Turnstile.
- **Firebase Auth « e-mail et mot de passe »** avec une fausse adresse fabriquée à partir du numéro : le serveur ne pourrait ni compter les erreurs, ni exiger le test anti-robot. Le mot de passe est donc vérifié par une fonction du serveur, qui renvoie un jeton de connexion Firebase.
