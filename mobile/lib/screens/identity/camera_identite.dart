import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show PathMetric;

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';

/// Photo prise par la caméra intégrée : nom de fichier (son extension donne le format) et octets.
typedef PhotoIdentite = ({String nom, Uint8List octets});

/// Ce que montre la caméra intégrée : le visage (caméra avant, prise automatique) ou la pièce (caméra arrière).
enum SujetPhoto { selfie, piece }

/// Position du visage, d'après la détection : guide affiché au client avant la prise automatique.
enum EtatVisage { aucun, plusieurs, horsCadre, tropLoin, tropPres, deTravers, yeuxFermes, bon }

/// Message de guidage pour chaque position du visage.
String consigneVisage(EtatVisage e) => switch (e) {
  EtatVisage.aucun => 'Placez votre visage dans l’ovale',
  EtatVisage.plusieurs => 'Une seule personne à l’écran',
  EtatVisage.horsCadre => 'Centrez votre visage dans l’ovale',
  EtatVisage.tropLoin => 'Approchez-vous un peu',
  EtatVisage.tropPres => 'Éloignez-vous un peu',
  EtatVisage.deTravers => 'Regardez droit vers l’écran',
  EtatVisage.yeuxFermes => 'Gardez les yeux ouverts',
  EtatVisage.bon => 'Ne bougez plus…',
};

/// Évalue un visage détecté, en proportions de l'image redressée (0 à 1) :
/// [centreX], [centreY] et [largeur] du visage ; angles de la tête en degrés ; probabilité des yeux ouverts.
EtatVisage evaluerVisage({
  required int nombre,
  double centreX = .5,
  double centreY = .45,
  double largeur = .5,
  double? lacet,
  double? roulis,
  double? oeilGauche,
  double? oeilDroit,
}) {
  if (nombre == 0) return EtatVisage.aucun;
  if (nombre > 1) return EtatVisage.plusieurs;
  if ((centreX - .5).abs() > .14 || centreY < .25 || centreY > .62) return EtatVisage.horsCadre;
  if (largeur < .32) return EtatVisage.tropLoin;
  if (largeur > .82) return EtatVisage.tropPres;
  if ((lacet ?? 0).abs() > 14 || (roulis ?? 0).abs() > 14) return EtatVisage.deTravers;
  if ((oeilGauche != null && oeilGauche < .35) || (oeilDroit != null && oeilDroit < .35)) return EtatVisage.yeuxFermes;
  return EtatVisage.bon;
}

/// Nombre d'images de suite où le visage est bien placé avant la prise automatique (environ une seconde).
const imagesStables = 8;

/// Caméra intégrée à l'application, pour la vérification d'identité.
/// - Selfie : caméra avant, ovale pour le visage ; la photo se prend seule quand le visage est bien
///   placé et immobile (détection sur le téléphone, rien n'est envoyé avant que le client ne valide).
/// - Pièce : caméra arrière, cadre au format carte ; le client appuie sur le déclencheur.
/// Le bouton du déclencheur reste toujours disponible. Renvoie la photo validée, ou null.
class CameraIdentite extends StatefulWidget {
  final SujetPhoto sujet;
  final String titre;
  const CameraIdentite({super.key, required this.sujet, required this.titre});

  /// Ouvre la caméra intégrée en plein écran.
  static Future<PhotoIdentite?> ouvrir(BuildContext context, {required SujetPhoto sujet, required String titre}) =>
      Navigator.of(context).push<PhotoIdentite>(
        MaterialPageRoute(fullscreenDialog: true, builder: (_) => CameraIdentite(sujet: sujet, titre: titre)),
      );

  @override
  State<CameraIdentite> createState() => _CameraIdentiteState();
}

class _CameraIdentiteState extends State<CameraIdentite> with WidgetsBindingObserver {
  CameraController? _controleur;
  CameraDescription? _camera;
  FaceDetector? _detecteur;
  String? _erreur;
  bool _analyse = false;
  bool _prise = false;
  int _stables = 0;
  EtatVisage _visage = EtatVisage.aucun;
  PhotoIdentite? _apercu;

  bool get _selfie => widget.sujet == SujetPhoto.selfie;

