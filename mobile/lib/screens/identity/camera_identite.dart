import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' show PathMetric;

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image/image.dart' as img;

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../services/controle_piece.dart';

/// Photo prise par la caméra intégrée : nom de fichier (son extension donne le format), octets et,
/// quand le téléphone a pu la lire, le résultat de ses contrôles (joint au dossier pour l'agent).
typedef PhotoIdentite = ({String nom, Uint8List octets, Map<String, Object>? controle});

/// Ce que montre la caméra intégrée : le visage (caméra avant), la pièce d'identité ou un autre
/// document, comme un justificatif de domicile (caméra arrière, sans lecture automatique).
enum SujetPhoto { selfie, piece, document }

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

/// Évalue un visage détecté, en proportions de l'ovale affiché (0 à 1, quelle que soit la taille de
/// l'écran) : [centreX], [centreY] et [largeur] du visage ; angles de la tête en degrés ;
/// probabilité des yeux ouverts.
EtatVisage evaluerVisage({
  required int nombre,
  double centreX = .5,
  double centreY = .5,
  double largeur = .7,
  double? lacet,
  double? roulis,
  double? oeilGauche,
  double? oeilDroit,
}) {
  if (nombre == 0) return EtatVisage.aucun;
  if (nombre > 1) return EtatVisage.plusieurs;
  if ((centreX - .5).abs() > .16 || (centreY - .5).abs() > .18) return EtatVisage.horsCadre;
  if (largeur < .45) return EtatVisage.tropLoin;
  if (largeur > 1.02) return EtatVisage.tropPres;
  if ((lacet ?? 0).abs() > 14 || (roulis ?? 0).abs() > 14) return EtatVisage.deTravers;
  if ((oeilGauche != null && oeilGauche < .35) || (oeilDroit != null && oeilDroit < .35)) return EtatVisage.yeuxFermes;
  return EtatVisage.bon;
}

/// Nombre d'images de suite où le visage est bien placé avant la prise automatique (environ une seconde).
const imagesStables = 8;

/// Analyses de suite où la pièce est reconnue, dans le cadre et immobile, avant sa prise automatique.
const analysesPieceStables = 3;

/// Essais après lesquels une photo que le téléphone ne reconnaît pas peut quand même être envoyée
/// (pièce abîmée, reflet tenace…) : l'agent de l'EMF la regarde, avec la mention « non reconnue ».
const essaisAvantForcer = 3;

/// Caméra intégrée à l'application, pour la vérification d'identité. L'écran reste en portrait
/// pendant la prise, et le cadre affiché est exactement la zone gardée sur la photo.
/// - Selfie : caméra avant, ovale pour le visage. Le client cligne des yeux (preuve qu'une
///   personne est devant la caméra, pas une photo), puis la photo se prend seule.
/// - Pièce : caméra arrière, cadre au format carte. Le téléphone lit la pièce en direct ; la photo
///   se prend seule quand c'est bien une pièce d'identité, dans le cadre et immobile.
/// Tout est fait sur le téléphone : rien n'est envoyé avant que le client ne valide. Le bouton du
/// déclencheur reste disponible. Renvoie la photo validée, recadrée, ou null.
class CameraIdentite extends StatefulWidget {
  final SujetPhoto sujet;
  final String titre;

  /// Pièce : recto (ou page photo du passeport) plutôt que verso.
  final bool recto;

  /// Numéro et nom saisis par le client, recherchés sur la pièce.
  final String? numero;
  final String? nom;

  const CameraIdentite({super.key, required this.sujet, required this.titre, this.recto = true, this.numero, this.nom});

  /// Ouvre la caméra intégrée en plein écran.
  static Future<PhotoIdentite?> ouvrir(
    BuildContext context, {
    required SujetPhoto sujet,
    required String titre,
    bool recto = true,
    String? numero,
    String? nom,
  }) => Navigator.of(context).push<PhotoIdentite>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => CameraIdentite(sujet: sujet, titre: titre, recto: recto, numero: numero, nom: nom),
    ),
  );

  @override
  State<CameraIdentite> createState() => _CameraIdentiteState();
}

