# Ntemo Fin — application mobile

Les écrans sont reliés à Firebase (Auth, Firestore, Storage).
Mise en route, modèle de données et limites connues : voir `../README.md`,
section « Données Firebase (mobile) ».

Structure :
- `lib/data/` : modèles, accès aux données (`repository.dart`), session (`session.dart`).
- `lib/core/` : thème, formats (montants FCFA, dates), widgets communs, code PIN.
- `lib/screens/` : un dossier par écran.
