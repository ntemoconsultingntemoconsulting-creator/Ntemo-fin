import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../data/repository.dart';

/// Connexion et création de compte (e-mail + mot de passe Firebase).
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  bool _register = false;
  bool _busy = false;
  String _operator = mobileOperators.first;

  final _firstName = TextEditingController();
  final _lastName = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _pin = TextEditingController();

  @override
  void dispose() {
    for (final c in [_firstName, _lastName, _phone, _email, _password, _pin]) {
      c.dispose();
    }
    super.dispose();
  }

  String _authError(FirebaseAuthException e) => switch (e.code) {
        'invalid-email' => 'Adresse e-mail invalide.',
        'user-disabled' => 'Ce compte a été désactivé.',
        'user-not-found' || 'wrong-password' || 'invalid-credential' =>
          'E-mail ou mot de passe incorrect.',
        'email-already-in-use' => 'Un compte existe déjà avec cet e-mail.',
        'weak-password' => 'Mot de passe trop faible (6 caractères minimum).',
        'too-many-requests' => 'Trop de tentatives. Réessayez plus tard.',
        'network-request-failed' => 'Pas de connexion internet.',
        'operation-not-allowed' =>
          'La connexion par e-mail n’est pas activée dans la console Firebase.',
        _ => e.message ?? 'Erreur d’authentification.',
      };

  Future<void> _submit() async {
    final email = _email.text.trim();
    final password = _password.text;
    if (email.isEmpty || password.isEmpty) {
      showSnack(context, 'Renseignez votre e-mail et votre mot de passe.');
      return;
    }
    if (_register) {
      final phone = _phone.text.replaceAll(RegExp(r'\D'), '');
      if (_firstName.text.trim().isEmpty || _lastName.text.trim().isEmpty) {
        showSnack(context, 'Renseignez votre prénom et votre nom.');
        return;
      }
      if (phone.length < 8) {
        showSnack(context, 'Numéro de téléphone invalide.');
        return;
      }
      if (_pin.text.length != 4) {
        showSnack(context, 'Le code PIN doit contenir 4 chiffres.');
        return;
      }
    }

    setState(() => _busy = true);
    final auth = FirebaseAuth.instance;
    try {
      if (_register) {
        final cred = await auth.createUserWithEmailAndPassword(email: email, password: password);
        final first = _firstName.text.trim();
        final last = _lastName.text.trim();
        await cred.user?.updateDisplayName('$first $last');
        await Repo.instance.createProfile(
          firstName: first,
          lastName: last,
          phone: _phone.text.replaceAll(RegExp(r'\D'), ''),
          operator: _operator,
          email: email,
          pin: _pin.text,
        );
      } else {
        await auth.signInWithEmailAndPassword(email: email, password: password);
      }
    } on FirebaseAuthException catch (e) {
      if (mounted) showSnack(context, _authError(e), color: AppColors.red);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resetPassword() async {
    final email = _email.text.trim();
    if (email.isEmpty) {
      showSnack(context, 'Saisissez d’abord votre adresse e-mail.');
      return;
    }
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
      if (mounted) {
        showSnack(context, 'E-mail de réinitialisation envoyé à $email.', color: AppColors.green);
      }
    } on FirebaseAuthException catch (e) {
      if (mounted) showSnack(context, _authError(e), color: AppColors.red);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(24, 32, 24, 32),
            children: [
              Center(
                child: Container(
                  width: 96, height: 96,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                    border: Border.all(color: AppColors.green, width: 1.5),
                  ),
                  child: ClipOval(
                    child: Transform.scale(
                      scale: 1.7,
                      child: Image.asset('assets/images/logo.jpeg', fit: BoxFit.cover),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              const Center(
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: 'NTEMO ', style: TextStyle(color: AppColors.navy)),
                  TextSpan(text: 'Fin', style: TextStyle(color: AppColors.green)),
                ]), style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(height: 4),
              const Center(
                child: Text('ÉPARGNEZ · PROTÉGEZ · RÉALISEZ', style: TextStyle(
                  fontSize: 12, letterSpacing: 1.2, fontWeight: FontWeight.w600,
                  color: AppColors.muted,
                )),
              ),
              const SizedBox(height: 28),
              ChoiceRow(
                options: const ['login', 'register'],
                value: _register ? 'register' : 'login',
                labelOf: (o) => o == 'login' ? 'Connexion' : 'Créer un compte',
                onChanged: (o) => setState(() => _register = o == 'register'),
              ),
              const SizedBox(height: 24),
              if (_register) ...[
                Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    formLabel('Prénom'),
                    FormInput(_firstName, 'Prénom'),
                  ])),
                  const SizedBox(width: 12),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    formLabel('Nom'),
                    FormInput(_lastName, 'Nom'),
                  ])),
                ]),
                const SizedBox(height: 16),
                formLabel('Numéro Mobile Money'),
                FormInput(_phone, '06 123 45 67',
                  type: TextInputType.phone,
                  formatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d +]'))]),
                const SizedBox(height: 12),
                ChoiceRow(
                  options: mobileOperators,
                  value: _operator,
                  onChanged: (o) => setState(() => _operator = o),
                ),
                const SizedBox(height: 16),
              ],
              formLabel('Adresse e-mail'),
              FormInput(_email, 'vous@exemple.com', type: TextInputType.emailAddress),
              const SizedBox(height: 16),
              formLabel('Mot de passe'),
              FormInput(_password, '••••••••', obscure: true),
              if (_register) ...[
                const SizedBox(height: 16),
                formLabel('Code PIN de validation (4 chiffres)'),
                FormInput(_pin, '••••',
                  type: TextInputType.number,
                  obscure: true,
                  maxLength: 4,
                  formatters: [FilteringTextInputFormatter.digitsOnly]),
              ],
              const SizedBox(height: 24),
              PrimaryButton(
                label: _register ? 'Créer mon compte' : 'Se connecter',
                busy: _busy,
                onPressed: _submit,
              ),
              if (!_register)
                TextButton(
                  onPressed: _busy ? null : _resetPassword,
                  child: const Text('Mot de passe oublié ?', style: TextStyle(
                    color: AppColors.navy, fontWeight: FontWeight.w600,
                  )),
                ),
            ],
          ),
        ),
      );
}
