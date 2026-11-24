import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class ContributionsScreen extends StatelessWidget {
  const ContributionsScreen({super.key});

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Cotisation communautaire',
    children: [
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
        Text('Collecte communautaire', style: TextStyle(
          color: AppColors.navy, fontSize: 17, fontWeight: FontWeight.w800,
        )),
        Text('Informations de la collecte', style: TextStyle(color: AppColors.muted, fontSize: 11)),
        SizedBox(height: 12),
        Text('— FCFA', style: TextStyle(
          color: AppColors.navy, fontSize: 25, fontWeight: FontWeight.w800,
        )),
        SizedBox(height: 8),
        LinearProgressIndicator(value: null, minHeight: 7),
        SizedBox(height: 8),
        Row(children: [
          Text('Progression : —', style: TextStyle(color: AppColors.green, fontSize: 11, fontWeight: FontWeight.w700)),
          Spacer(),
          Text('Objectif : — FCFA', style: TextStyle(color: AppColors.muted, fontSize: 10)),
        ]),
        SizedBox(height: 10),
        _ContributionInfo(label: 'Clôture'),
        _ContributionInfo(label: 'Contributeurs'),
      ])),
      sectionTitle('Participer à la collecte'),
      appCard(Column(children: [
        appField('Montant libre (FCFA)', hint: 'Saisir un montant', type: TextInputType.number),
        vGap(12),
        appButton('Cotiser'),
        vGap(8),
        OutlinedButton.icon(
          onPressed: null,
          icon: const Icon(Icons.share),
          label: const Text('Partager le lien'),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(46)),
        ),
      ])),
      sectionTitle('Retrait des fonds'),
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
        Text('Validation des responsables', style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.navy)),
        _ContributionInfo(label: 'Trésorier'),
        _ContributionInfo(label: 'Validateur'),
      ])),
      sectionTitle('Dernières contributions'),
      appCard(const EmptyState(
        icon: Icons.receipt_long_outlined,
        title: 'Aucune contribution à afficher',
        message: 'Les contributions réelles apparaîtront dans cette section.',
      )),
    ],
  );
}

class _ContributionInfo extends StatelessWidget {
  final String label;
  const _ContributionInfo({required this.label});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(children: [
      Expanded(child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 12))),
      const Text('—', style: TextStyle(color: AppColors.ink, fontWeight: FontWeight.w700)),
    ]),
  );
}
