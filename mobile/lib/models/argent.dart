/// Compte d'épargne du client tel que renvoyé par le serveur (clientCompte).
class CompteClient {
  final bool ouvert;
  final String? numero;
  final int solde;
  final int coffres;
  final List<OperationClient> operations;
  final List<RetraitEnValidation> retraitsEnValidation;
  /// Opérateur du numéro du client (MTN, AIRTEL) ; null si le mobile money n'est pas possible.
  final String? operateur;
  /// SIMULATEUR (émulateurs) ou FERME (en ligne, tant que les API des opérateurs ne sont pas branchées).
  final String mobileMoney;

  const CompteClient({
    required this.ouvert,
    this.numero,
    this.solde = 0,
    this.coffres = 0,
    this.operations = const [],
    this.retraitsEnValidation = const [],
    this.operateur,
    this.mobileMoney = 'FERME',
  });

  factory CompteClient.depuis(Map<String, dynamic> x) => CompteClient(
        ouvert: x['ouvert'] == true,
        numero: x['numero'] as String?,
        solde: (x['solde'] as num?)?.toInt() ?? 0,
        coffres: (x['coffres'] as num?)?.toInt() ?? 0,
        operations: [for (final o in (x['operations'] as List? ?? const [])) OperationClient.depuis(Map<String, dynamic>.from(o as Map))],
        retraitsEnValidation: [
          for (final v in (x['retraits_en_validation'] as List? ?? const [])) RetraitEnValidation.depuis(Map<String, dynamic>.from(v as Map)),
        ],
        operateur: x['operateur'] as String?,
        mobileMoney: x['mobile_money'] as String? ?? 'FERME',
      );

  int get total => solde + coffres;
  bool get aDesOperationsEnCours => operations.any((o) => o.enCours) || retraitsEnValidation.isNotEmpty;
  bool get mobileMoneyOuvert => mobileMoney != 'FERME' && operateur != null;
  OperationClient? operation(String id) {
    for (final o in operations) {
      if (o.id == id) return o;
    }
    return null;
  }
}

class OperationClient {
  final String id;
  final String libelle;
  final String type;
  /// EN_COURS, REUSSIE, ECHOUEE.
  final String statut;
  final int montant;
  final int frais;
  /// Effet sur l'épargne : positif = crédit, négatif = débit.
  final int effet;
  final String? operateur;
  final String? motif;
  final DateTime date;

  const OperationClient({
    required this.id,
    required this.libelle,
    required this.type,
    required this.statut,
    required this.montant,
    required this.frais,
    required this.effet,
    this.operateur,
    this.motif,
    required this.date,
  });

  factory OperationClient.depuis(Map<String, dynamic> x) => OperationClient(
        id: x['id'] as String,
        libelle: x['libelle'] as String? ?? '',
        type: x['type'] as String? ?? '',
        statut: x['statut'] as String? ?? 'EN_COURS',
        montant: (x['montant'] as num?)?.toInt() ?? 0,
        frais: (x['frais'] as num?)?.toInt() ?? 0,
        effet: (x['effet'] as num?)?.toInt() ?? 0,
        operateur: x['operateur'] as String?,
        motif: x['motif'] as String?,
        date: DateTime.tryParse(x['date'] as String? ?? '')?.toLocal() ?? DateTime.now(),
      );

  bool get enCours => statut == 'EN_COURS';
  bool get echouee => statut == 'ECHOUEE';
}

class RetraitEnValidation {
  final String id;
  final int montant;
  final DateTime demandeLe;
  const RetraitEnValidation({required this.id, required this.montant, required this.demandeLe});
  factory RetraitEnValidation.depuis(Map<String, dynamic> x) => RetraitEnValidation(
        id: x['id'] as String,
        montant: (x['montant'] as num?)?.toInt() ?? 0,
        demandeLe: DateTime.tryParse(x['demande_le'] as String? ?? '')?.toLocal() ?? DateTime.now(),
      );
}

/// Conditions d'un dépôt ou d'un retrait, avant confirmation (clientApercuArgent).
class ApercuArgent {
  final String operateur;
  final String numero;
  final int frais;
  final int? credit;
  final int? debit;
  final bool doubleValidation;
  final int? seuil;

  const ApercuArgent({required this.operateur, required this.numero, required this.frais, this.credit, this.debit, this.doubleValidation = false, this.seuil});

  factory ApercuArgent.depuis(Map<String, dynamic> x) => ApercuArgent(
        operateur: x['operateur'] as String,
        numero: x['numero'] as String? ?? '',
        frais: (x['frais'] as num?)?.toInt() ?? 0,
        credit: (x['credit'] as num?)?.toInt(),
        debit: (x['debit'] as num?)?.toInt(),
        doubleValidation: x['double_validation'] == true,
        seuil: (x['seuil'] as num?)?.toInt(),
      );
}
