/// Offre d'abonnement publiée par NTÊMO (collection `offres`) [FAC-01].
class OffreAbonnement {
  final String code;
  final String nom;
  final String description;
  final int prixMensuelHt;
  final String cible;
  final int ordre;

  /// Droits de l'offre : booléen (oui/non) ou limite (nombre, 0 = interdit, null = illimité).
  final Map<String, Object?> droits;

  const OffreAbonnement({
    required this.code,
    required this.nom,
    required this.description,
    required this.prixMensuelHt,
    this.cible = 'PARTICULIER',
    this.ordre = 0,
    this.droits = const {},
  });

  factory OffreAbonnement.depuis(String id, Map<String, dynamic> x) => OffreAbonnement(
        code: x['code'] as String? ?? id,
        nom: x['nom'] as String? ?? id,
        description: x['description'] as String? ?? '',
        prixMensuelHt: (x['prix_mensuel_ht'] as num?)?.round() ?? 0,
        cible: x['cible'] as String? ?? 'PARTICULIER',
        ordre: (x['ordre'] as num?)?.toInt() ?? 0,
        droits: Map<String, Object?>.from(x['droits'] as Map? ?? const {}),
      );

  bool get gratuite => prixMensuelHt == 0;

  /// Prix TTC arrondi au franc.
  int prixTtc(double tauxTva) => (prixMensuelHt * (1 + tauxTva)).round();
}

/// TVA congolaise par défaut : 18 % majorée des centimes additionnels, soit 18,9 %.
const tauxTvaParDefaut = 0.189;

/// Droits montrés au client, dans l'ordre, avec leur libellé et leur nature.
const droitsAffiches = <(String, String, bool)>[
  // (code, libellé, est une limite)
  ('COFFRES_MAX', 'Coffres d’épargne', true),
  ('PARTICIPER_TONTINE', 'Participer à une tontine', false),
  ('PARTICIPER_COLLECTE', 'Participer à une collecte', false),
  ('CREER_TONTINE_MAX', 'Tontines créées', true),
  ('RAPPELS_AUTO_MEMBRES', 'Rappels automatiques aux membres', false),
  ('RELEVES_TELECHARGEABLES', 'Relevés téléchargeables', false),
  ('STATS_AVANCEES', 'Statistiques et objectifs avancés', false),
  ('SUPPORT_PRIORITAIRE', 'Service client prioritaire', false),
];

/// Le droit est-il accordé, et comment le dire : « 3 », « Illimité », null (oui/non).
(bool, String?) lireDroit(OffreAbonnement o, String code, bool limite) {
  if (!o.droits.containsKey(code)) return (false, null);
  final v = o.droits[code];
  if (!limite) return (v == true, null);
  if (v == null) return (true, 'Illimité');
  if (v is num && v > 0) return (true, '${v.toInt()}');
  return (false, null);
}
