import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/marque.dart';
import '../../navigation/main_navigation.dart';
import '../../services/client_service.dart';
import '../../services/session.dart';
import 'presentation_screen.dart';
import 'inscription_screen.dart';
import '../../core/app_icones.dart';

/// Aiguillage selon l'état du client (suivi par SessionPortee) : pas connecté → présentation,
/// connexion ou création du compte ; connecté avec Google sans fiche → fin de l'inscription ;
/// inscrit → application.
class PorteEntree extends StatelessWidget {
  const PorteEntree({super.key});

  @override
  Widget build(BuildContext context) {
    final s = SessionClient.of(context);
    if (s.etat != EtatSession.pret) {
      // Déconnexion ou compte disparu : on referme les écrans ouverts par-dessus l'accueil.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
      });
    }
    return switch (s.etat) {
      EtatSession.chargement => const ChargementMarque(),
      EtatSession.deconnecte => const AccueilVisiteur(),
      EtatSession.sansFiche => _connecteAvecGoogle(s)
          ? InscriptionScreen(emailGoogle: s.utilisateur?.email ?? '')
          : _Erreur(
              message: context.tr('Ce compte n’est pas terminé.', "Your account setup is incomplete."),
              detail: context.tr('Déconnectez-vous, puis créez votre compte avec votre numéro et un mot de passe, ou avec Google.', "Sign out, then create your account using your phone number and a password, or use Google."),
            ),
      EtatSession.erreur => _Erreur(message: 'Lecture de votre compte impossible.', detail: '${s.erreur}'),
      EtatSession.pret => const MainNavigation(),
    };
  }
}

/// Seul un compte Google peut exister sans fiche : un compte par mot de passe est créé avec elle.
bool _connecteAvecGoogle(SessionClient s) => s.utilisateur?.providerData.any((p) => p.providerId == 'google.com') ?? false;

class _Erreur extends StatelessWidget {
  final String message;
  final String detail;
  const _Erreur({required this.message, required this.detail});
  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(AppSpace.xl),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  TuileIcone(icone: AppIcones.horsLigne, couleur: Theme.of(context).colorScheme.onSurfaceVariant, fond: Theme.of(context).colorScheme.surface, taille: 72),
                  vGap(AppSpace.l),
                  Text(message, textAlign: TextAlign.center, style: AppTexte.titreSection),
                  vGap(AppSpace.s),
                  Text(detail, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13.5, height: 1.45)),
                  vGap(AppSpace.xl),
                  appButtonContour(context.tr('Se déconnecter', "Sign out"), icone: AppIcones.deconnexion, onPressed: ClientService.instance.deconnecter),
                ]),
              ),
            ),
          ),
        ),
      );
}
