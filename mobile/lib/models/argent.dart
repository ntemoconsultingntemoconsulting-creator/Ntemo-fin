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
  final List<CoffreClient> listeCoffres;
  /// Délai et frais de déblocage anticipé de l'EMF, nombre de coffres permis ; null si le compte n'est pas ouvert.
  final ConditionsCoffres? conditionsCoffres;

  const CompteClient({
    required this.ouvert,
    this.numero,
    this.solde = 0,
    this.coffres = 0,
    this.operations = const [],
    this.retraitsEnValidation = const [],
    this.operateur,
    this.mobileMoney = 'FERME',
    this.listeCoffres = const [],
    this.conditionsCoffres,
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
        listeCoffres: [for (final k in (x['liste_coffres'] as List? ?? const [])) CoffreClient.depuis(Map<String, dynamic>.from(k as Map))],
        conditionsCoffres: x['conditions_coffres'] == null
            ? null
            : ConditionsCoffres.depuis(Map<String, dynamic>.from(x['conditions_coffres'] as Map)),
      );

  int get total => solde + coffres;
  bool get aDesOperationsEnCours => operations.any((o) => o.enCours) || retraitsEnValidation.isNotEmpty;
  bool get mobileMoneyOuvert => mobileMoney != 'FERME' && operateur != null;
  CoffreClient? coffre(String id) {
    for (final k in listeCoffres) {
      if (k.id == id) return k;
    }
    return null;
  }

  /// Le client peut-il créer un coffre de plus avec son offre ?
  bool get peutCreerCoffre {
    final limite = conditionsCoffres?.limite;
    return ouvert && (limite == null || listeCoffres.length < limite);
  }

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

/// Catégories de coffre : code serveur, libellé et icône.
const categoriesCoffre = <String, String>{
  'MAISON': 'Maison',
  'ETUDES': 'Études',
  'VEHICULE': 'Véhicule',
  'VOYAGE': 'Voyage',
  'URGENCE': 'Urgence',
  'COMMERCE': 'Commerce',
  'FETE': 'Fête, mariage',
  'AUTRE': 'Autre projet',
};

/// Coffre d'épargne du client [COF-01..04].
class CoffreClient {
  final String id;
  final String nom;
  final String categorie;
  final int? objectif;
  /// Date de déblocage (AAAA-MM-JJ), facultative pour un coffre libre.
  final DateTime? dateCible;
  final bool bloque;
  /// Retrait possible sans frais : coffre non bloqué, ou date de déblocage arrivée.
  final bool libre;
  final int solde;
  final DemandeDeblocage? demande;
  /// Versement programmé depuis l'épargne [COF-02] ; null s'il n'y en a pas.
  final VersementProgramme? versement;

  const CoffreClient({
    required this.id,
    required this.nom,
    required this.categorie,
    this.objectif,
    this.dateCible,
    this.bloque = false,
    this.libre = true,
    this.solde = 0,
    this.demande,
    this.versement,
  });

  factory CoffreClient.depuis(Map<String, dynamic> x) => CoffreClient(
        id: x['id'] as String,
        nom: x['nom'] as String? ?? '',
        categorie: x['categorie'] as String? ?? 'AUTRE',
        objectif: (x['objectif'] as num?)?.toInt(),
        dateCible: DateTime.tryParse(x['date_cible'] as String? ?? ''),
        bloque: x['bloque'] == true,
        libre: x['libre'] != false,
        solde: (x['solde'] as num?)?.toInt() ?? 0,
        demande: x['demande'] == null ? null : DemandeDeblocage.depuis(Map<String, dynamic>.from(x['demande'] as Map)),
        versement: x['versement'] == null ? null : VersementProgramme.depuis(Map<String, dynamic>.from(x['versement'] as Map)),
      );

  /// Progression vers l'objectif, entre 0 et 1 ; null sans objectif.
  double? get progression => objectif == null || objectif == 0 ? null : (solde / objectif!).clamp(0, 1).toDouble();
  bool get objectifAtteint => objectif != null && solde >= objectif!;
  /// Bloqué et avant sa date : un retrait est un déblocage anticipé, avec délai et frais.
  bool get retraitAnticipe => !libre;
}

/// Jours de la semaine, du lundi (1) au dimanche (7).
const joursSemaine = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/// Jour du mois le plus tardif : il existe tous les mois, février compris (comme sur le serveur).
const jourMoisMax = 28;

/// Versement programmé de l'épargne vers un coffre [COF-02].
class VersementProgramme {
  final int montant;
  final bool hebdomadaire;
  /// Chaque semaine : 1 = lundi … 7 = dimanche. Chaque mois : 1 … 28.
  final int jour;
  final bool actif;
  final DateTime? prochaineDate;
  final DateTime? derniereDate;
  /// EFFECTUE, SOLDE_INSUFFISANT ou COMPTE_INDISPONIBLE.
  final String? dernierResultat;
  final int echecsConsecutifs;
  /// Arrêté après plusieurs échecs de suite : le client peut le réactiver.
  final bool suspendu;

  const VersementProgramme({
    required this.montant,
    required this.hebdomadaire,
    required this.jour,
    this.actif = true,
    this.prochaineDate,
    this.derniereDate,
    this.dernierResultat,
    this.echecsConsecutifs = 0,
    this.suspendu = false,
  });

  factory VersementProgramme.depuis(Map<String, dynamic> x) => VersementProgramme(
        montant: (x['montant'] as num?)?.toInt() ?? 0,
        hebdomadaire: x['frequence'] == 'HEBDOMADAIRE',
        jour: (x['jour'] as num?)?.toInt() ?? 1,
        actif: x['actif'] == true,
        prochaineDate: DateTime.tryParse(x['prochaine_date'] as String? ?? ''),
        derniereDate: DateTime.tryParse(x['derniere_date'] as String? ?? ''),
        dernierResultat: x['dernier_resultat'] as String?,
        echecsConsecutifs: (x['echecs_consecutifs'] as num?)?.toInt() ?? 0,
        suspendu: x['suspendu'] == true,
      );

  /// « Chaque lundi », « Le 5 de chaque mois ».
  String get rythme => rythmeVersement(hebdomadaire, jour);
  bool get dernierEchec => dernierResultat != null && dernierResultat != 'EFFECTUE';
}

String rythmeVersement(bool hebdomadaire, int jour) =>
    hebdomadaire ? 'Chaque ${joursSemaine[jour - 1].toLowerCase()}' : (jour == 1 ? 'Le 1er de chaque mois' : 'Le $jour de chaque mois');

/// Première échéance strictement après [apres] (même calcul que le serveur).
DateTime prochaineEcheance(bool hebdomadaire, int jour, DateTime apres) {
  final a = DateTime.utc(apres.year, apres.month, apres.day);
  if (hebdomadaire) {
    final ecart = (jour - a.weekday + 7) % 7;
    return a.add(Duration(days: ecart == 0 ? 7 : ecart));
  }
  final ceMois = DateTime.utc(a.year, a.month, jour);
  return ceMois.isAfter(a) ? ceMois : DateTime.utc(a.year, a.month + 1, jour);
}

/// Déblocage anticipé en attente du délai fixé par l'EMF [RG-08].
class DemandeDeblocage {
  final int montant;
  final int frais;
  final int net;
  final DateTime disponibleLe;
  const DemandeDeblocage({required this.montant, required this.frais, required this.net, required this.disponibleLe});
  factory DemandeDeblocage.depuis(Map<String, dynamic> x) => DemandeDeblocage(
        montant: (x['montant'] as num?)?.toInt() ?? 0,
        frais: (x['frais'] as num?)?.toInt() ?? 0,
        net: (x['net'] as num?)?.toInt() ?? 0,
        disponibleLe: DateTime.tryParse(x['disponible_le'] as String? ?? '')?.toLocal() ?? DateTime.now(),
      );
}

class ConditionsCoffres {
  final int delaiJours;
  final double fraisPct;
  /// Nombre maximum de coffres ; null = illimité.
  final int? limite;
  const ConditionsCoffres({this.delaiJours = 7, this.fraisPct = 0, this.limite = 3});
  factory ConditionsCoffres.depuis(Map<String, dynamic> x) => ConditionsCoffres(
        delaiJours: (x['delai_jours'] as num?)?.toInt() ?? 7,
        fraisPct: (x['frais_pct'] as num?)?.toDouble() ?? 0,
        limite: (x['limite'] as num?)?.toInt(),
      );

  /// Mêmes frais que le serveur : arrondis au franc le plus proche.
  int fraisAnticipe(int montant) => (montant * fraisPct / 100).round();
}
