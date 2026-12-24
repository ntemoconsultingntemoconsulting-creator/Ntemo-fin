// Tontines vues par le client, telles que renvoyées par le serveur (clientTontines, clientCreerTontine…).

int _n(Object? v) => (v as num?)?.toInt() ?? 0;
Map<String, dynamic> _m(Object? v) => Map<String, dynamic>.from(v as Map);
DateTime? _jour(Object? v) => v is String && v.length == 10 ? DateTime.tryParse(v) : null;

const frequencesTontine = {'HEBDOMADAIRE': 'Chaque semaine', 'QUINZAINE': 'Toutes les deux semaines', 'MENSUELLE': 'Chaque mois'};
const statutsTontine = {'RECRUTEMENT': 'En préparation', 'EN_COURS': 'En cours', 'TERMINEE': 'Terminée', 'ANNULEE': 'Annulée'};

/// Liste des tontines du client et son droit d'en créer.
class TontinesClient {
  final bool peutCreer;
  /// Nombre de tontines que l'offre permet de créer à la fois ; null = illimité.
  final int? creerMax;
  final int penaliteRetardPct;
  final int delaiGraceJours;
  final List<Tontine> tontines;
  /// Invitations reçues sur le numéro du client, en attente de sa réponse.
  final List<ApercuTontine> invitations;

  const TontinesClient({
    this.peutCreer = false,
    this.creerMax,
    this.penaliteRetardPct = 5,
    this.delaiGraceJours = 2,
    this.tontines = const [],
    this.invitations = const [],
  });

  factory TontinesClient.depuis(Map<String, dynamic> x) {
    final r = x['regles'] == null ? const <String, dynamic>{} : _m(x['regles']);
    return TontinesClient(
      peutCreer: x['peut_creer'] == true,
      creerMax: (x['creer_max'] as num?)?.toInt(),
      penaliteRetardPct: _n(r['penalite_retard_pct'] ?? 5),
      delaiGraceJours: _n(r['delai_grace_jours'] ?? 2),
      tontines: [for (final t in (x['tontines'] as List? ?? const [])) Tontine.depuis(_m(t))],
      invitations: [for (final i in (x['invitations'] as List? ?? const [])) ApercuTontine.depuis(_m(i))],
    );
  }

  Tontine? tontine(String id) {
    for (final t in tontines) {
      if (t.id == id) return t;
    }
    return null;
  }

  /// Cotisation la plus urgente parmi les tontines en cours (pour l'accueil).
  ({Tontine tontine, CotisationDue cotisation})? get prochaineCotisation {
    ({Tontine tontine, CotisationDue cotisation})? meilleure;
    for (final t in tontines) {
      final c = t.moi?.prochaineCotisation;
      if (c == null || t.statut != 'EN_COURS') continue;
      if (meilleure == null || c.date.compareTo(meilleure.cotisation.date) < 0) meilleure = (tontine: t, cotisation: c);
    }
    return meilleure;
  }
}

class Tontine {
  final String id;
  final String nom;
  final String? description;
  /// RECRUTEMENT, EN_COURS, TERMINEE, ANNULEE.
  final String statut;
  final String createurNom;
  final bool estCreateur;
  final bool estMembre;
  final bool demandeEnAttente;
  final int cotisation;
  final String frequence;
  final int nbMembres;
  final DateTime? dateDebut;
  /// FIXE (ordre d'arrivée) ou TIRAGE (tirage au sort au démarrage).
  final String modeOrdre;
  final String? graineTirage;
  final int garantie;
  final double tauxCommission;
  final int penaliteRetard;
  final int delaiGraceJours;
  /// Nombre de retards au-delà duquel le créateur peut exclure un membre pas encore servi.
  final int nbRetardsAvantExclusion;
  /// Cagnotte du tour en cours : elle diminue quand un membre est exclu.
  final int cagnotte;
  final int netParTour;
  /// Code à partager ; seulement pour les membres.
  final String? codeInvitation;
  final int? tourCourant;
  final List<MembreTontine> membres;
  /// Demandes en attente ; seulement pour le créateur.
  final List<DemandeTontine> demandes;
  /// Invitations par numéro envoyées par le créateur, sans réponse pour l'instant.
  final List<InvitationEnvoyee> invitations;
  final List<TourTontine> tours;
  final MaPlace? moi;
  /// Membres qui cumulent les retards : le créateur décide de les exclure ou de les garder.
  final List<ExclusionProposee> exclusionsProposees;
  /// Membres déjà servis signalés à l'établissement (créateur seulement).
  final List<CasEmf> casEmf;

