import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class AgentScreen extends StatelessWidget {
  const AgentScreen({super.key});

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Espace agent',
    children: [
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
        Text('Espace agent', style: TextStyle(
          color: AppColors.navy, fontSize: 19, fontWeight: FontWeight.w800,
        )),
        Text('Informations du point de service',
          style: TextStyle(color: AppColors.muted, fontSize: 11)),
        SizedBox(height: 8),
        Row(children: [
          Text('État de connexion', style: TextStyle(fontSize: 11, color: AppColors.muted)),
          Spacer(),
          Text('—', style: TextStyle(fontSize: 11, color: AppColors.muted)),
        ]),
        Text('— FCFA', style: TextStyle(
          color: AppColors.navy, fontSize: 25, fontWeight: FontWeight.w800,
        )),
        _AgentInfo(label: 'Plafond'),
        _AgentInfo(label: 'Dépôts collectés'),
        _AgentInfo(label: 'Opérations en attente'),
      ])),
      sectionTitle('Nouveau dépôt en espèces'),
      appCard(Column(children: [
        appField('Client (nom, téléphone ou carte)', hint: 'Rechercher un client'),
        vGap(10),
        appField('Montant (FCFA)', hint: 'Saisir le montant', type: TextInputType.number),
        vGap(12),
        appButton('Enregistrer le dépôt'),
        vGap(8),
        OutlinedButton.icon(
          onPressed: null,
          icon: const Icon(Icons.person_add_alt_1),
          label: const Text('Nouveau client'),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(45)),
        ),
      ])),
      sectionTitle('Dernières collectes', action: 'Remise de caisse'),
      appCard(const EmptyState(
        icon: Icons.receipt_long_outlined,
        title: 'Aucune collecte à afficher',
        message: 'Les opérations réelles apparaîtront ici.',
      )),
    ],
  );
}

class _AgentInfo extends StatelessWidget {
  final String label;
  const _AgentInfo({required this.label});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(children: [
      Expanded(child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 12))),
      const Text('—', style: TextStyle(color: AppColors.ink, fontWeight: FontWeight.w700)),
    ]),
  );
}
