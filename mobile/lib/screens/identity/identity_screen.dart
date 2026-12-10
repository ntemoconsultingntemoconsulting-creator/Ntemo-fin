import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

class IdentityScreen extends StatefulWidget {
  const IdentityScreen({super.key});

  @override
  State<IdentityScreen> createState() => _IdentityScreenState();
}

class _IdentityScreenState extends State<IdentityScreen> {
  static const _steps = ['Téléphone', 'Identité', 'Pièce', 'Selfie', 'Validation\nEMF'];

  /// Document en cours d'envoi (recto, verso, selfie).
  String? _uploading;
  bool _busy = false;

  /// Prend une photo (ou en choisit une si la caméra est indisponible) et l'envoie.
  Future<void> _capture(String key, {bool selfie = false}) async {
    final picker = ImagePicker();
    XFile? file;
    try {
      file = await picker.pickImage(
        source: ImageSource.camera,
        preferredCameraDevice: selfie ? CameraDevice.front : CameraDevice.rear,
        maxWidth: 1600,
        imageQuality: 80,
      );
    } catch (_) {
      file = await picker.pickImage(
        source: ImageSource.gallery, maxWidth: 1600, imageQuality: 80);
    }
    if (file == null || !mounted) return;
    setState(() => _uploading = key);
    try {
      await Repo.instance.uploadKycDoc(key, file);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    } finally {
      if (mounted) setState(() => _uploading = null);
    }
  }

