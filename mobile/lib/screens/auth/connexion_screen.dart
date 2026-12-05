import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../services/environnement.dart';
import '../../services/regles.dart';

/// Connexion par numéro de téléphone et code reçu par SMS. C'est aussi l'inscription :
/// le premier passage crée le compte, la porte d'entrée enchaîne sur le formulaire.
class ConnexionScreen extends StatefulWidget {
  /// Venu de « Créer mon compte » : le texte annonce les étapes de l'ouverture du compte.
  final bool nouveauClient;
  /// Retour à la présentation ; absent, l'écran n'a pas de bouton retour.
  final VoidCallback? onRetour;
  const ConnexionScreen({super.key, this.nouveauClient = false, this.onRetour});
  @override
  State<ConnexionScreen> createState() => _ConnexionScreenState();
}

class _ConnexionScreenState extends State<ConnexionScreen> {
  final _numero = TextEditingController();
  final _code = TextEditingController();
  String? _e164;
  String? _verificationId;
  ConfirmationResult? _confirmationWeb;
  int? _jetonRenvoi;
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    _numero.dispose();
    _code.dispose();
    super.dispose();
  }

  bool get _codeEnvoye => _verificationId != null || _confirmationWeb != null;

  Future<void> _envoyerCode({bool renvoi = false}) async {
    final e164 = normaliserTelephone(_numero.text);
    if (e164 == null) {
      setState(() => _erreur = 'Numéro invalide. Exemple : 06 123 45 67.');
      return;
    }
    setState(() {
      _occupe = true;
      _erreur = null;
      _e164 = e164;
    });
    final auth = FirebaseAuth.instance;
    auth.setLanguageCode('fr');
    try {
      if (kIsWeb) {
        final r = await auth.signInWithPhoneNumber(e164);
        setState(() => _confirmationWeb = r);
      } else {
        await auth.verifyPhoneNumber(
          phoneNumber: e164,
          forceResendingToken: renvoi ? _jetonRenvoi : null,
          timeout: const Duration(seconds: 60),
          // Android lit parfois le SMS tout seul : la connexion se fait sans saisie.
          verificationCompleted: (cred) => auth.signInWithCredential(cred),
          verificationFailed: (e) => mounted ? setState(() => _erreur = _message(e)) : null,
          codeSent: (id, jeton) => mounted
              ? setState(() {
                  _verificationId = id;
                  _jetonRenvoi = jeton;
                })
              : null,
          codeAutoRetrievalTimeout: (_) {},
        );
      }
    } on FirebaseAuthException catch (e) {
      setState(() => _erreur = _message(e));
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _valider() async {
    final code = _code.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _erreur = 'Le code reçu par SMS compte 6 chiffres.');
      return;
    }
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      if (_confirmationWeb != null) {
        await _confirmationWeb!.confirm(code);
      } else {
        await FirebaseAuth.instance.signInWithCredential(
          PhoneAuthProvider.credential(verificationId: _verificationId!, smsCode: code),
        );
      }
      // La porte d'entrée prend le relais dès que la session est ouverte.
    } on FirebaseAuthException catch (e) {
      if (mounted) setState(() => _erreur = _message(e));
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  String _message(FirebaseAuthException e) => switch (e.code) {
        'invalid-verification-code' => 'Code incorrect. Vérifiez le SMS et réessayez.',
        'session-expired' || 'code-expired' => 'Code expiré. Demandez un nouveau code.',
        'too-many-requests' => 'Trop de tentatives. Réessayez dans quelques minutes.',
        'invalid-phone-number' => 'Numéro invalide. Exemple : 06 123 45 67.',
        'network-request-failed' => 'Pas de connexion Internet.',
        _ => 'Connexion impossible (${e.code}). Réessayez.',
      };

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: ListView(padding: EdgeInsets.fromLTRB(20, widget.onRetour == null ? 32 : 8, 20, 24), children: [
            if (widget.onRetour != null)
              Align(
                alignment: Alignment.centerLeft,
                child: IconButton(
                  tooltip: 'Retour',
                  onPressed: _occupe ? null : widget.onRetour,
                  icon: const Icon(Icons.arrow_back, color: AppColors.navy),
                ),
              ),
            const CircleAvatar(
              radius: 30,
              backgroundColor: Color(0xFFE5F5EC),
              child: Icon(Icons.savings_outlined, color: AppColors.green, size: 30),
            ),
            vGap(16),
            Text(widget.nouveauClient ? 'Créer mon compte' : 'Se connecter',
                style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: AppColors.navy)),
            Text(
                widget.nouveauClient
                    ? 'Étape 1 sur 3 : votre numéro. Ensuite viendront votre identité, puis la validation par votre établissement.'
                    : 'Entrez le numéro avec lequel vous avez ouvert votre compte.',
                style: const TextStyle(color: AppColors.muted, fontSize: 13)),
            if (modeEmulateurs) ...[
              vGap(10),
              appPill('MODE TEST · émulateurs ${hoteEmulateurs()}', color: const Color(0xFFB26A00)),
            ],
            vGap(28),
            if (!_codeEnvoye) ...[
              appTextField(
                'Votre numéro de téléphone',
                key: const Key('champ-telephone'),
                controller: _numero,
                hint: '06 123 45 67',
                type: TextInputType.phone,
              ),
              const Text('Vous recevrez un code par SMS. Votre numéro sert à vous identifier.',
                  style: TextStyle(color: AppColors.muted, fontSize: 11)),
              vGap(16),
              appErreur(_erreur),
              appButton(_occupe ? 'Envoi…' : 'Recevoir le code', onPressed: _occupe ? null : _envoyerCode),
            ] else ...[
              Text('Code envoyé au ${telephoneLisible(_e164!)}', style: const TextStyle(color: AppColors.navy, fontWeight: FontWeight.w700)),
              vGap(12),
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: TextField(
                  key: const Key('champ-code'),
                  controller: _code,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  maxLength: 6,
                  autofillHints: const [AutofillHints.oneTimeCode],
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 22, letterSpacing: 8, fontWeight: FontWeight.w700),
                  decoration: appInputDecoration('••••••'),
                ),
              ),
              appErreur(_erreur),
              appButton(_occupe ? 'Vérification…' : 'Valider', onPressed: _occupe ? null : _valider),
              vGap(8),
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                TextButton(
                  onPressed: _occupe
                      ? null
                      : () => setState(() {
                            _verificationId = null;
                            _confirmationWeb = null;
                            _code.clear();
                            _erreur = null;
                          }),
                  child: const Text('Changer de numéro'),
                ),
                TextButton(onPressed: _occupe ? null : () => _envoyerCode(renvoi: true), child: const Text('Renvoyer le code')),
              ]),
            ],
          ]),
        ),
      );
}
