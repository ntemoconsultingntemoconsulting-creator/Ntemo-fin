import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../core/widgets/formulaire_marque.dart';
import '../../services/client_service.dart';
import '../../services/environnement.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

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
  Widget build(BuildContext context) => AutofillGroup(
    child: PageMarque(
      icone: AppIcones.connexion,
      titre: context.tr('Connexion', 'Sign in'),
      sousTitre: context.tr('Accédez à votre compte NTÊMO FIN.', 'Access your NTÊMO FIN account.'),
      onRetour: widget.onRetour == null || _occupe ? null : widget.onRetour,
      enfants: [
        if (modeEmulateurs) ...[
          Align(
            alignment: Alignment.centerLeft,
            child: appPill('MODE TEST · émulateurs ${hoteEmulateurs()}', color: const Color(0xFFB26A00)),
          ),
          const SizedBox(height: 18),
        ],
        ChampMarque(
          context.tr('Votre numéro de téléphone', "Your phone number"),
          key: const Key('champ-telephone'),
          controller: _numero,
          indication: '06 123 45 67',
          icone: AppIcones.telephone,
          prefixe: '+242',
          type: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
        ),
        ChampMotDePasse(libelle: context.tr('Mot de passe', "Password"), controller: _motDePasse, marque: true),
        Align(
          alignment: Alignment.centerRight,
          child: TextButton(
            onPressed: _occupe ? null : widget.onMotDePasseOublie,
            child: Text(
              context.tr('Mot de passe oublié ?', "Forgot password?"),
              style: TextStyle(color: Theme.of(context).colorScheme.primary, fontWeight: FontWeight.w600),
            ),
          ),
        ),
        const SizedBox(height: 4),
        AntiRobot(action: 'connexion', controleur: _robot, surJeton: (j) => setState(() => _jeton = j)),
        const SizedBox(height: 16),
        ErreurMarque(_erreur),
        BoutonMarque(context.tr('Se connecter', "Sign in"), onPressed: _connecter, occupe: _occupe),
        SeparateurMarque(context.tr('ou', 'or')),
        BoutonGoogle(onPressed: _occupe ? null : _google),
      ],
      pied: widget.onCreerCompte == null
          ? null
          : LienMarque(question: context.tr('Pas encore de compte ?', "New here?"), action: context.tr('Créer mon compte', "Create an account"), onPressed: _occupe ? null : widget.onCreerCompte),
    ),
  );
}