/// Résultat des contrôles de la photo prise, affiché avant de l'utiliser.
class _Verification {
  final bool reconnue;
  final String titre;
  final String detail;
  final Map<String, Object> controle;
  const _Verification({required this.reconnue, required this.titre, required this.detail, required this.controle});
}

class _CameraIdentiteState extends State<CameraIdentite> with WidgetsBindingObserver {
  CameraController? _controleur;
  CameraDescription? _camera;
  FaceDetector? _detecteur;
  TextRecognizer? _lecteur;
  String? _erreur;
  bool _analyse = false;
  bool _prise = false;
  DateTime _derniereAnalyse = DateTime.fromMillisecondsSinceEpoch(0);

  /// Taille de la zone d'affichage (pour placer le cadre sur l'image de la caméra).
  Size? _ecran;

  // Selfie
  int _stables = 0;
  final _consigneVisage = ConsigneStable<EtatVisage>(EtatVisage.aucun);
  final _clignement = SuiviClignement();

  // Pièce
  late final _consignePiece =
      ConsigneStable<String>(consignePiece(EtatCadrage.aucune, reconnue: false, recto: widget.recto));
  Rect? _texteAvant;

  // Aperçu de la photo prise
  PhotoIdentite? _apercu;
  _Verification? _verification;
  bool _verifie = false;
  int _essais = 0;

  bool get _selfie => widget.sujet == SujetPhoto.selfie;

