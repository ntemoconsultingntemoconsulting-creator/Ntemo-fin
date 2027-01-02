import 'dart:ui' show Rect;

/// Contrôles faits sur le téléphone avant d'accepter la photo d'une pièce d'identité ou un selfie.
/// Ils écartent les erreurs et les photos qui ne sont pas une pièce (paysage, écran, feuille
/// blanche…) ; ils ne prouvent pas qu'une pièce est authentique. Le serveur relit la pièce à son
/// tour (serveur/src/verificationPiece.ts, mêmes règles), puis l'agent de l'EMF décide.

/// Majuscules sans accents, pour comparer des textes lus sur une pièce.
String normaliserTexte(String s) {
  const accents = {
    'À': 'A', 'Â': 'A', 'Ä': 'A', 'Á': 'A', 'Ç': 'C', 'É': 'E', 'È': 'E', 'Ê': 'E', 'Ë': 'E',
    'Î': 'I', 'Ï': 'I', 'Í': 'I', 'Ô': 'O', 'Ö': 'O', 'Ó': 'O', 'Ù': 'U', 'Û': 'U', 'Ü': 'U', 'Ú': 'U', 'Ÿ': 'Y',
  };
  final m = s.toUpperCase();
  final b = StringBuffer();
  for (final r in m.runes) {
    final c = String.fromCharCode(r);
    b.write(accents[c] ?? c);
  }
  return b.toString();
}

/// Mots que l'on trouve sur les pièces acceptées (CNI, passeport, carte consulaire, permis, carte de
/// réfugié), en français et en anglais. Il en faut plusieurs : un seul mot ne suffit pas.
const motsPiece = [
  'REPUBLIQUE', 'CONGO', 'CONGOLAISE', 'CARTE', 'IDENTITE', 'NATIONALE', 'PASSEPORT', 'PASSPORT', 'CONSULAIRE',
  'PERMIS', 'CONDUIRE', 'REFUGIE', 'NOM', 'PRENOM', 'SURNAME', 'GIVEN', 'NAISSANCE', 'BIRTH', 'SEXE', 'SEX',
  'NATIONALITE', 'NATIONALITY', 'DELIVR', 'EXPIR', 'VALID', 'SIGNATURE', 'TITULAIRE', 'AUTORITE', 'AUTHORITY',
  'TAILLE', 'ADRESSE', 'DOMICILE', 'PROFESSION', 'LIEU', 'DATE', 'NUMERO', 'HCR', 'UNHCR',
];

/// Mots-clés de pièce présents dans le texte lu (chacun compté une fois).
Set<String> motsReconnus(String texte) {
  final t = normaliserTexte(texte);
  return {for (final m in motsPiece) if (RegExp('(^|[^A-Z])$m').hasMatch(t)) m};
}

/// Bande lisible par machine (MRZ) : lignes de lettres, chiffres et chevrons « < », au dos des CNI
/// récentes et sur la page photo des passeports.
bool contientMrz(String texte) {
  final lignes = normaliserTexte(texte).replaceAll(' ', '').split('\n');
  return lignes.any((l) => RegExp(r'^[A-Z0-9<]{25,}$').hasMatch(l) && '<'.allMatches(l).length >= 3);
}

/// Le numéro saisi par le client apparaît-il sur la pièce ? (espaces, tirets et points ignorés ;
/// les confusions courantes de la lecture, O et 0, I et 1, sont tolérées)
bool numeroPresent(String texte, String? numero) {
  if (numero == null) return false;
  String compact(String s) => normaliserTexte(s).replaceAll(RegExp(r'[^A-Z0-9]'), '').replaceAll('O', '0').replaceAll('I', '1');
  final n = compact(numero);
  return n.length >= 4 && compact(texte).contains(n);
}

/// Le nom saisi apparaît-il sur la pièce ? Au moins un mot de 3 lettres ou plus doit s'y trouver.
bool nomPresent(String texte, String? nom) {
  if (nom == null) return false;
  final t = normaliserTexte(texte);
  final mots = normaliserTexte(nom).split(RegExp(r'[^A-Z]+')).where((m) => m.length >= 3);
  return mots.isNotEmpty && mots.any((m) => RegExp('(^|[^A-Z])$m([^A-Z]|\$)').hasMatch(t));
}

