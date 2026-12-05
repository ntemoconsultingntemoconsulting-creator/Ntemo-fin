import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/regles.dart';

/// Icône de chaque catégorie de coffre.
IconData iconeCoffre(String categorie) => switch (categorie) {
  'MAISON' => Icons.home_outlined,
  'ETUDES' => Icons.school_outlined,
  'VEHICULE' => Icons.directions_car_outlined,
  'VOYAGE' => Icons.flight_takeoff,
  'URGENCE' => Icons.health_and_safety_outlined,
  'COMMERCE' => Icons.storefront_outlined,
  'FETE' => Icons.celebration_outlined,
  _ => Icons.savings_outlined,
};

/// État du coffre en quelques mots : bloqué jusqu'à une date, libre, déblocage en cours.
String etatCoffre(CoffreClient k) {
  if (k.demande != null) return 'Déblocage en cours · disponible le ${jourLisible(k.demande!.disponibleLe)}';
  if (k.bloque && !k.libre) return 'Bloqué jusqu’au ${jourLisible(k.dateCible!)}';
  if (k.dateCible != null) return 'Échéance : ${jourLisible(k.dateCible!)}';
  return 'Libre : retirable à tout moment';
}

/// Coffre résumé : nom, montant épargné, progression vers l'objectif et état.
class CoffreCarte extends StatelessWidget {
  final CoffreClient coffre;
  final VoidCallback? onTap;
  const CoffreCarte({super.key, required this.coffre, this.onTap});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final p = k.progression;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      // Annoncé comme un bouton quand la carte ouvre le coffre (lecteur d'écran).
      child: Semantics(
        button: onTap != null,
        label: _annonce(k),
        // Les éléments internes sont remplacés par l'annonce : l'action d'ouverture est redonnée ici.
        onTap: onTap,
        excludeSemantics: true,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: const BorderSide(color: AppColors.line),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      CircleAvatar(
                        radius: 18,
                        backgroundColor: const Color(0xFFEAF5EF),
                        child: Icon(iconeCoffre(k.categorie), color: AppColors.green, size: 18),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              k.nom,
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.ink),
                            ),
                            Text(etatCoffre(k), style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                          ],
                        ),
                      ),
                      if (k.bloque && !k.libre) const Icon(Icons.lock_outline, size: 18, color: AppColors.muted),
                    ],
                  ),
                  vGap(10),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(
                        fcfa(k.solde),
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.navy),
                      ),
                      const Spacer(),
                      if (k.objectif != null)
                        Text('sur ${fcfa(k.objectif!)}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                    ],
                  ),
                  if (p != null) ...[
                    vGap(6),
                    ExcludeSemantics(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(4),
                        child: LinearProgressIndicator(
                          value: p,
                          minHeight: 6,
                          backgroundColor: AppColors.line,
                          color: k.objectifAtteint ? const Color(0xFF14743F) : AppColors.blue,
                        ),
                      ),
                    ),
                    if (k.objectifAtteint) ...[
                      vGap(4),
                      const Text(
                        'Objectif atteint',
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF14743F)),
                      ),
                    ],
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Ce que le lecteur d'écran annonce pour la carte entière.
String _annonce(CoffreClient k) => [
      'Coffre ${k.nom}',
      fcfa(k.solde),
      if (k.objectif != null) 'objectif ${fcfa(k.objectif!)}, atteint à ${((k.progression ?? 0) * 100).floor()} %',
      etatCoffre(k),
    ].join(', ');