  Future<void> _continue(AppUser user) async {
    final step = user.kycStep;
    int next;
    switch (step) {
      case 2:
        if (!user.kycDocs.contains('recto') || !user.kycDocs.contains('verso')) {
          showSnack(context, 'Ajoutez le recto et le verso de votre pièce.');
          return;
        }
        next = 3;
      case 3:
        if (!user.kycDocs.contains('selfie')) {
          showSnack(context, 'Prenez un selfie pour continuer.');
          return;
        }
        next = 4;
      default:
        Navigator.of(context).maybePop();
        return;
    }
    setState(() => _busy = true);
    try {
      await Repo.instance.setKycStep(next);
      if (next == 4 && mounted) {
        showSnack(context, 'Documents transmis pour validation.', color: AppColors.green);
      }
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = Session.userOf(context);
    final config = Session.configOf(context);
    // Compte validé par l'EMF : toutes les étapes sont terminées.
    final current = user.kycLevel >= 2 ? _steps.length : user.kycStep.clamp(0, 4);
    return Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: Column(children: [
            const ScreenHeader(title: 'Vérification d’identité'),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 22, 20, 28),
                children: [
                  _stepper(current),
                  const SizedBox(height: 24),
                  _stepCard(user, current, config.emfName),
                  const SizedBox(height: 28),
                  const Text('Vos plafonds selon le niveau de vérification', style: TextStyle(
                    fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
                  )),
                  const SizedBox(height: 16),
                  _level('Niveau 1 · numéro vérifié', '${fcfa(config.levelLimits[0])} / jour',
                    'Participer aux tontines et cotisations, petit solde',
                    highlighted: user.kycLevel == 1),
                  const SizedBox(height: 14),
                  _level('Niveau 2 · pièce et selfie', '${fcfa(config.levelLimits[1])} / jour',
                    'Coffres, retraits, création de tontines', highlighted: user.kycLevel == 2),
                  const SizedBox(height: 14),
                  _level('Niveau 3 · vérification renforcée', '${fcfa(config.levelLimits[2])} / jour',
                    'Montants élevés, communautés, crédit', highlighted: user.kycLevel >= 3),
                  const SizedBox(height: 20),
                  PrimaryButton(
                    label: current >= 4 ? 'Terminer' : 'Continuer',
                    busy: _busy || _uploading != null,
                    onPressed: () => _continue(user),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Vos documents sont chiffrés et transmis uniquement à ${config.emfName} '
                    'pour l’ouverture de votre compte d’épargne.',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 14, color: AppColors.muted, height: 1.5),
                  ),
                ],
              ),
            ),
          ]),
        ),
      );
  }

  // ---------- Étapes 1 → 5 ----------
  Widget _stepper(int current) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (var i = 0; i < _steps.length; i++)
          Expanded(
            child: Column(children: [
              _stepBubble(i, current),
              const SizedBox(height: 8),
              Text(_steps[i], textAlign: TextAlign.center, style: const TextStyle(
                fontSize: 14, color: AppColors.navy, height: 1.4,
              )),
            ]),
          ),
      ]);

  Widget _stepBubble(int i, int step) {
    final done = i < step;
    final current = i == step;
    final fill = done ? AppColors.green : current ? AppColors.blue : Colors.white;
    return Container(
      width: 48, height: 48,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: fill,
        shape: BoxShape.circle,
        border: done || current
            ? null
            : Border.all(color: const Color(0xFFB8C2D3), width: 2),
      ),
      child: Text('${i + 1}', style: TextStyle(
        fontSize: 16, fontWeight: FontWeight.w700,
        color: done || current ? Colors.white : AppColors.muted,
      )),
    );
  }

  // ---------- Carte de l'étape en cours ----------
  Widget _stepCard(AppUser user, int current, String emfName) {
    late final String title;
    late final String subtitle;
    late final List<Widget> boxes;

    final docs = user.kycDocs;
    switch (current) {
      case 2:
        title = 'Photographiez votre pièce d’identité';
        subtitle = 'Carte nationale d’identité, passeport ou carte de séjour, recto et verso.';
        boxes = [
          _uploadBox('recto', docs.contains('recto'), 'Recto ajouté', 'Photographier le recto',
            () => _capture('recto')),
          const SizedBox(width: 16),
          _uploadBox('verso', docs.contains('verso'), 'Verso ajouté', 'Photographier le verso',
            () => _capture('verso')),
        ];
      case 3:
        title = 'Prenez un selfie';
        subtitle = 'Visage bien éclairé, sans lunettes ni chapeau.';
        boxes = [
          _uploadBox('selfie', docs.contains('selfie'), 'Selfie ajouté', 'Prendre un selfie',
            () => _capture('selfie', selfie: true), icon: Icons.face_outlined),
        ];
      case 4:
        title = 'Validation par $emfName';
        subtitle = user.kycStatus == 'rejected'
            ? 'Vos documents ont été refusés. Contactez le support pour reprendre la vérification.'
            : 'Vos documents ont été transmis. Vous serez notifié dès que '
              'votre compte passera au niveau 2.';
        boxes = [];
      default:
        title = 'Identité vérifiée';
        subtitle = 'Votre compte est au niveau ${user.kycLevel}. Merci !';
        boxes = [];
    }

    return Container(
      padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
      decoration: BoxDecoration(
        color: Colors.white, borderRadius: BorderRadius.circular(22),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, style: const TextStyle(
          fontSize: 19, fontWeight: FontWeight.w700, color: AppColors.navy,
        )),
        const SizedBox(height: 6),
        Text(subtitle, style: const TextStyle(
          fontSize: 15, color: AppColors.muted, height: 1.5,
        )),
        if (boxes.isNotEmpty) ...[
          const SizedBox(height: 20),
          Row(children: boxes),
        ],
      ]),
    );
  }

  Widget _uploadBox(String key, bool done, String doneLabel, String todoLabel, VoidCallback onTap,
      {IconData icon = Icons.photo_camera_outlined}) {
    final color = done ? AppColors.green : AppColors.blue;
    final uploading = _uploading == key;
    return Expanded(
      child: GestureDetector(
        // Un document déjà envoyé peut être repris en touchant à nouveau la case.
        onTap: _uploading != null ? null : onTap,
        child: CustomPaint(
          painter: _DashedBorderPainter(color: color, radius: 16),
          child: Container(
            height: 160,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: done ? AppColors.greenSoft : Colors.white,
              borderRadius: BorderRadius.circular(16),
            ),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              if (uploading)
                const SizedBox(width: 32, height: 32,
                  child: CircularProgressIndicator(color: AppColors.blue, strokeWidth: 3))
              else
                Icon(done ? Icons.check_rounded : icon, color: color, size: 32),
              const SizedBox(height: 14),
              Text(uploading ? 'Envoi…' : (done ? doneLabel : todoLabel), textAlign: TextAlign.center,
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: color)),
            ]),
          ),
        ),
      ),
    );
  }

  // ---------- Niveaux de plafond ----------
  Widget _level(String title, String limit, String subtitle, {bool highlighted = false}) =>
      Container(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: highlighted ? AppColors.blue : const Color(0xFFD5DCE8),
            width: highlighted ? 2.5 : 1,
          ),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: Text(title, style: const TextStyle(
                fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
              )),
            ),
            Text(limit, style: const TextStyle(
              fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.blue,
              letterSpacing: .5,
            )),
          ]),
          const SizedBox(height: 4),
          Text(subtitle, style: const TextStyle(fontSize: 15, color: AppColors.muted)),
        ]),
      );
}

/// Bordure en pointillés arrondie (Flutter n'en propose pas nativement).
class _DashedBorderPainter extends CustomPainter {
  final Color color;
  final double radius;
  const _DashedBorderPainter({required this.color, required this.radius});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.6
      ..style = PaintingStyle.stroke;
    final path = Path()
      ..addRRect(RRect.fromRectAndRadius(
        Offset.zero & size, Radius.circular(radius)));
    const dash = 6.0, gap = 4.0;
    for (final metric in path.computeMetrics()) {
      var distance = 0.0;
      while (distance < metric.length) {
        canvas.drawPath(metric.extractPath(distance, distance + dash), paint);
        distance += dash + gap;
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorderPainter old) =>
      old.color != color || old.radius != radius;
}