/// Ce que la lecture d'une photo de pièce a trouvé.
class ResultatPiece {
  final bool reconnue;
  final bool numeroLu;
  final bool nomLu;
  final bool mrz;
  final bool visage;
  final int mots;
  final int lignes;
  const ResultatPiece({
    required this.reconnue,
    this.numeroLu = false,
    this.nomLu = false,
    this.mrz = false,
    this.visage = false,
    this.mots = 0,
    this.lignes = 0,
  });

  /// Envoyé avec le dossier, pour l'agent de l'EMF (indicatif : fait sur le téléphone).
  Map<String, Object> versJson() => {'reconnue': reconnue, 'numero_lu': numeroLu, 'nom_lu': nomLu, 'mrz': mrz, 'visage': visage, 'mots': mots};
}

/// Décide si le texte et les visages lus ressemblent à la face demandée d'une pièce d'identité.
/// - Recto (ou page photo du passeport) : une photo du visage, ou la MRZ, et des mots de pièce ou le numéro.
/// - Verso : la MRZ, des mots de pièce, ou le numéro.
ResultatPiece analyserPiece({
  required String texte,
  required int visages,
  required bool recto,
  String? numero,
  String? nom,
}) {
  final mots = motsReconnus(texte).length;
  final lignes = texte.split('\n').where((l) => l.trim().length >= 3).length;
  final mrz = contientMrz(texte);
  final numeroLu = numeroPresent(texte, numero);
  final nomLu = nomPresent(texte, nom);
  final visage = visages > 0;
  final texteDePiece = mots >= 2 || numeroLu || (nomLu && mots >= 1);
  final reconnue = recto ? (visage || mrz) && (texteDePiece || mrz) && lignes >= 3 : mrz || (texteDePiece && lignes >= 3);
  return ResultatPiece(reconnue: reconnue, numeroLu: numeroLu, nomLu: nomLu, mrz: mrz, visage: visage, mots: mots, lignes: lignes);
}

/// Où est la pièce par rapport au cadre, d'après la zone couverte par le texte lu.
enum EtatCadrage { aucune, horsCadre, tropLoin, bon }

/// [texte] : rectangle qui englobe le texte lu ; [cadre] : le cadre affiché ; tous deux dans les
/// coordonnées de l'image. La pièce est bonne si son texte reste dans le cadre et en occupe une
/// bonne partie (le texte d'une carte couvre presque toute sa largeur).
EtatCadrage cadragePiece(Rect? texte, Rect cadre) {
  if (texte == null || texte.isEmpty) return EtatCadrage.aucune;
  final marge = cadre.inflate(cadre.width * .06);
  final dedans = texte.intersect(marge);
  if (dedans.isEmpty || dedans.width * dedans.height < texte.width * texte.height * .85) return EtatCadrage.horsCadre;
  if (texte.width < cadre.width * .5) return EtatCadrage.tropLoin;
  return EtatCadrage.bon;
}

/// Consigne affichée pour la pièce.
String consignePiece(EtatCadrage c, {required bool reconnue, required bool recto}) => switch (c) {
  EtatCadrage.aucune => 'Placez ${recto ? 'le recto' : 'le verso'} de la pièce dans le cadre',
  EtatCadrage.horsCadre => 'Gardez toute la pièce dans le cadre',
  EtatCadrage.tropLoin => 'Approchez la pièce du téléphone',
  EtatCadrage.bon => reconnue ? 'Ne bougez plus…' : 'Pièce non reconnue : montrez ${recto ? 'le recto, côté photo' : 'le verso'}',
};

/// Preuve de présence pour le selfie : la personne cligne des yeux devant la caméra (les yeux
/// ouverts, puis fermés, puis rouverts). Une photo imprimée ou affichée ne cligne pas.
class SuiviClignement {
  static const ouverts = .6;
  static const fermes = .25;
  var _etape = 0;

