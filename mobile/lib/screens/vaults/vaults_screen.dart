import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../identity/identity_screen.dart';
import 'coffre_carte.dart';
import 'coffre_screen.dart';
import 'nouveau_coffre_screen.dart';

/// Coffres d'épargne par objectif [COF-01..04] : total, liste, création.
class VaultsScreen extends StatelessWidget {
  const VaultsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    void ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

    if (c == null) {
      return AppPage(
        title: 'Mes coffres',
        child: Center(
          child: argent.erreur == null
              ? const CircularProgressIndicator()
              : Padding(padding: const EdgeInsets.all(16), child: appErreur(argent.erreur)),
        ),
      );
    }
    if (!c.ouvert) {
      return AppScrollPage(title: 'Mes coffres', children: [
        appCard(const EmptyState(
          icon: Icons.lock_outline,
          title: 'Compte pas encore ouvert',
          message: 'Vous pourrez créer vos coffres dès que votre établissement aura vérifié votre identité.',
        )),
        vGap(12),
        appButton('Vérifier mon identité', onPressed: () => ouvrir(const IdentityScreen())),
      ]);
    }

    final limite = c.conditionsCoffres?.limite;
    return AppScrollPage(
      title: 'Mes coffres',
      onRefresh: argent.rafraichir,
      bottom: c.peutCreerCoffre ? appButton('Nouveau coffre', onPressed: () => ouvrir(const NouveauCoffreScreen())) : null,
      children: [
        appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Total dans les coffres', style: TextStyle(color: AppColors.muted, fontSize: 12)),
          Text(fcfa(c.coffres), style: const TextStyle(color: AppColors.navy, fontSize: 26, fontWeight: FontWeight.w800)),
          Text(
            limite == null
                ? '${c.listeCoffres.length} coffre${c.listeCoffres.length > 1 ? 's' : ''}'
                : '${c.listeCoffres.length} coffre${c.listeCoffres.length > 1 ? 's' : ''} sur $limite permis par votre offre',
            style: const TextStyle(color: AppColors.muted, fontSize: 11),
          ),
        ])),
        sectionTitle('Mes objectifs'),
        if (c.listeCoffres.isEmpty)
          appCard(const EmptyState(
            icon: Icons.savings_outlined,
            title: 'Aucun coffre pour l’instant',
            message: 'Un coffre met de côté l’argent d’un projet : maison, études, voyage… Vous pouvez le bloquer jusqu’à une date pour ne pas y toucher.',
          ))
        else
          for (final k in c.listeCoffres) CoffreCarte(coffre: k, onTap: () => ouvrir(CoffreScreen(coffreId: k.id))),
        if (!c.peutCreerCoffre) ...[
          vGap(4),
          Text(
            'Votre offre permet $limite coffres à la fois. Clôturez un coffre vide pour en créer un autre.',
            style: const TextStyle(color: AppColors.muted, fontSize: 11),
          ),
        ],
        if (argent.erreur != null) ...[vGap(8), appErreur(argent.erreur)],
      ],
    );
  }
}
