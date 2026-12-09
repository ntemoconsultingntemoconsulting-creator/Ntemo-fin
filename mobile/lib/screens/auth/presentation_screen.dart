import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import 'connexion_screen.dart';
import 'inscription_screen.dart';
import 'mot_de_passe_oublie_screen.dart';

/// Ce que voit un visiteur non connecté : la présentation, puis la création du compte, la
/// connexion ou le mot de passe oublié.
class AccueilVisiteur extends StatefulWidget {
  const AccueilVisiteur({super.key});
  @override
  State<AccueilVisiteur> createState() => _AccueilVisiteurState();
}

class _AccueilVisiteurState extends State<AccueilVisiteur> {
  var _vue = _Vue.presentation;

  void _aller(_Vue v) => setState(() => _vue = v);

  @override
  Widget build(BuildContext context) {
    if (_vue == _Vue.presentation) {
      return PresentationScreen(onCreer: () => _aller(_Vue.inscription), onConnecter: () => _aller(_Vue.connexion));
    }
    final retour = _vue == _Vue.motDePasseOublie ? _Vue.connexion : _Vue.presentation;
    // Le bouton retour d'Android revient en arrière au lieu de fermer l'application.
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (aFerme, _) {
        if (!aFerme) _aller(retour);
      },
      child: switch (_vue) {
        _Vue.inscription => InscriptionScreen(onRetour: () => _aller(_Vue.presentation), onConnexion: () => _aller(_Vue.connexion)),
        _Vue.motDePasseOublie => MotDePasseOublieScreen(onRetour: () => _aller(_Vue.connexion)),
        _ => ConnexionScreen(
            onRetour: () => _aller(_Vue.presentation),
            onCreerCompte: () => _aller(_Vue.inscription),
            onMotDePasseOublie: () => _aller(_Vue.motDePasseOublie),
          ),
      },
    );
  }
}

enum _Vue { presentation, inscription, connexion, motDePasseOublie }

class PresentationScreen extends StatelessWidget {
  final VoidCallback onCreer;
  final VoidCallback onConnecter;
  const PresentationScreen({super.key, required this.onCreer, required this.onConnecter});

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 32, 20, 16),
              children: [
                const CircleAvatar(
                  radius: 30,
                  backgroundColor: Color(0xFFE5F5EC),
                  child: Icon(Icons.savings_outlined, color: AppColors.green, size: 30),
                ),
                vGap(16),
                const Text(
                  'NTÊMO Fin',
                  style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: AppColors.navy),
                ),
                const Text('Votre épargne, vos projets, notre priorité.', style: TextStyle(color: AppColors.muted, fontSize: 13)),
                vGap(24),
                appCard(
                  Column(
                    children: [
                      appItemTile(
                        Icons.account_balance_outlined,
                        'Une épargne sûre',
                        'Votre argent est détenu par un établissement de microfinance agréé, que vous choisissez.',
                      ),
                      appItemTile(
                        Icons.phone_android,
                        'Dépôts et retraits par mobile money',
                        'MTN Mobile Money et Airtel Money, depuis votre propre numéro.',
                      ),
                      appItemTile(
                        Icons.lock_outline,
                        'Coffres et tontines',
                        'Mettez de côté pour vos projets, seul ou en groupe.',
                      ),
                    ],
                  ),
                ),
                sectionTitle('Ouvrir votre compte en 3 étapes'),
                appCard(
                  const Column(
                    children: [
                      _Etape(
                        1,
                        'Vos informations',
                        'Numéro, mot de passe et identité, ou votre compte Google. Vous choisissez votre établissement.',
                      ),
                      _Etape(2, 'Votre pièce d’identité', 'Vous envoyez la photo de votre pièce et un selfie.'),
                      _Etape(
                        3,
                        'La validation',
                        'Votre établissement vérifie votre dossier, confirme votre numéro avec vous et ouvre votre compte d’épargne.',
                        dernier: true,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          // Boutons toujours visibles, même sur un petit écran.
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
            child: Column(
              children: [
                appButton('Créer mon compte', onPressed: onCreer),
                vGap(10),
                SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.navy,
                      side: const BorderSide(color: AppColors.line),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    onPressed: onConnecter,
                    child: const Text('J’ai déjà un compte', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

class _Etape extends StatelessWidget {
  final int numero;
  final String titre;
  final String texte;
  final bool dernier;
  const _Etape(this.numero, this.titre, this.texte, {this.dernier = false});

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: dernier ? 0 : 14),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        CircleAvatar(
          radius: 13,
          backgroundColor: AppColors.navy,
          child: Text(
            '$numero',
            style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                titre,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink),
              ),
              const SizedBox(height: 2),
              Text(texte, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
            ],
          ),
        ),
      ],
    ),
  );
}