  /// 0 : attend des yeux ouverts ; 1 : attend qu'ils se ferment ; 2 : attend qu'ils se rouvrent ; 3 : fait.
  int get etape => _etape;
  bool get fait => _etape >= 3;

  void reinitialiser() => _etape = 0;

  /// Nouvelle image : probabilités que les yeux gauche et droit soient ouverts.
  void observer(double? gauche, double? droit) {
    if (gauche == null || droit == null || fait) return;
    final minimum = gauche < droit ? gauche : droit;
    final maximum = gauche > droit ? gauche : droit;
    switch (_etape) {
      case 0 || 2:
        if (minimum >= ouverts) _etape++;
      case 1:
        if (maximum <= fermes) _etape = 2;
    }
  }
}

/// Garde la même consigne pendant quelques images avant d'en changer : le message ne clignote pas
/// quand le visage ou la pièce hésite à la limite du cadre.
class ConsigneStable<T> {
  final int images;
  T _affichee;
  T? _candidate;
  var _vue = 0;
  ConsigneStable(this._affichee, {this.images = 3});

  T get valeur => _affichee;

  /// Nouvelle valeur lue ; renvoie celle à afficher.
  T observer(T v) {
    if (v == _affichee) {
      _candidate = null;
      _vue = 0;
    } else if (v == _candidate) {
      if (++_vue >= images) {
        _affichee = v;
        _candidate = null;
        _vue = 0;
      }
    } else {
      _candidate = v;
      _vue = 1;
      if (images <= 1) _affichee = v;
    }
    return _affichee;
  }
}

/// Coordonnées entre l'écran et l'image de la caméra, affichée « en couverture » (recadrée pour
/// remplir l'écran, sans déformation). Pour la caméra avant, l'aperçu est un miroir.
class CorrespondanceApercu {
  final double largeurEcran, hauteurEcran, largeurImage, hauteurImage;
  final bool miroir;
  const CorrespondanceApercu({
    required this.largeurEcran,
    required this.hauteurEcran,
    required this.largeurImage,
    required this.hauteurImage,
    this.miroir = false,
  });

  double get echelle {
    final a = largeurEcran / largeurImage, b = hauteurEcran / hauteurImage;
    return a > b ? a : b;
  }

  double get _dx => (largeurEcran - largeurImage * echelle) / 2;
  double get _dy => (hauteurEcran - hauteurImage * echelle) / 2;

  /// Rectangle de l'écran → rectangle de l'image.
  Rect versImage(Rect r) {
    var gauche = (r.left - _dx) / echelle, droite = (r.right - _dx) / echelle;
    if (miroir) (gauche, droite) = (largeurImage - droite, largeurImage - gauche);
    return Rect.fromLTRB(gauche, (r.top - _dy) / echelle, droite, (r.bottom - _dy) / echelle);
  }
}

/// Zone à garder dans une photo de [largeurPhoto] × [hauteurPhoto] : le rectangle [zone] (en
/// coordonnées de l'image d'aperçu, de taille [largeurApercu] × [hauteurApercu]) agrandi de [marge].
/// La photo peut avoir un autre format que l'aperçu : l'aperçu en est alors la partie centrale.
Rect zoneDansPhoto({
  required Rect zone,
  required double largeurApercu,
  required double hauteurApercu,
  required double largeurPhoto,
  required double hauteurPhoto,
  double marge = .06,
}) {
  final ratioApercu = largeurApercu / hauteurApercu;
  var l = largeurPhoto, h = hauteurPhoto;
  if (largeurPhoto / hauteurPhoto > ratioApercu) {
    l = hauteurPhoto * ratioApercu;
  } else {
    h = largeurPhoto / ratioApercu;
  }
  final ox = (largeurPhoto - l) / 2, oy = (hauteurPhoto - h) / 2;
  final k = l / largeurApercu;
  final r = Rect.fromLTRB(ox + zone.left * k, oy + zone.top * k, ox + zone.right * k, oy + zone.bottom * k).inflate(zone.width * k * marge);
  return r.intersect(Rect.fromLTWH(0, 0, largeurPhoto, hauteurPhoto));
}
