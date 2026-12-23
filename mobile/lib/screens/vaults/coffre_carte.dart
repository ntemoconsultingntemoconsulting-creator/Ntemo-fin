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

/// Couleur de chaque catégorie : reconnaître un coffre d'un coup d'œil.
/// Toutes assez foncées pour une icône lisible sur leur fond clair.
Color couleurCoffre(String categorie) => switch (categorie) {
  'MAISON' => AppColors.blue,
  'ETUDES' => const Color(0xFF6A3FD0),
  'VEHICULE' => const Color(0xFF00796B),
  'VOYAGE' => const Color(0xFFB85C00),
  'URGENCE' => const Color(0xFFC62828),
  'COMMERCE' => AppColors.green,
  'FETE' => const Color(0xFFAD1457),
  _ => AppColors.navy,
};

/// Dégradé des en-têtes des coffres : le vert de l'épargne.
const degradeCoffres = [Color(0xFF0B5E1F), AppColors.green, Color(0xFF2E9E3A)];

/// Couleur de la réussite (objectif atteint).
const vertReussite = Color(0xFF14743F);

/// État du coffre en quelques mots : bloqué jusqu'à une date, libre, déblocage en cours.
String etatCoffre(CoffreClient k) {
  if (k.demande != null) return 'Déblocage en cours · disponible le ${jourLisible(k.demande!.disponibleLe)}';
  if (k.bloque && !k.libre) return 'Bloqué jusqu’au ${jourLisible(k.dateCible!)}';
  if (k.dateCible != null) return 'Échéance : ${jourLisible(k.dateCible!)}';
  return 'Libre : retirable à tout moment';
}

/// Pastille ronde de la catégorie (icône sur fond teinté).
class PastilleCoffre extends StatelessWidget {
  final String categorie;
  final double taille;
  const PastilleCoffre({super.key, required this.categorie, this.taille = 44});

  @override
  Widget build(BuildContext context) {
    final c = couleurCoffre(categorie);
    return Container(
      width: taille,
      height: taille,
      decoration: BoxDecoration(color: c.withValues(alpha: .11), borderRadius: BorderRadius.circular(taille * .32)),
      child: Icon(iconeCoffre(categorie), color: c, size: taille * .5),
    );
  }
}

/// Barre de progression arrondie vers l'objectif.
class BarreObjectif extends StatelessWidget {
  final double valeur;
  final Color couleur;
  final Color fond;
  const BarreObjectif({super.key, required this.valeur, required this.couleur, this.fond = AppColors.line});

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: ClipRRect(
      borderRadius: BorderRadius.circular(6),
      child: LinearProgressIndicator(value: valeur, minHeight: 8, backgroundColor: fond, color: couleur),
    ),
  );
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
    final couleur = k.objectifAtteint ? vertReussite : couleurCoffre(k.categorie);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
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
            borderRadius: BorderRadius.circular(20),
            side: const BorderSide(color: AppColors.line),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      PastilleCoffre(categorie: k.categorie),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              k.nom,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.ink),
                            ),
                            vGap(2),
                            Row(
                              children: [
                                if (k.demande != null)
                                  const Padding(
                                    padding: EdgeInsets.only(right: 4),
                                    child: Icon(Icons.hourglass_top_rounded, size: 13, color: Color(0xFFB85C00)),
                                  )
                                else if (k.bloque && !k.libre)
                                  const Padding(
                                    padding: EdgeInsets.only(right: 4),
                                    child: Icon(Icons.lock_rounded, size: 13, color: AppColors.muted),
                                  ),
                                Flexible(
                                  child: Text(
                                    etatCoffre(k),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 12, color: AppColors.muted),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                    ],
                  ),
                  vGap(14),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Flexible(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: Alignment.centerLeft,
                          child: Text(
                            fcfa(k.solde),
                            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.ink),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      if (k.objectif != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 2),
                          child: Text(
                            'sur ${fcfa(k.objectif!)}',
                            style: const TextStyle(fontSize: 12, color: AppColors.muted),
                          ),
                        ),
                    ],
                  ),
                  if (p != null) ...[
                    vGap(10),
                    Row(
                      children: [
                        Expanded(
                          child: BarreObjectif(valeur: p, couleur: couleur),
                        ),
                        const SizedBox(width: 10),
                        Text(
                          k.objectifAtteint ? 'Objectif atteint' : '${(p * 100).floor()} %',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: couleur),
                        ),
                      ],
                    ),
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