  const Tontine({
    required this.id,
    required this.nom,
    this.description,
    required this.statut,
    required this.createurNom,
    this.estCreateur = false,
    this.estMembre = false,
    this.demandeEnAttente = false,
    required this.cotisation,
    required this.frequence,
    required this.nbMembres,
    this.dateDebut,
    this.modeOrdre = 'FIXE',
    this.graineTirage,
    required this.garantie,
    this.tauxCommission = 0,
    this.penaliteRetard = 0,
    this.delaiGraceJours = 0,
    this.nbRetardsAvantExclusion = 3,
    this.cagnotte = 0,
    this.netParTour = 0,
    this.codeInvitation,
    this.tourCourant,
    this.membres = const [],
    this.demandes = const [],
    this.invitations = const [],
    this.tours = const [],
    this.moi,
    this.exclusionsProposees = const [],
    this.casEmf = const [],
  });

  factory Tontine.depuis(Map<String, dynamic> x) => Tontine(
        id: x['id'] as String,
        nom: x['nom'] as String? ?? '',
        description: x['description'] as String?,
        statut: x['statut'] as String? ?? 'RECRUTEMENT',
        createurNom: x['createur_nom'] as String? ?? '',
        estCreateur: x['est_createur'] == true,
        estMembre: x['est_membre'] == true,
        demandeEnAttente: x['demande_en_attente'] == true,
        cotisation: _n(x['montant_cotisation']),
        frequence: x['frequence'] as String? ?? 'MENSUELLE',
        nbMembres: _n(x['nb_membres']),
        dateDebut: _jour(x['date_debut']),
        modeOrdre: x['mode_ordre'] as String? ?? 'FIXE',
        graineTirage: x['graine_tirage'] as String?,
        garantie: _n(x['montant_garantie']),
        tauxCommission: (x['taux_commission'] as num?)?.toDouble() ?? 0,
        penaliteRetard: _n(x['penalite_retard']),
        delaiGraceJours: _n(x['delai_grace_jours']),
        nbRetardsAvantExclusion: _n(x['nb_retards_avant_exclusion'] ?? 3),
        cagnotte: _n(x['cagnotte']),
        netParTour: _n(x['net_par_tour']),
        codeInvitation: x['code_invitation'] as String?,
        tourCourant: (x['tour_courant'] as num?)?.toInt(),
        membres: [for (final m in (x['membres'] as List? ?? const [])) MembreTontine.depuis(_m(m))],
        demandes: [for (final d in (x['demandes'] as List? ?? const [])) DemandeTontine.depuis(_m(d))],
        invitations: [for (final i in (x['invitations'] as List? ?? const [])) InvitationEnvoyee.depuis(_m(i))],
        tours: [for (final t in (x['tours'] as List? ?? const [])) TourTontine.depuis(_m(t))],
        moi: x['moi'] == null ? null : MaPlace.depuis(_m(x['moi'])),
        exclusionsProposees: [for (final e in (x['exclusions_proposees'] as List? ?? const [])) ExclusionProposee.depuis(_m(e))],
        casEmf: [for (final c in (x['cas_emf'] as List? ?? const [])) CasEmf.depuis(_m(c))],
      );

  bool get enRecrutement => statut == 'RECRUTEMENT';
  bool get enCours => statut == 'EN_COURS';
  bool get toutesGarantiesVersees => membres.every((m) => m.garantieVersee);
  /// Le créateur peut démarrer : au moins 3 membres, toutes les garanties versées.
  bool get peutDemarrer => estCreateur && enRecrutement && membres.length >= 3 && toutesGarantiesVersees;
  /// Nombre de tours du cycle (un membre exclu n'a plus de tour).
  int get nbTours => tours.isNotEmpty ? tours.length : nbMembres;
}

