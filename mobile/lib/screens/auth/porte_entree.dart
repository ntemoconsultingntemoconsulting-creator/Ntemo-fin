import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../navigation/main_navigation.dart';
import '../../services/client_service.dart';
import '../../services/session.dart';
import 'presentation_screen.dart';
import 'inscription_screen.dart';

/// Aiguillage selon l'état du client (suivi par SessionPortee) : pas connecté → connexion par SMS ;
/// connecté sans fiche → inscription ; inscrit → application.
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
      EtatSession.chargement => const _Chargement(),
      EtatSession.deconnecte => const AccueilVisiteur(),
      EtatSession.sansFiche => InscriptionScreen(telephone: s.utilisateur?.phoneNumber ?? ''),
      EtatSession.erreur => _Erreur(message: 'Lecture de votre compte impossible.', detail: '${s.erreur}'),
      EtatSession.pret => const MainNavigation(),
    };
  }
}

class _Chargement extends StatelessWidget {
  const _Chargement();
  @override
  Widget build(BuildContext context) => const Scaffold(body: Center(child: CircularProgressIndicator()));
}

class _Erreur extends StatelessWidget {
  final String message;
  final String detail;
  const _Erreur({required this.message, required this.detail});
  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              const Icon(Icons.cloud_off_outlined, size: 48, color: AppColors.muted),
              const SizedBox(height: 12),
              Text(message, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.navy, fontWeight: FontWeight.w700)),
              const SizedBox(height: 6),
              Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.muted, fontSize: 11)),
              const SizedBox(height: 16),
              OutlinedButton(onPressed: ClientService.instance.deconnecter, child: const Text('Se déconnecter')),
            ]),
          ),
        ),
      );
}
