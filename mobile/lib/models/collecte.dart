// Collectes (mariage, deuil, église…) vues par le client [COT-01..06]. Tout vient du serveur.

const categoriesCollecte = {
  'MARIAGE': 'Mariage',
  'DEUIL': 'Deuil',
  'EGLISE': 'Église',
  'ASSOCIATION': 'Association',
  'PROJET': 'Projet',
  'URGENCE': 'Urgence',
};

const statutsCollecte = {
  'OUVERTE': 'Ouverte',
  'CLOTUREE': 'Close',
  'SOLDEE': 'Soldée',
  'ANNULEE': 'Annulée',
};

const statutsRetrait = {
  'DEMANDE': 'Demandé',
  'VALIDE_TRESORIER': 'Attend le validateur',
  'VALIDE': 'Attend l’établissement',
  'REJETE': 'Refusé',
  'EXECUTE': 'Payé',
};

DateTime? _jour(Object? v) => v is String ? DateTime.tryParse(v) : null;
int _int(Object? v) => (v as num?)?.toInt() ?? 0;

class ContributionCollecte {
  final String nom;
  final int montant;
  final DateTime? date;
  final bool moi;
  final bool anonyme;
  const ContributionCollecte({required this.nom, required this.montant, this.date, this.moi = false, this.anonyme = false});

  factory ContributionCollecte.depuis(Map<String, dynamic> x) => ContributionCollecte(
        nom: x['nom'] as String? ?? '',
        montant: _int(x['montant']),
        date: _jour(x['date'])?.toLocal(),
        moi: x['moi'] == true,
        anonyme: x['anonyme'] == true,
      );
}

class ValidationRetraitCollecte {
  final String nom;
  final String role;
  const ValidationRetraitCollecte({required this.nom, required this.role});
}

class RetraitCollecte {
  final String id;
  /// Net versé au trésorier.
  final int montant;
  final int commission;
  final String motif;
  final String beneficiaire;
  final String statut;
  final DateTime? date;
  final String? motifRejet;
  final List<ValidationRetraitCollecte> validations;
  final bool aDecider;

  const RetraitCollecte({
    required this.id,
    required this.montant,
    required this.commission,
    required this.motif,
    required this.beneficiaire,
    required this.statut,
    this.date,
    this.motifRejet,
    this.validations = const [],
    this.aDecider = false,
  });

  bool get enCours => statut == 'DEMANDE' || statut == 'VALIDE_TRESORIER' || statut == 'VALIDE';

  factory RetraitCollecte.depuis(Map<String, dynamic> x) => RetraitCollecte(
        id: x['id'] as String,
        montant: _int(x['montant']),
        commission: _int(x['commission']),
        motif: x['motif'] as String? ?? '',
        beneficiaire: x['beneficiaire'] as String? ?? '',
        statut: x['statut'] as String? ?? '',
        date: _jour(x['date'])?.toLocal(),
        motifRejet: x['motif_rejet'] as String?,
        validations: ((x['validations'] as List?) ?? const [])
            .map((v) => Map<String, dynamic>.from(v as Map))
            .map((v) => ValidationRetraitCollecte(nom: v['nom'] as String? ?? '', role: v['role'] as String? ?? ''))
            .toList(),
        aDecider: x['a_decider'] == true,
      );
}

class Collecte {
  final String id;
  final String titre;
  final String? description;
  final String categorie;
  final String statut;
  final bool ouverte;
  final String createurNom;
  final String tresorier;
  final String validateur;

  /// TRESORIER, VALIDATEUR ou CONTRIBUTEUR.
  final String role;
  final int? objectif;
  final DateTime? dateCloture;
  final bool afficherMontants;
  final String codeInvitation;
  final num tauxCommission;

  /// Total collecté ; null si le créateur l'a masqué aux contributeurs.
  final int? total;
  final int? progression;

  /// Argent disponible ; seulement pour le trésorier et le validateur.
  final int? solde;
  final int nbContributeurs;
  final int mesContributions;
  final List<ContributionCollecte> contributions;
  final List<RetraitCollecte> retraits;
  final bool peutRetirer;
  final bool peutCloturer;