class ExclusionProposee {
  final String uid;
  final String nom;
  final int incidents;
  const ExclusionProposee({required this.uid, required this.nom, required this.incidents});
  factory ExclusionProposee.depuis(Map<String, dynamic> x) =>
      ExclusionProposee(uid: x['uid'] as String, nom: x['nom'] as String? ?? '', incidents: _n(x['incidents']));
}

class CasEmf {
  final String nom;
  final int incidents;
  final DateTime? le;
  const CasEmf({required this.nom, required this.incidents, this.le});
  factory CasEmf.depuis(Map<String, dynamic> x) => CasEmf(nom: x['nom'] as String? ?? '', incidents: _n(x['incidents']), le: _jour(x['le']));
}

class MembreTontine {
  final String nom;
  final int rang;
  final bool estMoi;
  final bool estCreateur;
  final bool garantieVersee;
  /// Statut de sa cotisation pour le tour en cours (PAYEE, A_PAYER, EN_RETARD…) ; null hors cycle.
  final String? cotisationTourCourant;
  final int retards;
  /// Retards, même rattrapés ou payés par la garantie : ils comptent pour l'exclusion.
  final int incidents;
  final bool exclu;

  const MembreTontine({
    required this.nom,
    required this.rang,
    this.estMoi = false,
    this.estCreateur = false,
    this.garantieVersee = false,
    this.cotisationTourCourant,
    this.retards = 0,
    this.incidents = 0,
    this.exclu = false,
  });

  factory MembreTontine.depuis(Map<String, dynamic> x) => MembreTontine(
        nom: x['nom'] as String? ?? '',
        rang: _n(x['rang']),
        estMoi: x['est_moi'] == true,
        estCreateur: x['est_createur'] == true,
        garantieVersee: x['garantie_versee'] == true,
        cotisationTourCourant: x['cotisation_tour_courant'] as String?,
        retards: _n(x['retards']),
        incidents: _n(x['incidents']),
        exclu: x['exclu'] == true,
      );
}

class DemandeTontine {
  final String uid;
  final String nom;
  final String telephone;
  const DemandeTontine({required this.uid, required this.nom, required this.telephone});
  factory DemandeTontine.depuis(Map<String, dynamic> x) =>
      DemandeTontine(uid: x['uid'] as String, nom: x['nom'] as String? ?? '', telephone: x['telephone'] as String? ?? '');
}

class TourTontine {
  final int numero;
  final DateTime date;
  final String beneficiaire;
  final bool estMoi;
  /// A_VENIR, EN_COLLECTE, EN_DEFAUT, COMPLET, VERSE.
  final String statut;
  final int net;
  final int collecte;

  const TourTontine({required this.numero, required this.date, required this.beneficiaire, this.estMoi = false, required this.statut, this.net = 0, this.collecte = 0});

  factory TourTontine.depuis(Map<String, dynamic> x) => TourTontine(
        numero: _n(x['numero']),
        date: _jour(x['date']) ?? DateTime(2000),
        beneficiaire: x['beneficiaire'] as String? ?? '',
        estMoi: x['est_moi'] == true,
        statut: x['statut'] as String? ?? 'A_VENIR',
        net: _n(x['net']),
        collecte: _n(x['collecte']),
      );
}

class CotisationDue {
  final int tour;
  final String date;
  final String dateLimite;
  /// A_PAYER, EN_RETARD, A_VENIR.
  final String statut;
  final bool payable;

  const CotisationDue({required this.tour, required this.date, required this.dateLimite, required this.statut, required this.payable});

  factory CotisationDue.depuis(Map<String, dynamic> x) => CotisationDue(
        tour: _n(x['tour']),
        date: x['date'] as String,
        dateLimite: x['date_limite'] as String,
        statut: x['statut'] as String,
        payable: x['payable'] == true,
      );

  DateTime get jour => DateTime.parse(date);
  DateTime get limite => DateTime.parse(dateLimite);
}

/// Situation du client dans une tontine dont il est membre.
class MaPlace {
  final int rang;
  final int garantie;
  final int garantieAVerser;
  final CotisationDue? prochaineCotisation;
  final TourTontine? monTour;
  final int retards;
  final int penalitesDues;
  final int incidents;
  /// Exclu après des retards répétés : ne cotise plus, garantie rendue en fin de cycle.
  final bool exclu;
  /// Prélèvement automatique des cotisations sur l'épargne.
  final bool prelevementAuto;
  /// Retards répétés après avoir reçu sa cagnotte : cas transmis à l'établissement.
  final bool casEmf;

