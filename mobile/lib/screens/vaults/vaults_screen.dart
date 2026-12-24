import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../services/argent_client.dart';
import '../identity/identity_screen.dart';
import 'coffre_carte.dart';
import 'coffre_screen.dart';
import 'nouveau_coffre_screen.dart';

/// Coffres d'épargne par objectif [COF-01..04] : total épargné, un coffre par projet, création.
class VaultsScreen extends StatelessWidget {
  const VaultsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    void ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
    // Ouvert depuis l'accueil (bouton) ou comme onglet : même écran, avec ou sans bouton retour.
    final pousse = ModalRoute.of(context)?.isFirst == false;

    Widget page(List<Widget> enfants, {bool creer = false}) => pousse
        ? AppScrollPage(title: 'Mes coffres', onRefresh: argent.rafraichir, children: enfants)
        : PageOnglet(
            titre: 'Mes coffres',
            onRefresh: argent.rafraichir,
            actionIcone: creer ? AppIcones.ajouter : null,
            actionLibelle: 'Créer un coffre',
            onAction: creer ? () => ouvrir(const NouveauCoffreScreen()) : null,
            children: enfants,
          );

    if (c == null) {
      return page([
        Padding(
          padding: const EdgeInsets.only(top: 80),
          child: Center(child: argent.erreur == null ? const CircularProgressIndicator() : appErreur(argent.erreur)),
        ),
      ]);
    }
    if (!c.ouvert) {
      return page([
        appCard(const EmptyState(
          icon: AppIcones.cadenas,
          title: 'Compte pas encore ouvert',
          message: 'Vous pourrez créer vos coffres dès que votre établissement aura vérifié votre identité.',
        )),
        vGap(AppSpace.m),
        appButton('Vérifier mon identité', onPressed: () => ouvrir(const IdentityScreen())),
      ]);
    }

    final coffres = c.listeCoffres;
    final limite = c.conditionsCoffres?.limite;
    final bloques = coffres.where((k) => k.bloque && !k.libre).length;
    final nb = '${coffres.length} coffre${coffres.length > 1 ? 's' : ''}';
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);

    return page(creer: c.peutCreerCoffre, [
      bloc(Semantics(
        container: true,
        child: CarteDegrade(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Épargné dans vos coffres', style: TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w500)),
              vGap(6),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: MontantAnime(valeur: c.coffres, style: AppTexte.montant(34, couleur: Colors.white)),
              ),
              vGap(AppSpace.m),
              Wrap(
                spacing: AppSpace.s,
                runSpacing: AppSpace.s,
                children: [
                  _Puce(limite == null ? nb : '$nb sur $limite permis par votre offre'),
                  if (bloques > 0) _Puce('$bloques bloqué${bloques > 1 ? 's' : ''} jusqu’à l’échéance'),
                ],
              ),
            ],
          ),
        ),
      )),
      bloc(sectionTitle('Mes projets')),
      if (coffres.isEmpty)
        bloc(appCard(const EmptyState(
          icon: AppIcones.coffre,
          title: 'Aucun coffre pour l’instant',
          message: 'Un coffre met de côté l’argent d’un projet : maison, études, voyage… Vous pouvez le bloquer jusqu’à une date pour ne pas y toucher.',
        )))
      else
        for (final k in coffres) bloc(CoffreCarte(coffre: k, onTap: () => ouvrir(CoffreScreen(coffreId: k.id)))),
      if (coffres.isEmpty) vGap(AppSpace.m),
      if (c.peutCreerCoffre)
        bloc(CarteAjout(texte: 'Nouveau coffre', onTap: () => ouvrir(const NouveauCoffreScreen())))
      else
        bloc(NoteInfo(icone: AppIcones.info, texte: 'Votre offre permet $limite coffres à la fois. Clôturez un coffre vide pour en créer un autre.')),
      if (bloques > 0) ...[
        vGap(AppSpace.l),
        bloc(const NoteInfo(
          icone: AppIcones.cadenas,
          texte: 'Un coffre bloqué peut être débloqué avant son échéance : après un délai, et avec les frais de votre établissement.',
        )),
      ],
      if (argent.erreur != null) ...[vGap(AppSpace.s), appErreur(argent.erreur)],
    ]);
  }
}

class _Puce extends StatelessWidget {
  final String texte;
  const _Puce(this.texte);
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    decoration: BoxDecoration(color: Colors.white.withValues(alpha: .16), borderRadius: BorderRadius.circular(20)),
    child: Text(texte, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
  );
}
