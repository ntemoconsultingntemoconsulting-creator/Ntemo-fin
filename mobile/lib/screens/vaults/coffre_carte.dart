import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

/// Icône de chaque catégorie de coffre.
IconData iconeCoffre(String categorie) => switch (categorie) {
  'MAISON' => AppIcones.accueil,
  'ETUDES' => AppIcones.etudes,
  'VEHICULE' => AppIcones.voiture,
  'VOYAGE' => AppIcones.voyage,
  'URGENCE' => AppIcones.garantie,
  'COMMERCE' => AppIcones.agence,
  'FETE' => AppIcones.fete,
  _ => AppIcones.coffre,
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

/// Couleur de la réussite (objectif atteint).
const vertReussite = Color(0xFF14743F);

/// État du coffre en quelques mots : bloqué jusqu'à une date, libre, déblocage en cours.
String etatCoffre(CoffreClient k) {
  if (k.demande != null) return 'Déblocage en cours · disponible le ${jourLisible(k.demande!.disponibleLe)}';
  if (k.bloque && !k.libre) return 'Bloqué jusqu’au ${jourLisible(k.dateCible!)}';
  if (k.dateCible != null) return 'Échéance : ${jourLisible(k.dateCible!)}';
  return 'Libre : retirable à tout moment';
}

/// Pastille de la catégorie (icône sur fond teinté).
class PastilleCoffre extends StatelessWidget {
  final String categorie;
  final double taille;
  const PastilleCoffre({super.key, required this.categorie, this.taille = 44});

  @override
  Widget build(BuildContext context) => TuileIcone(icone: iconeCoffre(categorie), couleur: couleurCoffre(categorie), taille: taille);
}

/// Barre de progression vers l'objectif (se remplit à l'affichage).
class BarreObjectif extends StatelessWidget {
  final double valeur;
  final Color couleur;
  final Color fond;
  const BarreObjectif({super.key, required this.valeur, required this.couleur, this.fond = AppColors.line});

  @override
  Widget build(BuildContext context) => BarreProgression(valeur: valeur, couleur: couleur, fond: fond);
}

/// Coffre résumé : catégorie, nom, état, montant épargné et progression vers l'objectif.
class CoffreCarte extends StatelessWidget {
  final CoffreClient coffre;
  final VoidCallback? onTap;
  const CoffreCarte({super.key, required this.coffre, this.onTap});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final p = k.progression;
    final couleur = k.objectifAtteint ? vertReussite : couleurCoffre(k.categorie);
    final bloque = k.bloque && !k.libre;
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpace.m),
      child: CarteTouchable(
        annonce: _annonce(k),
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                PastilleCoffre(categorie: k.categorie),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(k.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface)),
                      vGap(3),
                      Row(
                        children: [
                          if (k.demande != null)
                            const Padding(padding: EdgeInsets.only(right: 4), child: Icon(AppIcones.enAttente, size: 14, color: Color(0xFFB85C00)))
                          else if (bloque)
                            Padding(padding: EdgeInsets.only(right: 4), child: Icon(AppIcones.cadenas, size: 14, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                          Flexible(
                            child: Text(etatCoffre(k), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                Icon(AppIcones.suivant, color: Theme.of(context).colorScheme.onSurfaceVariant, size: 18),
              ],
            ),
            vGap(AppSpace.l),
            Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Flexible(
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Text.rich(TextSpan(children: [
                      TextSpan(text: fcfa(k.solde), style: AppTexte.montant(19)),
                      if (k.objectif != null) TextSpan(text: '  sur ${fcfa(k.objectif!)}', style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                    ])),
                  ),
                ),
                if (p != null) ...[
                  const SizedBox(width: AppSpace.s),
                  Text(
                    k.objectifAtteint ? 'Objectif atteint' : '${(p * 100).floor()} %',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: couleur),
                  ),
                ],
              ],
            ),
            if (p != null) ...[vGap(AppSpace.m), BarreObjectif(valeur: p, couleur: couleur)],
          ],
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