  /// Analyse sur le téléphone (ML Kit) : visage et pièce, sur Android et iOS seulement.
  bool get _analyseDispo =>
      widget.sujet != SujetPhoto.document &&
      !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Portrait pendant la prise : l'écran ne tourne pas quand le client incline le téléphone.
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    if (_analyseDispo) {
      _detecteur = FaceDetector(
        options: FaceDetectorOptions(
          enableClassification: _selfie,
          performanceMode: FaceDetectorMode.fast,
          // La photo d'une pièce est petite dans l'image.
          minFaceSize: _selfie ? .2 : .05,
        ),
      );
      if (!_selfie) _lecteur = TextRecognizer();
    }
    _demarrer();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    SystemChrome.setPreferredOrientations(const []);
    _arreter();
    _detecteur?.close();
    _lecteur?.close();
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
      _texteAvant = null;
      _clignement.reinitialiser();
    });
    try {
      // Une caméra qui ne répond pas est signalée au lieu de laisser un écran noir.
      final cameras = await availableCameras().timeout(const Duration(seconds: 10));
      if (cameras.isEmpty) throw CameraException('NoCamera', null);
      final voulue = _selfie ? CameraLensDirection.front : CameraLensDirection.back;
      final camera = cameras.firstWhere((c) => c.lensDirection == voulue, orElse: () => cameras.first);
      final c = CameraController(
        camera,
        // La pièce doit rester lisible une fois recadrée : meilleure définition que pour le visage.
        _selfie ? ResolutionPreset.high : ResolutionPreset.veryHigh,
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
      if (!kIsWeb) {
        try {
          await c.lockCaptureOrientation(DeviceOrientation.portraitUp);
        } catch (_) {}
      }
      _camera = camera;
      setState(() => _controleur = c);
      if (_analyseDispo) await c.startImageStream(_analyser);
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

  // ---------- Géométrie : écran ↔ image ----------

  /// Taille de l'image de la caméra redressée en portrait (le capteur est en paysage).
  Size? get _imagePortrait {
    final t = _controleur?.value.previewSize;
    if (t == null) return null;
    return Size(math.min(t.width, t.height), math.max(t.width, t.height));
  }

  /// Le cadre affiché, dans les coordonnées de l'image redressée.
  Rect? get _cadreImage {
    final ecran = _ecran, image = _imagePortrait;
    if (ecran == null || image == null) return null;
    return CorrespondanceApercu(
      largeurEcran: ecran.width,
      hauteurEcran: ecran.height,
      largeurImage: image.width,
      hauteurImage: image.height,
      miroir: _camera?.lensDirection == CameraLensDirection.front,
    ).versImage(_CadrePhoto.cadre(ecran, widget.sujet));
  }

  // ---------- Analyse en direct ----------

  InputImage? _imageDetection(CameraImage image) {
    final camera = _camera;
    if (camera == null) return null;
    final capteur = camera.sensorOrientation;
    InputImageRotation? rotation;
    if (defaultTargetPlatform == TargetPlatform.iOS) {
      rotation = InputImageRotationValue.fromRawValue(capteur);
    } else {
      // L'écran est verrouillé en portrait : seule l'orientation du capteur compte.
      rotation = InputImageRotationValue.fromRawValue(capteur % 360);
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
    if (_analyse || _prise || _apercu != null || !mounted) return;
    // La lecture du texte est plus lente : une analyse toutes les 350 ms suffit pour la pièce.
    final maintenant = DateTime.now();
    if (!_selfie && maintenant.difference(_derniereAnalyse) < const Duration(milliseconds: 350)) return;
    _analyse = true;
    _derniereAnalyse = maintenant;
    try {
      final entree = _imageDetection(image);
      final cadre = _cadreImage;
      if (entree == null || cadre == null) return;
      if (_selfie) {
        await _analyserVisage(entree, cadre);
      } else {
        await _analyserPiece(entree, cadre);
      }
    } catch (_) {
      // Une image illisible est ignorée : la suivante arrive aussitôt.
    } finally {
      _analyse = false;
    }
  }

  Future<void> _analyserVisage(InputImage entree, Rect ovale) async {
    final visages = await _detecteur!.processImage(entree);
    if (!mounted) return;
    final v = visages.length == 1 ? visages.first : null;
    // Position d'abord (les yeux sont suivis à part : le clignement les ferme un instant).
    final position = evaluerVisage(
      nombre: visages.length,
      centreX: v == null ? .5 : (v.boundingBox.center.dx - ovale.left) / ovale.width,
      centreY: v == null ? .5 : (v.boundingBox.center.dy - ovale.top) / ovale.height,
      largeur: v == null ? .7 : v.boundingBox.width / ovale.width,
      lacet: v?.headEulerAngleY,
      roulis: v?.headEulerAngleZ,
    );
    // Visage perdu ou remplacé : le clignement est à refaire (on ne peut pas substituer une photo).
    if (position == EtatVisage.aucun || position == EtatVisage.plusieurs) _clignement.reinitialiser();
    final bienPlace = position == EtatVisage.bon;
    if (bienPlace) _clignement.observer(v?.leftEyeOpenProbability, v?.rightEyeOpenProbability);
    final sansClassement = v != null && (v.leftEyeOpenProbability == null || v.rightEyeOpenProbability == null);
    final vivant = _clignement.fait || sansClassement;
    final etat = !bienPlace
        ? position
        : evaluerVisage(nombre: 1, oeilGauche: vivant ? v?.leftEyeOpenProbability : null, oeilDroit: vivant ? v?.rightEyeOpenProbability : null);
    // Un écart d'une image ne remet pas tout à zéro : la progression recule doucement.
    final stables = etat == EtatVisage.bon && vivant
        ? _stables + 1
        : etat == EtatVisage.aucun || etat == EtatVisage.plusieurs
            ? 0
            : math.max(0, _stables - 2);
    setState(() {
      _consigneVisage.observer(etat);
      _stables = math.min(stables, imagesStables);
    });
    if (stables >= imagesStables) {
      unawaited(HapticFeedback.mediumImpact());
      await _prendre();
    }
  }

  Future<void> _analyserPiece(InputImage entree, Rect cadre) async {
    final lu = await _lecteur!.processImage(entree);
    // Seul le texte dans le cadre (un peu élargi) compte : pas celui de la table ou d'un autre papier.
    final marge = cadre.inflate(cadre.width * .08);
    final blocs = lu.blocks.where((b) => b.text.trim().length >= 2 && marge.overlaps(b.boundingBox)).toList();
    Rect? zone;
    for (final b in blocs) {
      zone = zone == null ? b.boundingBox : zone.expandToInclude(b.boundingBox);
    }
    final cadrage = cadragePiece(zone, cadre);
    var visages = 0;
    if (cadrage == EtatCadrage.bon && widget.recto) {
      visages = (await _detecteur!.processImage(entree)).where((f) => marge.overlaps(f.boundingBox)).length;
    }
    if (!mounted) return;
    final texte = blocs.map((b) => b.text).join('\n');
    final r = analyserPiece(texte: texte, visages: visages, recto: widget.recto, numero: widget.numero, nom: widget.nom);
    // Immobile : le texte n'a presque pas bougé depuis l'analyse précédente (sinon la photo serait floue).
    final avant = _texteAvant;
    final immobile = zone != null &&
        avant != null &&
        (zone.center - avant.center).distance < cadre.width * .03 &&
        (zone.width - avant.width).abs() < cadre.width * .04;
    _texteAvant = zone;
    final bon = cadrage == EtatCadrage.bon && r.reconnue;
    final stables = bon && immobile ? _stables + 1 : bon ? _stables : math.max(0, _stables - 1);
    final consigne = bon && !immobile ? 'Tenez le téléphone immobile' : consignePiece(cadrage, reconnue: r.reconnue, recto: widget.recto);
    setState(() {
      _consignePiece.observer(consigne);
      _stables = math.min(stables, analysesPieceStables);
    });
    if (stables >= analysesPieceStables) {
      unawaited(HapticFeedback.mediumImpact());
      await _prendre();
    }
  }

  // ---------- Prise, recadrage et contrôle de la photo ----------

  Future<void> _prendre() async {
    final c = _controleur;
    if (c == null || _prise || !c.value.isInitialized) return;
    _prise = true;
    final cadre = _cadreImage;
    final image = _imagePortrait;
    try {
      if (c.value.isStreamingImages) await c.stopImageStream();
      final x = await c.takePicture();
      final brute = await x.readAsBytes();
      await _arreter();
      if (!mounted) return;
      setState(() {
        _apercu = (nom: 'photo.jpg', octets: brute, controle: null);
        _verification = null;
        _verifie = !_analyseDispo;
        _essais++;
      });
      // Recadrage sur le cadre affiché (hors du fil de l'interface : le décodage prend un instant).
      var octets = brute;
      var nom = x.name.contains('.') ? x.name : '${x.name}.jpg';
      if (cadre != null && image != null && !kIsWeb) {
        final recadree = await compute(
          recadrerPhoto,
          (
            octets: brute,
            gauche: cadre.left / image.width,
            haut: cadre.top / image.height,
            droite: cadre.right / image.width,
            bas: cadre.bottom / image.height,
            ratio: image.width / image.height,
            marge: _selfie ? .28 : .05,
          ),
        );
        if (recadree != null) {
          octets = recadree;
          nom = 'photo.jpg';
        }
      }
      if (!mounted) return;
      setState(() => _apercu = (nom: nom, octets: octets, controle: null));
      if (_analyseDispo) await _verifier(octets);
    } catch (_) {
      if (mounted) setState(() => _erreur = 'La photo n’a pas pu être prise. Réessayez.');
    } finally {
      _prise = false;
    }
  }

  /// Relit la photo recadrée, celle qui sera envoyée : c'est elle qui doit être reconnue.
  Future<void> _verifier(Uint8List octets) async {
    _Verification? v;
    File? fichier;
    try {
      fichier = File('${Directory.systemTemp.path}/ntemo_controle_${DateTime.now().microsecondsSinceEpoch}.jpg');
      await fichier.writeAsBytes(octets, flush: true);
      final entree = InputImage.fromFilePath(fichier.path);
      if (_selfie) {
        final visages = await _detecteur!.processImage(entree);
        final vivant = _clignement.fait;
        final controle = <String, Object>{'visages': visages.length, 'clignement': vivant};
        v = switch (visages.length) {
          0 => _Verification(reconnue: false, titre: 'Visage introuvable', detail: 'Votre visage doit être net, bien éclairé et dans l’ovale.', controle: controle),
          > 1 => _Verification(reconnue: false, titre: 'Plusieurs visages', detail: 'Une seule personne doit apparaître sur le selfie.', controle: controle),
          _ => _Verification(
              reconnue: true,
              titre: 'Visage détecté',
              detail: vivant ? 'Présence confirmée par le clignement des yeux.' : 'Votre visage est bien visible.',
              controle: controle,
            ),
        };
      } else {
        final lu = await _lecteur!.processImage(entree);
        final visages = widget.recto ? (await _detecteur!.processImage(entree)).length : 0;
        final r = analyserPiece(texte: lu.text, visages: visages, recto: widget.recto, numero: widget.numero, nom: widget.nom);
        final trouves = [
          if (r.numeroLu) 'le numéro',
          if (r.nomLu) 'le nom',
          if (r.mrz) 'la bande MRZ',
          if (r.visage) 'la photo',
        ];
        v = r.reconnue
            ? _Verification(
                reconnue: true,
                titre: 'Pièce reconnue',
                detail: trouves.isEmpty ? 'Le texte de la pièce est lisible.' : 'Lus sur la pièce : ${trouves.join(', ')}.',
                controle: r.versJson(),
              )
            : _Verification(
                reconnue: false,
                titre: 'Pièce non reconnue',
                detail: widget.recto
                    ? 'Photographiez la vraie pièce, côté photo, à plat, sans reflet, et sans la couvrir avec les doigts.'
                    : 'Photographiez le verso de la vraie pièce, à plat, sans reflet.',
                controle: r.versJson(),
              );
      }
    } catch (_) {
      v = null; // Analyse impossible : la photo reste utilisable, l'agent de l'EMF la contrôle.
    } finally {
      try {
        await fichier?.delete();
      } catch (_) {}
    }
    if (!mounted) return;
    setState(() {
      _verification = v;
      _verifie = true;
      final p = _apercu;
      if (p != null && v != null) {
        _apercu = (nom: p.nom, octets: p.octets, controle: {...v.controle, 'essais': _essais, 'reconnue': v.reconnue});
      }
    });
  }

  void _reprendre() {
    setState(() {
      _apercu = null;
      _verification = null;
      _verifie = false;
    });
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

  String get _consigne {
    if (!_analyseDispo) {
      return switch (widget.sujet) {
        SujetPhoto.selfie => 'Placez votre visage dans l’ovale, puis appuyez',
        SujetPhoto.piece => 'Placez la pièce dans le cadre, bien à plat et lisible',
        SujetPhoto.document => 'Placez le document dans le cadre, bien à plat et lisible',
      };
    }
    if (!_selfie) return _consignePiece.valeur;
    final e = _consigneVisage.valeur;
    if (e == EtatVisage.bon && !_clignement.fait) return 'Clignez des yeux';
    return consigneVisage(e);
  }

  bool get _bon => _analyseDispo && _stables > 0;

  Widget _ecranCamera() {
    final c = _controleur;
    final pret = c != null && c.value.isInitialized;
    final bon = _bon;
    final consigne = _consigne;
    final maximum = _selfie ? imagesStables : analysesPieceStables;
    return LayoutBuilder(
      builder: (context, contraintes) {
        _ecran = contraintes.biggest;
        return Stack(
          fit: StackFit.expand,
          children: [
            if (pret) _apercuCamera(c),
            if (!pret) const Center(child: CircularProgressIndicator(color: Colors.white)),
            IgnorePointer(
              child: TweenAnimationBuilder<double>(
                tween: Tween(end: _analyseDispo ? _stables / maximum : 0),
                duration: const Duration(milliseconds: 220),
                builder: (_, progression, _) => CustomPaint(
                  painter: _CadrePhoto(sujet: widget.sujet, progression: progression, couleur: bon ? const Color(0xFF3DDC84) : Colors.white),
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
                      if (_analyseDispo) ...[
                        const SizedBox(height: 8),
                        Text(
                          _selfie
                              ? 'La photo se prend toute seule. Vous pouvez aussi appuyer.'
                              : 'Posez la pièce à plat, bien éclairée. La photo se prend toute seule.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.white.withValues(alpha: .75), fontSize: 12.5),
                        ),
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
      },
    );
  }

  /// Aperçu de la caméra en plein écran, recadré sans déformation (« couverture ») : la même
  /// correspondance sert à placer le cadre sur l'image analysée et sur la photo.
  Widget _apercuCamera(CameraController c) {
    final image = _imagePortrait ?? const Size(720, 1280);
    return ClipRect(
      child: FittedBox(
        fit: BoxFit.cover,
        child: SizedBox(width: image.width, height: image.height, child: CameraPreview(c)),
      ),
    );
  }

  Widget _ecranApercu(PhotoIdentite photo) {
    final v = _verification;
    final enCours = !_verifie;
    // Photo non reconnue : « Utiliser » attend un nouvel essai, puis reste possible après quelques essais.
    final bloquee = v != null && !v.reconnue && _essais < essaisAvantForcer;
    final forcee = v != null && !v.reconnue && !bloquee;
    return Column(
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
                Semantics(
                  liveRegion: true,
                  child: enCours
                      ? const _BandeauControle.attente()
                      : v == null
                          ? _BandeauControle(
                              ok: true,
                              titre: _selfie ? 'Votre visage est-il net et bien éclairé ?' : widget.sujet == SujetPhoto.piece ? 'Le texte de la pièce est-il lisible ?' : 'Le document est-il lisible ?',
                              detail: null,
                              neutre: true,
                            )
                          : _BandeauControle(ok: v.reconnue, titre: v.titre, detail: v.detail),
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
                        onPressed: enCours ? null : _reprendre,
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
                          disabledBackgroundColor: Colors.white24,
                          disabledForegroundColor: Colors.white54,
                          minimumSize: const Size.fromHeight(54),
                          shape: const StadiumBorder(),
                        ),
                        onPressed: enCours || bloquee ? null : () => Navigator.of(context).pop(photo),
                        icon: const Icon(AppIcones.succes, size: 20),
                        label: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(forcee ? 'Utiliser quand même' : 'Utiliser', style: const TextStyle(fontWeight: FontWeight.w700)),
                        ),
                      ),
                    ),
                  ],
                ),
                if (forcee) ...[
                  const SizedBox(height: 10),
                  Text(
                    'La photo sera envoyée avec la mention « non reconnue ». Votre établissement la vérifiera.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white.withValues(alpha: .75), fontSize: 12.5),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }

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

/// Recadre une photo (JPEG) sur le cadre affiché. Coordonnées en proportions de l'image d'aperçu
/// redressée, de rapport largeur/hauteur [ratio] ; [marge] élargit un peu la zone.
/// Renvoie un JPEG redressé d'au plus 1600 px de large, ou null si la photo est illisible.
Uint8List? recadrerPhoto(({Uint8List octets, double gauche, double haut, double droite, double bas, double ratio, double marge}) p) {
  img.Image? decodee;
  try {
    decodee = img.decodeJpg(p.octets);
  } catch (_) {
    decodee = null;
  }
  if (decodee == null) return null;
  var photo = img.bakeOrientation(decodee);
  // Une photo prise en paysage (capteur) est remise en portrait, comme l'aperçu.
  if (photo.width > photo.height) photo = img.copyRotate(photo, angle: 90);
  final lA = 1000.0, hA = 1000.0 / p.ratio;
  final zone = zoneDansPhoto(
    zone: Rect.fromLTRB(p.gauche * lA, p.haut * hA, p.droite * lA, p.bas * hA),
    largeurApercu: lA,
    hauteurApercu: hA,
    largeurPhoto: photo.width.toDouble(),
    hauteurPhoto: photo.height.toDouble(),
    marge: p.marge,
  );
  if (zone.width < 50 || zone.height < 50) return null;
  var r = img.copyCrop(photo, x: zone.left.round(), y: zone.top.round(), width: zone.width.round(), height: zone.height.round());
  if (r.width > 1600) r = img.copyResize(r, width: 1600, interpolation: img.Interpolation.average);
  return img.encodeJpg(r, quality: 88);
}

/// Résultat du contrôle de la photo, sous l'aperçu.
class _BandeauControle extends StatelessWidget {
  final bool ok;
  final bool neutre;
  final bool attente;
  final String titre;
  final String? detail;
  const _BandeauControle({required this.ok, required this.titre, required this.detail, this.neutre = false}) : attente = false;
  const _BandeauControle.attente()
      : ok = true,
        neutre = true,
        attente = true,
        titre = 'Vérification de la photo…',
        detail = null;

  @override
  Widget build(BuildContext context) {
    final couleur = neutre ? Colors.white : ok ? const Color(0xFF3DDC84) : const Color(0xFFFFB4A8);
    return Column(
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (attente)
              const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white))
            else if (!neutre)
              Icon(ok ? AppIcones.succes : AppIcones.attention, color: couleur, size: 20),
            if (attente || !neutre) const SizedBox(width: 8),
            Flexible(
              child: Text(titre, textAlign: TextAlign.center,
                  style: TextStyle(color: couleur, fontSize: 15, fontWeight: FontWeight.w700)),
            ),
          ],
        ),
        if (detail != null) ...[
          const SizedBox(height: 6),
          Text(detail!, textAlign: TextAlign.center, style: TextStyle(color: Colors.white.withValues(alpha: .82), fontSize: 13, height: 1.35)),
        ],
      ],
    );
  }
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
/// de la prise automatique tracée sur le contour. Pour la pièce, des coins marquent le cadre.
class _CadrePhoto extends CustomPainter {
  final SujetPhoto sujet;
  final double progression;
  final Color couleur;
  const _CadrePhoto({required this.sujet, required this.progression, required this.couleur});

  bool get selfie => sujet == SujetPhoto.selfie;

  /// Emplacement du cadre : partagé avec l'analyse et le recadrage (centre un peu au-dessus du milieu).
  static Rect cadre(Size s, SujetPhoto sujet) {
    if (sujet == SujetPhoto.selfie) {
      final l = math.min(s.width * .72, s.height * .52 / 1.32);
      return Rect.fromCenter(center: Offset(s.width / 2, s.height * .43), width: l, height: l * 1.32);
    }
    if (sujet == SujetPhoto.document) {
      // Format A4 en portrait.
      final l = math.min(s.width * .8, s.height * .58 / 1.414);
      return Rect.fromCenter(center: Offset(s.width / 2, s.height * .42), width: l, height: l * 1.414);
    }
    final l = math.min(s.width * .88, s.height * .5 * 1.586);
    return Rect.fromCenter(center: Offset(s.width / 2, s.height * .44), width: l, height: l / 1.586);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final r = cadre(size, sujet);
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
    if (!selfie) {
      // Coins épais : repères pour aligner les bords de la carte.
      final coin = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 5
        ..strokeCap = StrokeCap.round
        ..color = couleur;
      const t = 26.0, k = 10.0;
      for (final (x, y, sx, sy) in [(r.left, r.top, 1.0, 1.0), (r.right, r.top, -1.0, 1.0), (r.left, r.bottom, 1.0, -1.0), (r.right, r.bottom, -1.0, -1.0)]) {
        canvas.drawPath(
          Path()
            ..moveTo(x, y + sy * (t + k))
            ..lineTo(x, y + sy * k)
            ..quadraticBezierTo(x, y, x + sx * k, y)
            ..lineTo(x + sx * (t + k), y),
          coin,
        );
      }
    }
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
  bool shouldRepaint(_CadrePhoto old) => old.progression != progression || old.couleur != couleur || old.sujet != sujet;
}
