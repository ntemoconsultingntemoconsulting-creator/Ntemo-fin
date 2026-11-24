import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class TontineScreen extends StatelessWidget {
  const TontineScreen({super.key});

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Tontine collective',
    bottom: appButton('Payer ma cotisation'),
    children: [
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
        Text('Détails de la tontine', style: TextStyle(
          color: AppColors.navy, fontSize: 17, fontWeight: FontWeight.w800,
        )),
        Text('Cycle : —  ·  Fréquence : —  ·  Membres : —',
          style: TextStyle(color: AppColors.muted, fontSize: 11)),
        SizedBox(height: 10),
        Text('Tour — / —', style: TextStyle(
          color: AppColors.navy, fontSize: 23, fontWeight: FontWeight.w800,
        )),
        Text('— FCFA par tour', style: TextStyle(
          color: AppColors.green, fontSize: 17, fontWeight: FontWeight.w700,
        )),
        Text('Cotisation individuelle : — FCFA',
          style: TextStyle(color: AppColors.muted, fontSize: 11)),
        Divider(height: 24),
        _InfoPlaceholder(label: 'Prochain bénéficiaire'),
        _InfoPlaceholder(label: 'Date du tour'),
      ])),
      vGap(8),
      Row(children: [
        Expanded(child: appCard(const _StatPlaceholder(value: '—', label: 'Ont payé'))),
        const SizedBox(width: 10),
        Expanded(child: appCard(const _StatPlaceholder(value: '— FCFA', label: 'Montant du tour'))),
      ]),
      sectionTitle('Membres et ordre de passage'),
      appCard(const EmptyState(
        icon: Icons.groups_outlined,
        title: 'Aucun membre à afficher',
        message: 'La liste et l’ordre de passage seront fournis par le système.',
      )),
    ],
  );
}

class _InfoPlaceholder extends StatelessWidget {
  final String label;
  const _InfoPlaceholder({required this.label});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(children: [
      Expanded(child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 12))),
      const Text('—', style: TextStyle(color: AppColors.ink, fontWeight: FontWeight.w700)),
    ]),
  );
}

class _StatPlaceholder extends StatelessWidget {
  final String value;
  final String label;
  const _StatPlaceholder({required this.value, required this.label});
  @override
  Widget build(BuildContext context) => Column(children: [
    Text(value, style: const TextStyle(fontSize: 22, color: AppColors.navy, fontWeight: FontWeight.w800)),
    Text(label, style: const TextStyle(fontSize: 10, color: AppColors.muted)),
  ]);
}
