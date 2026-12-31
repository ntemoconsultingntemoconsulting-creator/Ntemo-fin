import 'package:flutter/material.dart';

import '../core/app_icones.dart';
import '../core/app_theme.dart';
import '../core/preferences_app.dart';
import '../core/widgets/mouvement.dart';
import '../screens/collectes/contribuer_screen.dart';
import '../screens/collectes/nouvelle_collecte_screen.dart';
import '../screens/identity/identity_screen.dart';
import '../screens/savings/save_screen.dart';
import '../screens/tontines/nouvelle_tontine_screen.dart';
import '../screens/tontines/rejoindre_tontine_screen.dart';
import '../screens/vaults/montant_coffre_screen.dart';
import '../screens/vaults/nouveau_coffre_screen.dart';
import '../screens/withdrawals/withdraw_screen.dart';
import '../services/argent_client.dart';
import '../services/session.dart';
import '../services/tontines_suivi.dart';

/// Une action du bouton « + » : icône, libellé et écran ouvert.
class ActionRapide {
  final IconData icone;
  final String libelle;
  final Widget Function() page;
  final bool principale;
  const ActionRapide(
    this.icone,
    this.libelle,
    this.page, {
    this.principale = false,
  });
}

/// Actions proposées selon l'état du client : sans compte d'épargne, seule la vérification
/// d'identité et les codes d'invitation ont un sens.
List<ActionRapide> actionsRapides(BuildContext context) {
  final ouvert = ArgentPortee.maybeOf(context)?.compte?.ouvert == true;
  final verifie = (SessionClient.maybeOf(context)?.fiche.niveauKyc ?? 0) >= 2;
  final peutCreerTontine =
      TontinesPortee.maybeOf(context)?.donnees?.peutCreer == true;
  return [
    if (!verifie)
      ActionRapide(
        AppIcones.identite,
        context.tr('Vérifier mon identité', 'Verify my identity'),
        () => const IdentityScreen(),
        principale: true,
      ),
    if (ouvert) ...[
      ActionRapide(
        AppIcones.depot,
        context.tr('Déposer', 'Deposit'),
        () => const SaveScreen(),
        principale: true,
      ),
      ActionRapide(
        AppIcones.retrait,
        context.tr('Retirer', 'Withdraw'),
        () => const WithdrawScreen(),
      ),
      ActionRapide(
        AppIcones.epargner,
        context.tr('Épargner', 'Save'),
        () => const EpargnerScreen(),
      ),
      ActionRapide(
        AppIcones.coffre,
        context.tr('Nouveau coffre', 'New vault'),
        () => const NouveauCoffreScreen(),
      ),
    ],
    if (peutCreerTontine)
      ActionRapide(
        AppIcones.tontine,
        context.tr('Créer une tontine', 'Create a tontine'),
        () => const NouvelleTontineScreen(),
      ),
    ActionRapide(
      AppIcones.cle,
      context.tr('Rejoindre une tontine', 'Join a tontine'),
      () => const RejoindreTontineScreen(),
    ),
    if (verifie)
      ActionRapide(
        AppIcones.collecte,
        context.tr('Créer une collecte', 'Start a fundraiser'),
        () => const NouvelleCollecteScreen(),
      ),
    ActionRapide(
      AppIcones.cle,
      context.tr('Contribuer avec un code', 'Contribute with a code'),
      () => const ContribuerScreen(),
    ),
  ];
}

/// Feuille du bouton « + » : les actions arrivent en cascade, en grille de pastilles rondes.
Future<void> ouvrirActionsRapides(BuildContext context) async {
  final actions = actionsRapides(context);
  final navigateur = Navigator.of(context);
  final page = await showModalBottomSheet<Widget Function()>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    backgroundColor: Theme.of(context).colorScheme.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (c) => SafeArea(
      child: SingleChildScrollView(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpace.page,
            0,
            AppSpace.page,
            AppSpace.xl,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.tr(
                  'Que voulez-vous faire ?',
                  'What would you like to do?',
                ),
                style: AppTexte.titreSection,
              ),
              vGapRapide,
              LayoutBuilder(
                builder: (_, contraintes) {
                  final colonnes = contraintes.maxWidth >= 340 ? 4 : 3;
                  final largeur =
                      (contraintes.maxWidth - (colonnes - 1) * AppSpace.s) /
                      colonnes;
                  return Wrap(
                    spacing: AppSpace.s,
                    runSpacing: AppSpace.m,
                    children: [
                      for (final (i, a) in actions.indexed)
                        SizedBox(
                          width: largeur,
                          child: Apparition(
                            rang: i,
                            child: _Pastille(
                              action: a,
                              onTap: () => Navigator.pop(c, a.page),
                            ),
                          ),
                        ),
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    ),
  );
  if (page != null) {
    await navigateur.push(MaterialPageRoute(builder: (_) => page()));
  }
}

const vGapRapide = SizedBox(height: AppSpace.l);

class _Pastille extends StatelessWidget {
  final ActionRapide action;
  final VoidCallback onTap;
  const _Pastille({required this.action, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      label: action.libelle,
      excludeSemantics: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: AppSpace.s),
            child: Column(
              children: [
                Container(
                  width: 54,
                  height: 54,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: action.principale
                        ? const LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: [AppColors.blue, AppColors.navy],
                          )
                        : null,
                    color: action.principale
                        ? null
                        : palette.surfaceContainerLow,
                    boxShadow: action.principale ? AppOmbres.flottante : null,
                  ),
                  child: Icon(
                    action.icone,
                    color: action.principale ? Colors.white : palette.primary,
                    size: 26,
                  ),
                ),
                const SizedBox(height: AppSpace.s),
                Text(
                  action.libelle,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                    color: palette.onSurface,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
