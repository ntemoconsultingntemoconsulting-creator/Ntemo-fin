import 'package:cloudflare_turnstile/cloudflare_turnstile.dart';
import 'package:flutter/material.dart';

import '../../services/environnement.dart';
import '../app_theme.dart';

/// Clé publique (« Site Key ») du widget Turnstile du projet. Elle n'a rien de secret : elle figure
/// dans toute page qui affiche la case. La clé secrète, elle, reste sur le serveur (TURNSTILE_SECRET).
const _cleSiteProjet = '0x4AAAAAAGnk0d8ipkNa7HGj';

/// Autre clé possible à la compilation : `--dart-define=TURNSTILE_SITE_KEY=…`.
const _cleSiteImposee = String.fromEnvironment('TURNSTILE_SITE_KEY');

/// La clé imposée à la compilation, sinon : dans les émulateurs, la clé de test de Cloudflare
/// (qui réussit toujours), et partout ailleurs la clé du projet.
String cleTurnstile() => _cleSiteImposee.isNotEmpty ? _cleSiteImposee : (modeEmulateurs ? '1x00000000000000000000AA' : _cleSiteProjet);

/// Domaine déclaré pour le widget dans Cloudflare (Android et iOS ; le web prend celui de la page).
const _domaine = String.fromEnvironment('TURNSTILE_DOMAINE', defaultValue: 'https://project-11ec6340-9952-4350-aed.web.app/');

/// Pour relancer le test : un jeton ne sert qu'une fois (après une tentative refusée, il en faut un autre).
class ControleurAntiRobot {
  VoidCallback? _relancer;
  void relancer() => _relancer?.call();
}

/// Test « je ne suis pas un robot » (Cloudflare Turnstile), demandé à l'inscription, à la connexion
/// par mot de passe et pour un mot de passe oublié. Le serveur vérifie le jeton auprès de Cloudflare.
class AntiRobot extends StatefulWidget {
  /// inscription, connexion ou mot_de_passe_oublie : le serveur vérifie que le jeton a servi à cela.
  final String action;

  /// Jeton obtenu ; null quand il expire ou en cas d'erreur.
  final ValueChanged<String?> surJeton;
  final ControleurAntiRobot? controleur;

  const AntiRobot({super.key, required this.action, required this.surJeton, this.controleur});

  /// Tests : remplace le widget de Cloudflare (qui a besoin d'un navigateur intégré).
  @visibleForTesting
  static Widget Function(String action, ValueChanged<String?> surJeton)? remplacement;

  @override
  State<AntiRobot> createState() => _AntiRobotState();
}

class _AntiRobotState extends State<AntiRobot> {
  final _turnstile = TurnstileController();
  String? _erreur;
  // Change à chaque relance : reconstruit le widget si le contrôleur ne suffit pas.
  var _generation = 0;

  @override
  void initState() {
    super.initState();
    widget.controleur?._relancer = _relancer;
  }

  @override
  void didUpdateWidget(AntiRobot ancien) {
    super.didUpdateWidget(ancien);
    widget.controleur?._relancer = _relancer;
  }

  Future<void> _relancer() async {
    widget.surJeton(null);
    setState(() => _erreur = null);
    try {
      await _turnstile.refreshToken();
    } catch (_) {
      if (mounted) setState(() => _generation++);
    }
  }

  @override
  void dispose() {
    widget.controleur?._relancer = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final remplacement = AntiRobot.remplacement;
    if (remplacement != null) return remplacement(widget.action, widget.surJeton);
    final cle = cleTurnstile();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Semantics(
        label: 'Vérification : je ne suis pas un robot',
        child: Center(
          child: CloudflareTurnstile(
            key: ValueKey(_generation),
            siteKey: cle,
            action: widget.action,
            baseUrl: _domaine,
            controller: _turnstile,
            options: TurnstileOptions(language: 'fr', theme: TurnstileTheme.light, refreshExpired: TurnstileRefreshExpired.auto),
            onTokenReceived: (jeton) {
              if (mounted) setState(() => _erreur = null);
              widget.surJeton(jeton);
            },
            onTokenExpired: () => widget.surJeton(null),
            onError: (e) {
              widget.surJeton(null);
              if (mounted) setState(() => _erreur = 'Vérification impossible. Vérifiez votre connexion Internet.');
              debugPrint('Turnstile : ${e.message}');
            },
          ),
        ),
      ),
      if (_erreur != null) ...[
        Text(_erreur!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFB3261E), fontSize: 12)),
        TextButton(onPressed: _relancer, child: const Text('Recommencer la vérification')),
      ],
      const Text('Cette vérification protège votre compte contre les robots.',
          textAlign: TextAlign.center, style: TextStyle(color: AppColors.muted, fontSize: 10)),
    ]);
  }
}
