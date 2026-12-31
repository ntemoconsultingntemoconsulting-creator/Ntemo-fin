import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../core/widgets/formulaire_marque.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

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
  Widget build(BuildContext context) => PageMarque(
    icone: AppIcones.cle,
    titre: context.tr('Mot de passe oublié', 'Forgot your password'),
    sousTitre:
        'Confirmez votre identité pour choisir un nouveau mot de passe. Si vous vous êtes inscrit avec Google, '
        'revenez en arrière et touchez « Continuer avec Google ».',
    onRetour: _occupe ? null : widget.onRetour,
    enfants: [
      Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ChampMarque(
              context.tr('Votre numéro de téléphone', "Your phone number"),
              controller: _numero,
              indication: '06 123 45 67',
              icone: AppIcones.telephone,
              prefixe: '+242',
              type: TextInputType.phone,
              validator: (v) => normaliserMobile(v ?? '') == null ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).' : null,
            ),
            LibelleMarque(context.tr('Date de naissance', "Date of birth")),
            ChampTouche(
              icone: AppIcones.anniversaire,
              texte: _naissance == null ? 'Choisir la date' : jourLisible(_naissance!),
              vide: _naissance == null,
              onTap: _choisirNaissance,
            ),
            const SizedBox(height: 16),
            ChampMarque(
              'Numéro de votre pièce d’identité',
              controller: _piece,
              icone: AppIcones.pieceIdentite,
              majuscules: TextCapitalization.characters,
              longueurMax: 40,
              aide: 'Seulement si votre établissement a déjà vérifié votre identité : le numéro de la pièce envoyée.',
            ),
            ChampMotDePasse(
              libelle: context.tr('Nouveau mot de passe', "New password"),
              controller: _motDePasse,
              nouveau: true,
              marque: true,
              aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
              validator: (v) => erreurMotDePasse(v ?? ''),
            ),
            ChampMotDePasse(
              libelle: context.tr('Confirmez le mot de passe', "Confirm your password"),
              controller: _confirmation,
              nouveau: true,
              marque: true,
              validator: (v) => v != _motDePasse.text ? 'Les deux mots de passe sont différents.' : null,
            ),
            const SizedBox(height: 4),
            AntiRobot(action: 'mot_de_passe_oublie', controleur: _robot, surJeton: (j) => setState(() => _jeton = j)),
            const SizedBox(height: 16),
            ErreurMarque(_erreur),
            BoutonMarque(context.tr('Changer mon mot de passe', "Change my password"), onPressed: _envoyer, occupe: _occupe),
            const SizedBox(height: 14),
            Text(
              'Après 5 erreurs, rendez-vous dans votre agence avec votre pièce d’identité.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 12.5),
            ),
          ],
        ),
      ),
    ],
  );
}
