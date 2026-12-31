/// Règles simples vérifiées dans l'application avant l'envoi, pour répondre tout de suite.
/// Le serveur refait TOUS ces contrôles (serveur/src/clients.ts) : ils ne protègent rien ici.
library;

const majorite = 18;

/// Numéro congolais saisi librement (« 06 123 45 67 », « 061234567 », « +242 06… », « 00242… »)
/// → format international E.164 (« +242061234567 »). Renvoie null si le numéro n'est pas valide.
String? normaliserTelephone(String saisie) {
  var c = saisie.replaceAll(RegExp(r'[\s.\-()]'), '');
  if (c.startsWith('00')) c = '+${c.substring(2)}';
  if (c.startsWith('+242')) c = c.substring(4);
  if (c.startsWith('+')) return null;
  // Numéros mobiles du Congo : 9 chiffres commençant par 0 (04, 05, 06) ou 22 pour le fixe.
  if (!RegExp(r'^(0[456]\d{7}|22\d{7})$').hasMatch(c)) return null;
  return '+242$c';
}

/// Numéro mobile (MTN ou Airtel) seulement : c'est l'identifiant du client et son numéro mobile money.
String? normaliserMobile(String saisie) {
  final n = normaliserTelephone(saisie);
  return n != null && n.startsWith('+2420') ? n : null;
}

const motDePasseMin = 8;

/// Mêmes règles que le serveur : au moins 8 caractères, une lettre et un chiffre. Null si correct.
String? erreurMotDePasse(String v) {
  if (v.length < motDePasseMin) return 'Au moins $motDePasseMin caractères.';
  if (v.length > 64) return '64 caractères au maximum.';
  if (!RegExp(r'\p{L}', unicode: true).hasMatch(v) || !RegExp(r'\d').hasMatch(v)) return 'Au moins une lettre et un chiffre.';
  return null;
}

/// « +242061234567 » → « +242 06 123 45 67 ».
String telephoneLisible(String e164) {
  final m = RegExp(r'^\+242(\d{2})(\d{3})(\d{2})(\d{2})$').firstMatch(e164);
  return m == null ? e164 : '+242 ${m[1]} ${m[2]} ${m[3]} ${m[4]}';
}

/// Âge en années révolues.
int age(DateTime naissance, DateTime jour) {
  var a = jour.year - naissance.year;
  if (jour.month < naissance.month || (jour.month == naissance.month && jour.day < naissance.day)) a--;
  return a;
}

/// Date au format attendu par le serveur (AAAA-MM-JJ).
String jourIso(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Date affichée (JJ/MM/AAAA).
String jourLisible(DateTime d) =>
    '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';

const typesPiece = {
  'CNI': 'Carte nationale d’identité',
  'PASSEPORT': 'Passeport',
  'CARTE_CONSULAIRE': 'Carte consulaire',
  'PERMIS': 'Permis de conduire',
  'CARTE_REFUGIE': 'Carte de réfugié',
};

const libellesPhoto = {
  'PIECE_RECTO': 'Recto de la pièce',
  'PIECE_VERSO': 'Verso de la pièce',
  'SELFIE': 'Selfie',
  'JUSTIF_DOMICILE': 'Justificatif de domicile',
};

/// Photos à fournir, dans l'ordre (même règle que le serveur).
List<String> photosRequises(String typePiece, int niveau) => [
      'PIECE_RECTO',
      if (typePiece != 'PASSEPORT') 'PIECE_VERSO',
      'SELFIE',
      if (niveau >= 3) 'JUSTIF_DOMICILE',
    ];

/// Type MIME accepté par les règles Storage, d'après l'extension du fichier ; null si refusé.
String? typeImage(String chemin) {
  final ext = chemin.split('.').last.toLowerCase();
  return switch (ext) {
    'jpg' || 'jpeg' => 'image/jpeg',
    'png' => 'image/png',
    'webp' => 'image/webp',
    'heic' => 'image/heic',
    _ => null,
  };
}

/// Taille maximale d'une photo (règles Storage : moins de 5 Mo).
const tailleMaxPhoto = 5 * 1024 * 1024;

/// « 12500 » → « 12 500 FCFA » (espaces insécables, comme dans le portail).
String fcfa(int montant) {
  final signe = montant < 0 ? '-' : '';
  final chiffres = montant.abs().toString();
  final groupes = <String>[];
  for (var i = chiffres.length; i > 0; i -= 3) {
    groupes.insert(0, chiffres.substring(i - 3 < 0 ? 0 : i - 3, i));
  }
  return '$signe${groupes.join(' ')} FCFA';
}

/// Heure seule : « 14:32 ».
String heureCourte(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

const _mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/// Jour d'une liste groupée : « Aujourd’hui », « Hier », « 22 décembre », « 3 mars 2025 ».
String jourRelatif(DateTime d, {DateTime? maintenant}) {
  final n = maintenant ?? DateTime.now();
  final ecart = DateTime(n.year, n.month, n.day).difference(DateTime(d.year, d.month, d.day)).inDays;
  if (ecart == 0) return 'Aujourd’hui';
  if (ecart == 1) return 'Hier';
  return '${d.day} ${_mois[d.month - 1]}${d.year == n.year ? '' : ' ${d.year}'}';
}

/// Mois en clair : « décembre 2026 ».
String moisLisible(DateTime d) => '${_mois[d.month - 1]} ${d.year}';

/// Date et heure courtes : « 05/12 · 14:32 ».
String dateHeureCourte(DateTime d) =>
    '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')} · ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

const libellesOperateur = {'MTN': 'MTN Mobile Money', 'AIRTEL': 'Airtel Money'};

/// Montant saisi (« 12 500 », « 12500 ») → entier, ou null.
int? montantSaisi(String texte) {
  final c = texte.replaceAll(RegExp(r'[\s  .]'), '');
  if (!RegExp(r'^\d{1,9}$').hasMatch(c)) return null;
  return int.parse(c);
}

/// Pourcentage affiché : « 2,5 % », « 3 % ».
String pourcentage(double p) => '${p == p.roundToDouble() ? p.toInt() : p.toString().replaceAll('.', ',')} %';

/// Épargne mensuelle conseillée pour atteindre [reste] FCFA d'ici [cible] :
/// reste ÷ nombre de mois entiers du calendrier restants (au moins 1), arrondi à la centaine supérieure.
/// Null si rien ne reste à épargner ou si la date est dépassée.
int? epargneMensuelleConseillee(int reste, DateTime cible, DateTime maintenant) {
  if (reste <= 0) return null;
  final jour = DateTime(maintenant.year, maintenant.month, maintenant.day);
  if (!DateTime(cible.year, cible.month, cible.day).isAfter(jour)) return null;
  var mois = (cible.year - jour.year) * 12 + cible.month - jour.month;
  if (cible.day < jour.day) mois--;
  mois = mois.clamp(1, 1200);
  final brut = (reste / mois).ceil();
  return ((brut + 99) ~/ 100) * 100;
}
