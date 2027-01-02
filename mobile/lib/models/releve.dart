// Relevé de compte mensuel [CPT-08], tel que le serveur l'établit à partir du registre.

/// Mois proposés et droit de l'offre.
class RelevesDisponibles {
  /// L'offre du client inclut le relevé téléchargeable.
  final bool inclus;
  final bool compteOuvert;

  /// Mois AAAA-MM, du plus récent au plus ancien.
  final List<String> periodes;
  const RelevesDisponibles({required this.inclus, required this.compteOuvert, this.periodes = const []});

  factory RelevesDisponibles.depuis(Map<String, dynamic> x) => RelevesDisponibles(
        inclus: x['inclus'] == true,
        compteOuvert: x['compte_ouvert'] == true,
        periodes: [for (final p in (x['periodes'] as List?) ?? const []) '$p'],
      );
}

class LigneReleveCompte {
  final DateTime date;
  final String libelle;
  final String reference;
  final int debit;
  final int credit;
  final int solde;
  const LigneReleveCompte({required this.date, required this.libelle, required this.reference, required this.debit, required this.credit, required this.solde});

  factory LigneReleveCompte.depuis(Map<String, dynamic> x) => LigneReleveCompte(
        date: DateTime.parse(x['date'] as String).toLocal(),
        libelle: x['libelle'] as String? ?? '',
        reference: x['reference'] as String? ?? '',
        debit: (x['debit'] as num?)?.toInt() ?? 0,
        credit: (x['credit'] as num?)?.toInt() ?? 0,
        solde: (x['solde'] as num?)?.toInt() ?? 0,
      );
}

/// Un coffre du client sur le relevé du mois : ce qui y est entré et sorti, intérêts compris [COF-06].
class CoffreReleve {
  final String nom;
  final bool cloture;
  final int soldeOuverture;
  final int versements;
  final int retraits;
  final int interets;
  final int soldeCloture;
  const CoffreReleve({
    required this.nom,
    this.cloture = false,
    required this.soldeOuverture,
    this.versements = 0,
    this.retraits = 0,
    this.interets = 0,
    required this.soldeCloture,
  });

  factory CoffreReleve.depuis(Map<String, dynamic> x) {
    int n(String k) => (x[k] as num?)?.toInt() ?? 0;
    return CoffreReleve(
      nom: x['nom'] as String? ?? '',
      cloture: x['cloture'] == true,
      soldeOuverture: n('solde_ouverture'),
      versements: n('versements'),
      retraits: n('retraits'),
      interets: n('interets'),
      soldeCloture: n('solde_cloture'),
    );
  }
}

class ReleveCompte {
  final String numero;
  final String periode;
  final DateTime du;
  final DateTime au;
  final bool moisEnCours;
  final DateTime editeLe;
  final String etablissementSigle;
  final String? etablissementRaisonSociale;
  final String? agrement;
  final String? etablissementAdresse;
  final String? etablissementVille;
  final String titulaire;
  final String? telephone;
  final String? ville;
  final String? quartier;
  final String numeroCompte;
  final int soldeOuverture;
  final int soldeCloture;
  final int totalDebits;
  final int totalCredits;
  final List<LigneReleveCompte> lignes;

  /// Coffres du client ce mois-là (un relevé établi avant cette section n'en a pas).
  final List<CoffreReleve> coffres;

  const ReleveCompte({
    required this.numero,
    required this.periode,
    required this.du,
    required this.au,
    required this.moisEnCours,
    required this.editeLe,
    required this.etablissementSigle,
    this.etablissementRaisonSociale,
    this.agrement,
    this.etablissementAdresse,
    this.etablissementVille,
    required this.titulaire,
    this.telephone,
    this.ville,
    this.quartier,
    required this.numeroCompte,
    required this.soldeOuverture,
    required this.soldeCloture,
    required this.totalDebits,
    required this.totalCredits,
    this.lignes = const [],
    this.coffres = const [],
  });

  /// Intérêts reçus par les coffres pendant le mois.
  int get interetsCoffres => coffres.fold(0, (t, k) => t + k.interets);

  factory ReleveCompte.depuis(Map<String, dynamic> x) {
    final e = Map<String, dynamic>.from((x['etablissement'] as Map?) ?? const {});
    final t = Map<String, dynamic>.from((x['titulaire'] as Map?) ?? const {});
    final c = Map<String, dynamic>.from((x['compte'] as Map?) ?? const {});
    int n(String k) => (x[k] as num?)?.toInt() ?? 0;
    return ReleveCompte(
      numero: x['numero'] as String? ?? '',
      periode: x['periode'] as String? ?? '',
      du: DateTime.parse(x['du'] as String).toLocal(),
      au: DateTime.parse(x['au'] as String).toLocal(),
      moisEnCours: x['mois_en_cours'] == true,
      editeLe: DateTime.parse(x['edite_le'] as String).toLocal(),
      etablissementSigle: e['sigle'] as String? ?? '',
      etablissementRaisonSociale: e['raison_sociale'] as String?,
      agrement: e['agrement'] as String?,
      etablissementAdresse: e['adresse'] as String?,
      etablissementVille: e['ville'] as String?,
      titulaire: t['nom'] as String? ?? '',
      telephone: t['telephone'] as String?,
      ville: t['ville'] as String?,
      quartier: t['quartier'] as String?,
      numeroCompte: c['numero'] as String? ?? '',
      soldeOuverture: n('solde_ouverture'),
      soldeCloture: n('solde_cloture'),
      totalDebits: n('total_debits'),
      totalCredits: n('total_credits'),
      lignes: [for (final l in (x['lignes'] as List?) ?? const []) if (l is Map) LigneReleveCompte.depuis(Map<String, dynamic>.from(l))],
      coffres: [for (final k in (x['coffres'] as List?) ?? const []) if (k is Map) CoffreReleve.depuis(Map<String, dynamic>.from(k))],
    );
  }

  /// Nom du fichier proposé à l'enregistrement.
  String get nomFichier => 'Releve-NTEMO-${periode.replaceAll('-', '')}.pdf';
}

const _mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/// « 2026-12 » → « Décembre 2026 ».
String libellePeriode(String periode) {
  final p = periode.split('-');
  if (p.length != 2) return periode;
  final m = int.tryParse(p[1]) ?? 0;
  if (m < 1 || m > 12) return periode;
  final nom = _mois[m - 1];
  return '${nom[0].toUpperCase()}${nom.substring(1)} ${p[0]}';
}
