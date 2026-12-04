import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class VaultsScreen extends StatelessWidget {
  const VaultsScreen({super.key});

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Mes coffres',
    children: [
      appCard(const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Total dans les coffres', style: TextStyle(color: AppColors.muted, fontSize: 12)),
        Text('— FCFA', style: TextStyle(
          color: AppColors.navy, fontSize: 26, fontWeight: FontWeight.w800,
        )),
        Text('Coffres actifs : —', style: TextStyle(
          color: AppColors.green, fontSize: 11, fontWeight: FontWeight.w600,
        )),
      ])),
      sectionTitle('Mes objectifs'),
      appCard(const EmptyState(
        icon: Icons.savings_outlined,
        title: 'Vos coffres apparaîtront ici',
        message: 'Aucun exemple de coffre n’est intégré dans cette maquette.',
      )),
      sectionTitle('Nouveau coffre'),
      appCard(Column(children: [
        appField('Nom du coffre', hint: 'Saisir le nom du projet'),
        vGap(10),
        appField('Montant cible (FCFA)', hint: 'Saisir le montant', type: TextInputType.number),
        vGap(10),
        appField('Date de déblocage', hint: 'Choisir une date'),
        vGap(14),
        appButton('Créer le coffre'),
      ])),
    ],
  );
}
