import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../app_theme.dart';
import '../format.dart';

// ---------- Saisie d'un code PIN à 4 chiffres ----------
class PinDialog extends StatefulWidget {
  final String title;
  final String? message;
  const PinDialog({super.key, this.title = 'Code PIN', this.message});

  @override
  State<PinDialog> createState() => _PinDialogState();
}

class _PinDialogState extends State<PinDialog> {
  final _ctrl = TextEditingController();

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(widget.title, style: const TextStyle(
          color: AppColors.navy, fontWeight: FontWeight.w800,
        )),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          if (widget.message != null) ...[
            Text(widget.message!, style: const TextStyle(color: AppColors.muted)),
            const SizedBox(height: 8),
          ],
          TextField(
            controller: _ctrl,
            autofocus: true,
            obscureText: true,
            maxLength: 4,
            keyboardType: TextInputType.number,
            textAlign: TextAlign.center,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            style: const TextStyle(fontSize: 28, letterSpacing: 16),
            decoration: const InputDecoration(counterText: '', hintText: '••••'),
            onChanged: (_) => setState(() {}),
            onSubmitted: (_) {
              if (_ctrl.text.length == 4) Navigator.pop(context, _ctrl.text);
            },
          ),
        ]),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Annuler'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.green),
            onPressed: _ctrl.text.length == 4 ? () => Navigator.pop(context, _ctrl.text) : null,
            child: const Text('Valider'),
          ),
        ],
      );
}

Future<String?> askPin(BuildContext context, {String title = 'Code PIN', String? message}) =>
    showDialog<String>(
      context: context,
      builder: (_) => PinDialog(title: title, message: message),
    );

void _snack(BuildContext context, String text, {Color? color}) =>
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(text), backgroundColor: color));

/// Demande le code PIN et le vérifie. Retourne true si l'opération peut continuer.
/// Après [Repo.maxPinFailures] erreurs, la validation est bloquée temporairement.
Future<bool> verifyPin(BuildContext context, AppUser user) async {
  final repo = Repo.instance;
  final lockedUntil = user.pinLockedUntil;
  if (lockedUntil != null && lockedUntil.isAfter(DateTime.now())) {
    _snack(context, 'Trop de codes erronés. Réessayez après ${hhmm(lockedUntil)}.',
        color: AppColors.red);
    return false;
  }
  if (!user.hasPin) {
    final created = await createPin(context);
    return created;
  }
  final pin = await askPin(context);
  if (pin == null || !context.mounted) return false;
  if (repo.pinMatches(user, pin)) {
    if (user.pinFailures > 0) await repo.resetPinFailures();
    return true;
  }
  await repo.registerPinFailure(user);
  if (!context.mounted) return false;
  final left = Repo.maxPinFailures - user.pinFailures - 1;
  _snack(
    context,
    left > 0
        ? 'Code PIN incorrect. $left essai${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}.'
        : 'Code PIN incorrect. Validation bloquée pendant '
            '${Repo.pinLockDuration.inMinutes} minutes.',
    color: AppColors.red,
  );
  return false;
}

/// Définit un nouveau code PIN (saisie + confirmation).
Future<bool> createPin(BuildContext context, {String title = 'Créer votre code PIN'}) async {
  final first = await askPin(context, title: title, message: 'Choisissez 4 chiffres.');
  if (first == null || !context.mounted) return false;
  final second = await askPin(context, title: 'Confirmez le code PIN');
  if (second == null || !context.mounted) return false;
  if (first != second) {
    _snack(context, 'Les deux codes ne correspondent pas.', color: AppColors.red);
    return false;
  }
  try {
    await Repo.instance.setPin(first);
    return true;
  } catch (e) {
    if (context.mounted) _snack(context, errorMessage(e), color: AppColors.red);
    return false;
  }
}
