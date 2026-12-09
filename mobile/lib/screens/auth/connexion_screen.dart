import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../services/client_service.dart';
import '../../services/environnement.dart';
import '../../services/regles.dart';

/// Connexion d'un client : numéro de téléphone et mot de passe (avec le test « je ne suis pas un
/// robot »), ou compte Google. Plus de code SMS (décision du 09/12/2026).
class ConnexionScreen extends StatefulWidget {
  /// Retour à la présentation ; absent, l'écran n'a pas de bouton retour.
  final VoidCallback? onRetour;
  final VoidCallback? onCreerCompte;
  final VoidCallback? onMotDePasseOublie;
  const ConnexionScreen({super.key, this.onRetour, this.onCreerCompte, this.onMotDePasseOublie});
  @override
  State<ConnexionScreen> createState() => _ConnexionScreenState();
}

class _ConnexionScreenState extends State<ConnexionScreen> {
  final _numero = TextEditingController();
  final _motDePasse = TextEditingController();
  final _robot = ControleurAntiRobot();
  String? _jeton;
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    _numero.dispose();
    _motDePasse.dispose();
    super.dispose();
  }

  Future<void> _connecter() async {
    final e164 = normaliserMobile(_numero.text);
    String? e;
    if (e164 == null) {
      e = 'Numéro invalide. Exemple : 06 123 45 67.';
    } else if (_motDePasse.text.isEmpty) {
      e = 'Saisissez votre mot de passe.';
    } else if (_jeton == null) {
      e = 'Confirmez d’abord que vous n’êtes pas un robot.';
    }
    if (e != null) {
      setState(() => _erreur = e);
      return;
    }
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      await ClientService.instance.connexion(telephone: e164!, motDePasse: _motDePasse.text, turnstile: _jeton!);
      // La porte d'entrée prend le relais dès que la session est ouverte.
    } on ErreurApp catch (x) {
      if (mounted) {
        setState(() => _erreur = x.message);
        // Un jeton anti-robot ne sert qu'une fois.
        _jeton = null;
        _robot.relancer();
      }
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _google() async {
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      await ClientService.instance.connexionGoogle();
    } on ErreurApp catch (x) {
      if (mounted) setState(() => _erreur = x.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: AutofillGroup(
            child: ListView(padding: EdgeInsets.fromLTRB(20, widget.onRetour == null ? 32 : 8, 20, 24), children: [
              if (widget.onRetour != null)
                Align(
                  alignment: Alignment.centerLeft,
                  child: IconButton(tooltip: 'Retour', onPressed: _occupe ? null : widget.onRetour, icon: const Icon(Icons.arrow_back, color: AppColors.navy)),
                ),
              const CircleAvatar(
                radius: 30,
                backgroundColor: Color(0xFFE5F5EC),
                child: Icon(Icons.savings_outlined, color: AppColors.green, size: 30),
              ),
              vGap(16),
              const Text('Se connecter', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: AppColors.navy)),
              const Text('Avec votre numéro et votre mot de passe, ou avec votre compte Google.', style: TextStyle(color: AppColors.muted, fontSize: 13)),
              if (modeEmulateurs) ...[
                vGap(10),
                appPill('MODE TEST · émulateurs ${hoteEmulateurs()}', color: const Color(0xFFB26A00)),
              ],
              vGap(24),
              appTextField(
                'Votre numéro de téléphone',
                key: const Key('champ-telephone'),
                controller: _numero,
                hint: '06 123 45 67',
                type: TextInputType.phone,
                autofillHints: const [AutofillHints.telephoneNumber],
              ),
              ChampMotDePasse(libelle: 'Mot de passe', controller: _motDePasse),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(onPressed: _occupe ? null : widget.onMotDePasseOublie, child: const Text('Mot de passe oublié ?')),
              ),
              AntiRobot(action: 'connexion', controleur: _robot, surJeton: (j) => setState(() => _jeton = j)),
              vGap(12),
              appErreur(_erreur),
              appButton(_occupe ? 'Connexion…' : 'Se connecter', onPressed: _occupe ? null : _connecter),
              vGap(14),
              const Row(children: [
                Expanded(child: Divider()),
                Padding(padding: EdgeInsets.symmetric(horizontal: 10), child: Text('ou', style: TextStyle(color: AppColors.muted))),
                Expanded(child: Divider()),
              ]),
              vGap(14),
              BoutonGoogle(onPressed: _occupe ? null : _google),
              vGap(18),
              if (widget.onCreerCompte != null)
                Center(
                  child: TextButton(onPressed: _occupe ? null : widget.onCreerCompte, child: const Text('Pas encore de compte ? Créer mon compte')),
                ),
            ]),
          ),
        ),
      );
}

/// « Continuer avec Google », à la connexion comme à la création du compte.
class BoutonGoogle extends StatelessWidget {
  final VoidCallback? onPressed;
  const BoutonGoogle({super.key, required this.onPressed});

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        height: 50,
        child: OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: AppColors.navy,
            side: const BorderSide(color: AppColors.line),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: onPressed,
          icon: const Text('G', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Color(0xFF4285F4))),
          label: const Text('Continuer avec Google', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
        ),
      );
}
