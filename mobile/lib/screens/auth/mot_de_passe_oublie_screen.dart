import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';

/// Mot de passe oublié [SEC-04] : numéro, date de naissance et, si l'identité a été vérifiée, numéro
/// de la pièce ; puis nouveau mot de passe. Après 5 erreurs, seule l'agence peut débloquer.
class MotDePasseOublieScreen extends StatefulWidget {
  final VoidCallback onRetour;
  const MotDePasseOublieScreen({super.key, required this.onRetour});
  @override
  State<MotDePasseOublieScreen> createState() => _MotDePasseOublieScreenState();
}

class _MotDePasseOublieScreenState extends State<MotDePasseOublieScreen> {
  final _form = GlobalKey<FormState>();
  final _numero = TextEditingController();
  final _piece = TextEditingController();
  final _motDePasse = TextEditingController();
  final _confirmation = TextEditingController();
  final _robot = ControleurAntiRobot();
  DateTime? _naissance;
  String? _jeton;
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    for (final c in [_numero, _piece, _motDePasse, _confirmation]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _choisirNaissance() async {
    final aujourdhui = DateTime.now();
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: _naissance ?? DateTime(aujourdhui.year - 25, 1, 1),
      firstDate: DateTime(aujourdhui.year - 110),
      lastDate: aujourdhui,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: 'Date de naissance',
    );
    if (d != null) setState(() => _naissance = d);
  }

  Future<void> _envoyer() async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    final e = _naissance == null
        ? 'Indiquez votre date de naissance.'
        : _jeton == null
            ? 'Confirmez que vous n’êtes pas un robot.'
            : null;
    if (e != null) {
      setState(() => _erreur = e);
      return;
    }
    setState(() => _occupe = true);
    try {
      await ClientService.instance.reinitialiserMotDePasse(
        telephone: normaliserMobile(_numero.text)!,
        naissance: _naissance!,
        numeroPiece: _piece.text.trim().isEmpty ? null : _piece.text.trim(),
        nouveau: _motDePasse.text,
        turnstile: _jeton!,
      );
      // Connecté avec le nouveau mot de passe : la porte d'entrée ouvre l'application.
    } on ErreurApp catch (x) {
      if (mounted) {
        setState(() => _erreur = x.message);
        _jeton = null;
        _robot.relancer();
      }
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          leading: IconButton(tooltip: 'Retour', onPressed: _occupe ? null : widget.onRetour, icon: const Icon(Icons.arrow_back)),
          title: const Text('Mot de passe oublié', style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.navy)),
        ),
        body: SafeArea(
          child: Form(
            key: _form,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
              const Text(
                'Confirmez votre identité pour choisir un nouveau mot de passe. Si vous vous êtes inscrit avec Google, '
                'revenez en arrière et touchez « Continuer avec Google ».',
                style: TextStyle(color: AppColors.muted, fontSize: 13),
              ),
              vGap(16),
              appTextField('Votre numéro de téléphone', controller: _numero, hint: '06 123 45 67', type: TextInputType.phone,
                  validator: (v) => normaliserMobile(v ?? '') == null ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).' : null),
              appLabel('Date de naissance'),
              OutlinedButton.icon(
                onPressed: _choisirNaissance,
                icon: const Icon(Icons.cake_outlined),
                label: Text(_naissance == null ? 'Choisir la date' : jourLisible(_naissance!)),
                style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), alignment: Alignment.centerLeft),
              ),
              vGap(12),
              appTextField('Numéro de votre pièce d’identité', controller: _piece, capitalization: TextCapitalization.characters, maxLength: 40),
              const Text('Seulement si votre établissement a déjà vérifié votre identité : le numéro de la pièce envoyée.',
                  style: TextStyle(color: AppColors.muted, fontSize: 11)),
              vGap(12),
              ChampMotDePasse(
                libelle: 'Nouveau mot de passe',
                controller: _motDePasse,
                nouveau: true,
                aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
                validator: (v) => erreurMotDePasse(v ?? ''),
              ),
              ChampMotDePasse(
                libelle: 'Confirmez le mot de passe',
                controller: _confirmation,
                nouveau: true,
                validator: (v) => v != _motDePasse.text ? 'Les deux mots de passe sont différents.' : null,
              ),
              AntiRobot(action: 'mot_de_passe_oublie', controleur: _robot, surJeton: (j) => setState(() => _jeton = j)),
              vGap(12),
              appErreur(_erreur),
              appButton(_occupe ? 'Vérification…' : 'Changer mon mot de passe', onPressed: _occupe ? null : _envoyer),
              vGap(10),
              const Text('Après 5 erreurs, rendez-vous dans votre agence avec votre pièce d’identité.',
                  textAlign: TextAlign.center, style: TextStyle(color: AppColors.muted, fontSize: 11)),
            ]),
          ),
        ),
      );
}