  /// Prise automatique : selfie, sur Android ou iOS (la détection du visage n'existe pas sur le web).
  bool get _automatique =>
      _selfie && !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (_automatique) {
      _detecteur = FaceDetector(
        options: FaceDetectorOptions(enableClassification: true, performanceMode: FaceDetectorMode.fast, minFaceSize: .2),
      );
    }
    _demarrer();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _arreter();
    _detecteur?.close();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState etat) {
    // La caméra est rendue au système quand l'application passe en arrière-plan, reprise au retour.
    if (etat == AppLifecycleState.inactive || etat == AppLifecycleState.paused) {
      _arreter();
    } else if (etat == AppLifecycleState.resumed && _controleur == null && _apercu == null) {
      _demarrer();
    }
  }

  Future<void> _demarrer() async {
    setState(() {
      _erreur = null;
      _stables = 0;
      _visage = EtatVisage.aucun;
    });
    try {
      // Une caméra qui ne répond pas est signalée au lieu de laisser un écran noir.
      final cameras = await availableCameras().timeout(const Duration(seconds: 10));
      if (cameras.isEmpty) throw CameraException('NoCamera', null);
      final voulue = _selfie ? CameraLensDirection.front : CameraLensDirection.back;
      final camera = cameras.firstWhere((c) => c.lensDirection == voulue, orElse: () => cameras.first);
      final c = CameraController(
        camera,
        ResolutionPreset.high,
        enableAudio: false,
        imageFormatGroup: kIsWeb
            ? null
            : defaultTargetPlatform == TargetPlatform.iOS
                ? ImageFormatGroup.bgra8888
                : ImageFormatGroup.nv21,
      );
      await c.initialize().timeout(const Duration(seconds: 10));
      if (!mounted) {
        await c.dispose();
        return;
      }
      _camera = camera;
      setState(() => _controleur = c);
      if (_automatique) await c.startImageStream(_analyser);
    } on CameraException catch (e) {
      if (!mounted) return;
      setState(() => _erreur = e.code.contains('Access') || e.code.contains('ermission')
          ? 'L’accès à la caméra est refusé. Autorisez-le dans les réglages du téléphone, puis réessayez.'
          : 'La caméra n’a pas pu démarrer. Réessayez.');
    } catch (_) {
      if (mounted) setState(() => _erreur = 'La caméra n’a pas pu démarrer. Réessayez.');
    }
  }

  Future<void> _arreter() async {
    final c = _controleur;
    _controleur = null;
    if (c == null) return;
    if (mounted) setState(() {});
    try {
      if (c.value.isStreamingImages) await c.stopImageStream();
    } catch (_) {}
    await c.dispose();
  }

  // ---------- Détection du visage ----------

  static const _orientations = {
    DeviceOrientation.portraitUp: 0,
    DeviceOrientation.landscapeLeft: 90,
    DeviceOrientation.portraitDown: 180,
    DeviceOrientation.landscapeRight: 270,
  };

  InputImage? _imageDetection(CameraImage image) {
    final camera = _camera;
    final c = _controleur;
    if (camera == null || c == null) return null;
    final capteur = camera.sensorOrientation;
    InputImageRotation? rotation;
    if (defaultTargetPlatform == TargetPlatform.iOS) {
      rotation = InputImageRotationValue.fromRawValue(capteur);
    } else {
      final appareil = _orientations[c.value.deviceOrientation] ?? 0;
      final r = camera.lensDirection == CameraLensDirection.front ? (capteur + appareil) % 360 : (capteur - appareil + 360) % 360;
      rotation = InputImageRotationValue.fromRawValue(r);
    }
    final format = InputImageFormatValue.fromRawValue(image.format.raw);
    if (rotation == null || format == null || image.planes.length != 1) return null;
    final plan = image.planes.first;
    return InputImage.fromBytes(
      bytes: plan.bytes,
      metadata: InputImageMetadata(
        size: Size(image.width.toDouble(), image.height.toDouble()),
        rotation: rotation,
        format: format,
        bytesPerRow: plan.bytesPerRow,
      ),
    );
  }

  Future<void> _analyser(CameraImage image) async {
    final detecteur = _detecteur;
    if (_analyse || _prise || detecteur == null || !mounted) return;
    _analyse = true;
    try {
      final entree = _imageDetection(image);
      if (entree == null) return;
      final visages = await detecteur.processImage(entree);
      // Dimensions de l'image redressée (le capteur est en paysage, le téléphone en portrait).
      final redressee = entree.metadata!.rotation == InputImageRotation.rotation90deg ||
          entree.metadata!.rotation == InputImageRotation.rotation270deg;
      final largeurImage = redressee ? image.height.toDouble() : image.width.toDouble();
      final hauteurImage = redressee ? image.width.toDouble() : image.height.toDouble();
      final v = visages.length == 1 ? visages.first : null;
      final etat = evaluerVisage(
        nombre: visages.length,
        centreX: v == null ? .5 : v.boundingBox.center.dx / largeurImage,
        centreY: v == null ? .45 : v.boundingBox.center.dy / hauteurImage,
        largeur: v == null ? .5 : v.boundingBox.width / largeurImage,
        lacet: v?.headEulerAngleY,
        roulis: v?.headEulerAngleZ,
        oeilGauche: v?.leftEyeOpenProbability,
        oeilDroit: v?.rightEyeOpenProbability,
      );
      if (!mounted) return;
      final stables = etat == EtatVisage.bon ? _stables + 1 : 0;
      setState(() {
        _visage = etat;
        _stables = math.min(stables, imagesStables);
      });
      if (stables >= imagesStables) {
        unawaited(HapticFeedback.mediumImpact());
        await _prendre();
      }
    } catch (_) {
      // Une image illisible est ignorée : la suivante arrive aussitôt.
    } finally {
      _analyse = false;
    }
  }

  // ---------- Prise et aperçu ----------

  Future<void> _prendre() async {
    final c = _controleur;
    if (c == null || _prise || !c.value.isInitialized) return;
    _prise = true;
    try {
      if (c.value.isStreamingImages) await c.stopImageStream();
      final x = await c.takePicture();
      final octets = await x.readAsBytes();
      final nom = x.name.contains('.') ? x.name : '${x.name}.jpg';
      await _arreter();
      if (mounted) setState(() => _apercu = (nom: nom, octets: octets));
    } catch (_) {
      if (mounted) setState(() => _erreur = 'La photo n’a pas pu être prise. Réessayez.');
    } finally {
      _prise = false;
    }
  }

  void _reprendre() {
    setState(() => _apercu = null);
    _demarrer();
  }

  // ---------- Affichage ----------

  @override
  Widget build(BuildContext context) => AnnotatedRegion<SystemUiOverlayStyle>(
    value: SystemUiOverlayStyle.light,
    child: Scaffold(
      backgroundColor: Colors.black,
      body: _apercu != null
          ? _ecranApercu(_apercu!)
          : _erreur != null
              ? _ecranErreur(_erreur!)
              : _ecranCamera(),
    ),
  );

  Widget _barreHaut() => SafeArea(
    bottom: false,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(8, 8, 16, 0),
      child: Row(
        children: [
          IconButton(
            tooltip: 'Fermer',
            onPressed: () => Navigator.of(context).pop(),
            icon: const Icon(AppIcones.fermer, color: Colors.white),
          ),
          Expanded(
            child: Text(widget.titre, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
          ),
        ],
      ),
    ),
  );

  Widget _ecranCamera() {
    final c = _controleur;
    final pret = c != null && c.value.isInitialized;
    final bon = _visage == EtatVisage.bon;
    final consigne = !_selfie
        ? 'Placez la pièce dans le cadre, bien à plat et lisible'
        : _automatique
            ? consigneVisage(_visage)
            : 'Placez votre visage dans l’ovale, puis appuyez';
    return Stack(
      fit: StackFit.expand,
      children: [
        if (pret) _apercuCamera(c),
        if (!pret) const Center(child: CircularProgressIndicator(color: Colors.white)),
        IgnorePointer(
          child: TweenAnimationBuilder<double>(
            tween: Tween(end: _automatique ? _stables / imagesStables : 0),
            duration: const Duration(milliseconds: 180),
            builder: (_, progression, _) => CustomPaint(
              painter: _CadrePhoto(selfie: _selfie, progression: progression, couleur: bon ? const Color(0xFF3DDC84) : Colors.white),
            ),
          ),
        ),
        Positioned(top: 0, left: 0, right: 0, child: _barreHaut()),
        Positioned(
          left: 24,
          right: 24,
          bottom: 0,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.only(bottom: 28),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Semantics(
                    liveRegion: true,
                    child: AnimatedSwitcher(
                      duration: const Duration(milliseconds: 200),
                      child: Container(
                        key: ValueKey(consigne),
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                        decoration: BoxDecoration(
                          color: bon ? const Color(0xFF16834A) : Colors.black.withValues(alpha: .55),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(consigne, textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w600)),
                      ),
                    ),
                  ),
                  if (_automatique) ...[
                    const SizedBox(height: 8),
                    Text('La photo se prend toute seule. Vous pouvez aussi appuyer.',
                        textAlign: TextAlign.center, style: TextStyle(color: Colors.white.withValues(alpha: .75), fontSize: 12.5)),
                  ],
                  const SizedBox(height: 20),
                  _Declencheur(onTap: pret && !_prise ? _prendre : null),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  /// Aperçu de la caméra en plein écran (recadré, sans déformation).
  Widget _apercuCamera(CameraController c) => LayoutBuilder(
    builder: (context, contraintes) {
      final ecran = contraintes.biggest;
      var echelle = ecran.aspectRatio * c.value.aspectRatio;
      if (echelle < 1) echelle = 1 / echelle;
      return ClipRect(child: Transform.scale(scale: echelle, child: Center(child: CameraPreview(c))));
    },
  );

  Widget _ecranApercu(PhotoIdentite photo) => Column(
    children: [
      _barreHaut(),
      Expanded(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Center(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Image.memory(photo.octets, fit: BoxFit.contain, semanticLabel: 'Photo prise'),
            ),
          ),
        ),
      ),
      SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(
            children: [
              Text(
                _selfie ? 'Votre visage est-il net et bien éclairé ?' : 'Le texte de la pièce est-il lisible ?',
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white54),
                        minimumSize: const Size.fromHeight(54),
                        shape: const StadiumBorder(),
                      ),
                      onPressed: _reprendre,
                      icon: const Icon(AppIcones.actualiser, size: 20),
                      label: const Text('Reprendre', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: Colors.white,
                        foregroundColor: AppColors.navy,
                        minimumSize: const Size.fromHeight(54),
                        shape: const StadiumBorder(),
                      ),
                      onPressed: () => Navigator.of(context).pop(photo),
                      icon: const Icon(AppIcones.succes, size: 20),
                      label: const Text('Utiliser', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    ],
  );

  Widget _ecranErreur(String message) => Column(
    children: [
      _barreHaut(),
      Expanded(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(AppIcones.camera, color: Colors.white70, size: 48),
              const SizedBox(height: 16),
              Text(message, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 15, height: 1.4)),
              const SizedBox(height: 24),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: AppColors.navy, shape: const StadiumBorder()),
                onPressed: _demarrer,
                icon: const Icon(AppIcones.actualiser, size: 20),
                label: const Text('Réessayer', style: TextStyle(fontWeight: FontWeight.w700)),
              ),
            ],
          ),
        ),
      ),
    ],
  );
}