  const Collecte({
    required this.id,
    required this.titre,
    this.description,
    required this.categorie,
    required this.statut,
    required this.ouverte,
    required this.createurNom,
    required this.tresorier,
    required this.validateur,
    required this.role,
    this.objectif,
    this.dateCloture,
    this.afficherMontants = true,
    required this.codeInvitation,
    this.tauxCommission = 1,
    this.total,
    this.progression,
    this.solde,
    this.nbContributeurs = 0,
    this.mesContributions = 0,
    this.contributions = const [],
    this.retraits = const [],
    this.peutRetirer = false,
    this.peutCloturer = false,
  });

  bool get estTresorier => role == 'TRESORIER';
  bool get estValidateur => role == 'VALIDATEUR';
  bool get responsable => estTresorier || estValidateur;
  List<RetraitCollecte> get aDecider => retraits.where((r) => r.aDecider).toList();
  RetraitCollecte? get retraitEnCours => retraits.where((r) => r.enCours).firstOrNull;

  factory Collecte.depuis(Map<String, dynamic> x) => Collecte(
        id: x['id'] as String,
        titre: x['titre'] as String? ?? '',
        description: x['description'] as String?,
        categorie: x['categorie'] as String? ?? '',
        statut: x['statut'] as String? ?? '',
        ouverte: x['ouverte'] == true,
        createurNom: x['createur_nom'] as String? ?? '',
        tresorier: x['tresorier'] as String? ?? '',
        validateur: x['validateur'] as String? ?? '',
        role: x['role'] as String? ?? 'CONTRIBUTEUR',
        objectif: (x['montant_objectif'] as num?)?.toInt(),
        dateCloture: _jour(x['date_cloture']),
        afficherMontants: x['afficher_montants'] != false,
        codeInvitation: x['code_invitation'] as String? ?? '',
        tauxCommission: (x['taux_commission'] as num?) ?? 1,
        total: (x['total'] as num?)?.toInt(),
        progression: (x['progression'] as num?)?.toInt(),
        solde: (x['solde'] as num?)?.toInt(),
        nbContributeurs: _int(x['nb_contributeurs']),
        mesContributions: _int(x['mes_contributions']),
        contributions: ((x['contributions'] as List?) ?? const []).map((c) => ContributionCollecte.depuis(Map<String, dynamic>.from(c as Map))).toList(),
        retraits: ((x['retraits'] as List?) ?? const []).map((r) => RetraitCollecte.depuis(Map<String, dynamic>.from(r as Map))).toList(),
        peutRetirer: x['peut_retirer'] == true,
        peutCloturer: x['peut_cloturer'] == true,
      );
}

/// Collecte vue avec son code, avant de contribuer.
class ApercuCollecte {
  final String id;
  final String titre;
  final String? description;
  final String categorie;
  final String createurNom;
  final String tresorier;
  final bool ouverte;
  final int? objectif;
  final DateTime? dateCloture;
  final int? total;
  final int? progression;
  final bool dejaMembre;

  const ApercuCollecte({
    required this.id,
    required this.titre,
    this.description,
    required this.categorie,
    required this.createurNom,
    required this.tresorier,
    required this.ouverte,
    this.objectif,
    this.dateCloture,
    this.total,
    this.progression,
    this.dejaMembre = false,
  });

  factory ApercuCollecte.depuis(Map<String, dynamic> x) => ApercuCollecte(
        id: x['id'] as String,
        titre: x['titre'] as String? ?? '',
        description: x['description'] as String?,
        categorie: x['categorie'] as String? ?? '',
        createurNom: x['createur_nom'] as String? ?? '',
        tresorier: x['tresorier'] as String? ?? '',
        ouverte: x['ouverte'] == true,
        objectif: (x['montant_objectif'] as num?)?.toInt(),
        dateCloture: _jour(x['date_cloture']),
        total: (x['total'] as num?)?.toInt(),
        progression: (x['progression'] as num?)?.toInt(),
        dejaMembre: x['deja_membre'] == true,
      );
}

/// Commission de l'établissement sur un retrait (arrondie au franc, comme le serveur).
int commissionRetrait(int montant, num taux) => (montant * taux / 100).round();
