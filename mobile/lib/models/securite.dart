/// Code PIN saisi pour une opération qui fait sortir de l'argent, avec l'appareil qui le présente.
class PreuvePin {
  final String pin;
  final String appareilId;
  const PreuvePin({required this.pin, required this.appareilId});

  Map<String, dynamic> get donnees => {'pin': pin, 'appareil_id': appareilId};
}

/// Ce que le serveur dit de la sécurité du compte, pour cet appareil.
class EtatSecurite {
  final bool pinDefini;
  final int? pinLongueur;
  final bool bloque;
  final bool revoque;
  final bool biometrie;
  final bool connexionRecente;

  const EtatSecurite({
    required this.pinDefini,
    this.pinLongueur,
    this.bloque = false,
    this.revoque = false,
    this.biometrie = false,
    this.connexionRecente = false,
  });

  factory EtatSecurite.depuis(Map<String, dynamic> x) => EtatSecurite(
        pinDefini: x['pin_defini'] == true,
        pinLongueur: (x['pin_longueur'] as num?)?.toInt(),
        bloque: x['bloque'] == true,
        revoque: x['revoque'] == true,
        biometrie: x['biometrie'] == true,
        connexionRecente: x['connexion_recente'] == true,
      );
}

class AppareilClient {
  final String id;
  final String nom;
  final String plateforme;
  final DateTime? premierLe;
  final DateTime? dernierLe;
  final bool actuel;
  final bool deconnecte;

  const AppareilClient({
    required this.id,
    required this.nom,
    required this.plateforme,
    this.premierLe,
    this.dernierLe,
    this.actuel = false,
    this.deconnecte = false,
  });

  factory AppareilClient.depuis(Map<String, dynamic> x) => AppareilClient(
        id: x['id'] as String,
        nom: x['nom'] as String? ?? 'Appareil',
        plateforme: x['plateforme'] as String? ?? '',
        premierLe: _date(x['premier_le']),
        dernierLe: _date(x['dernier_le']),
        actuel: x['actuel'] == true,
        deconnecte: x['deconnecte'] == true,
      );
}

class ConnexionClient {
  final String type;
  final String? appareil;
  final bool actuel;
  final DateTime? date;
  const ConnexionClient({required this.type, this.appareil, this.actuel = false, this.date});

  factory ConnexionClient.depuis(Map<String, dynamic> x) => ConnexionClient(
        type: x['type'] as String? ?? '',
        appareil: x['appareil'] as String?,
        actuel: x['actuel'] == true,
        date: _date(x['date']),
      );

  /// Libellé lisible de l'événement.
  String get libelle => switch (type) {
        'OUVERTURE_PIN' => 'Ouverture avec le code PIN',
        'OUVERTURE_BIOMETRIE' => 'Ouverture avec l’empreinte',
        'RECONNEXION' || 'RECONNEXION_SMS' => 'Reconnexion après une déconnexion à distance',
        'CONNEXION_MOT_DE_PASSE' => 'Connexion avec le mot de passe',
        'ECHEC_MOT_DE_PASSE' => 'Mot de passe erroné',
        'CONNEXION_SUSPENDUE' => 'Connexion suspendue 15 minutes (mots de passe erronés)',
        'MOT_DE_PASSE_CHANGE' => 'Mot de passe modifié',
        'MOT_DE_PASSE_REINITIALISE' => 'Mot de passe réinitialisé',
        'NOUVEL_APPAREIL' => 'Nouvel appareil',
        'PIN_CREE' => 'Code PIN créé',
        'PIN_CHANGE' => 'Code PIN modifié',
        'PIN_REINITIALISE' => 'Code PIN réinitialisé',
        'ECHEC_PIN' => 'Code PIN erroné',
        'BLOCAGE' => 'Compte bloqué (codes PIN erronés)',
        'ECHEC_IDENTITE' => 'Vérification d’identité échouée',
        'DEBLOCAGE_AGENCE' => 'Accès débloqué à l’agence',
        'BIOMETRIE_ACTIVEE' => 'Empreinte activée',
        'BIOMETRIE_DESACTIVEE' => 'Empreinte désactivée',
        'APPAREIL_DECONNECTE' => 'Appareil déconnecté à distance',
        _ => type,
      };

  /// Événement à signaler au client (affiché en couleur d'alerte).
  bool get alerte => const ['ECHEC_PIN', 'BLOCAGE', 'ECHEC_IDENTITE', 'NOUVEL_APPAREIL'].contains(type);
}

class SecuriteCompte {
  final EtatSecurite etat;
  final List<AppareilClient> appareils;
  final List<ConnexionClient> connexions;
  const SecuriteCompte({required this.etat, this.appareils = const [], this.connexions = const []});

  factory SecuriteCompte.depuis(Map<String, dynamic> x) => SecuriteCompte(
        etat: EtatSecurite.depuis(x),
        appareils: ((x['appareils'] as List?) ?? const []).map((a) => AppareilClient.depuis(Map<String, dynamic>.from(a as Map))).toList(),
        connexions: ((x['connexions'] as List?) ?? const []).map((a) => ConnexionClient.depuis(Map<String, dynamic>.from(a as Map))).toList(),
      );
}

DateTime? _date(Object? v) => v is String ? DateTime.tryParse(v)?.toLocal() : null;

/// Même règle que le serveur : 4 ou 6 chiffres, ni tous identiques, ni une suite.
String? erreurPin(String pin) {
  if (!RegExp(r'^(\d{4}|\d{6})$').hasMatch(pin)) return 'Le code PIN compte 4 ou 6 chiffres.';
  if (pin.split('').toSet().length == 1) return 'Code trop facile à deviner : évitez les chiffres répétés.';
  const montante = '0123456789';
  const descendante = '9876543210';
  if (montante.contains(pin) || descendante.contains(pin)) return 'Code trop facile à deviner : évitez les suites (1234…).';
  return null;
}