  const MaPlace({
    required this.rang,
    this.garantie = 0,
    this.garantieAVerser = 0,
    this.prochaineCotisation,
    this.monTour,
    this.retards = 0,
    this.penalitesDues = 0,
    this.incidents = 0,
    this.exclu = false,
    this.prelevementAuto = false,
    this.casEmf = false,
  });

  factory MaPlace.depuis(Map<String, dynamic> x) {
    final t = x['mon_tour'] == null ? null : _m(x['mon_tour']);
    return MaPlace(
      rang: _n(x['rang']),
      garantie: _n(x['garantie']),
      garantieAVerser: _n(x['garantie_a_verser']),
      prochaineCotisation: x['prochaine_cotisation'] == null ? null : CotisationDue.depuis(_m(x['prochaine_cotisation'])),
      monTour: t == null
          ? null
          : TourTontine(numero: _n(t['numero']), date: _jour(t['date']) ?? DateTime(2000), beneficiaire: '', estMoi: true, statut: t['statut'] as String? ?? 'A_VENIR', net: _n(t['net'])),
      retards: _n(x['retards']),
      penalitesDues: _n(x['penalites_dues']),
      incidents: _n(x['incidents']),
      exclu: x['exclu'] == true,
      prelevementAuto: x['prelevement_auto'] == true,
      casEmf: x['cas_emf'] == true,
    );
  }
}

/// Aperçu d'une tontine à partir de son code, avant de demander à la rejoindre.
class ApercuTontine {
  final String id;
  final String nom;
  final String? description;
  final String createurNom;
  final String statut;
  final int cotisation;
  final String frequence;
  final int nbMembres;
  final int nbInscrits;
  final String modeOrdre;
  final int garantie;
  final double tauxCommission;
  final int penaliteRetard;
  final int delaiGraceJours;
  final bool dejaMembre;
  final bool demandeEnAttente;
  /// Date de l'invitation, quand l'aperçu vient d'une invitation par numéro.
  final DateTime? inviteLe;

  const ApercuTontine({
    required this.id,
    required this.nom,
    this.description,
    required this.createurNom,
    required this.statut,
    required this.cotisation,
    required this.frequence,
    required this.nbMembres,
    required this.nbInscrits,
    required this.modeOrdre,
    required this.garantie,
    required this.tauxCommission,
    required this.penaliteRetard,
    required this.delaiGraceJours,
    this.dejaMembre = false,
    this.demandeEnAttente = false,
    this.inviteLe,
  });

  factory ApercuTontine.depuis(Map<String, dynamic> x) => ApercuTontine(
        id: x['id'] as String,
        nom: x['nom'] as String? ?? '',
        description: x['description'] as String?,
        createurNom: x['createur_nom'] as String? ?? '',
        statut: x['statut'] as String? ?? '',
        cotisation: _n(x['montant_cotisation']),
        frequence: x['frequence'] as String? ?? 'MENSUELLE',
        nbMembres: _n(x['nb_membres']),
        nbInscrits: _n(x['nb_inscrits']),
        modeOrdre: x['mode_ordre'] as String? ?? 'FIXE',
        garantie: _n(x['montant_garantie']),
        tauxCommission: (x['taux_commission'] as num?)?.toDouble() ?? 0,
        penaliteRetard: _n(x['penalite_retard']),
        delaiGraceJours: _n(x['delai_grace_jours']),
        dejaMembre: x['deja_membre'] == true,
        demandeEnAttente: x['demande_en_attente'] == true,
        inviteLe: _jour(x['invite_le']),
      );

  bool get ouverte => statut == 'RECRUTEMENT' && nbInscrits < nbMembres;
  int get cagnotte => cotisation * nbMembres;
}

/// Invitation envoyée par le créateur à un numéro, en attente de réponse.
class InvitationEnvoyee {
  final String telephone;
  final DateTime? inviteLe;
  const InvitationEnvoyee({required this.telephone, this.inviteLe});
  factory InvitationEnvoyee.depuis(Map<String, dynamic> x) =>
      InvitationEnvoyee(telephone: x['telephone'] as String? ?? '', inviteLe: _jour(x['invite_le']));
}