/// Déclencheur rond, blanc, comme un appareil photo.
class _Declencheur extends StatelessWidget {
  final VoidCallback? onTap;
  const _Declencheur({required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: 'Prendre la photo',
    onTap: onTap,
    excludeSemantics: true,
    child: GestureDetector(
      onTap: onTap,
      child: AnimatedOpacity(
        duration: const Duration(milliseconds: 150),
        opacity: onTap == null ? .4 : 1,
        child: Container(
          width: 76,
          height: 76,
          padding: const EdgeInsets.all(5),
          decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 4)),
          child: const DecoratedBox(decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle)),
        ),
      ),
    ),
  );
}

/// Voile sombre percé d'un ovale (visage) ou d'un cadre de carte (pièce), avec la progression
/// de la prise automatique tracée sur le contour.
class _CadrePhoto extends CustomPainter {
  final bool selfie;
  final double progression;
  final Color couleur;
  const _CadrePhoto({required this.selfie, required this.progression, required this.couleur});

  /// Emplacement du cadre : partagé avec les consignes (centre un peu au-dessus du milieu).
  static Rect cadre(Size s, {required bool selfie}) {
    if (selfie) {
      final l = s.width * .72;
      final h = math.min(l * 1.32, s.height * .52);
      return Rect.fromCenter(center: Offset(s.width / 2, s.height * .43), width: l, height: h);
    }
    final l = s.width * .88;
    return Rect.fromCenter(center: Offset(s.width / 2, s.height * .44), width: l, height: l / 1.586);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final r = cadre(size, selfie: selfie);
    final trou = selfie ? (Path()..addOval(r)) : (Path()..addRRect(RRect.fromRectAndRadius(r, const Radius.circular(18))));
    final voile = Path.combine(PathOperation.difference, Path()..addRect(Offset.zero & size), trou);
    canvas.drawPath(voile, Paint()..color = Colors.black.withValues(alpha: .58));
    canvas.drawPath(
      trou,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..color = couleur.withValues(alpha: .9),
    );
    if (progression > 0) {
      final PathMetric contour = trou.computeMetrics().first;
      canvas.drawPath(
        contour.extractPath(0, contour.length * progression.clamp(0, 1)),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 6
          ..strokeCap = StrokeCap.round
          ..color = const Color(0xFF3DDC84),
      );
    }
  }

  @override
  bool shouldRepaint(_CadrePhoto old) => old.progression != progression || old.couleur != couleur || old.selfie != selfie;
}
