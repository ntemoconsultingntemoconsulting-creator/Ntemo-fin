import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../savings/save_screen.dart';
import '../vaults/vaults_screen.dart';
import '../tontines/tontine_screen.dart';
import '../contributions/contributions_screen.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  void _open(BuildContext context, Widget page) =>
    Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Accueil',
    children: [
      const Text('Bienvenue', style: TextStyle(
        fontSize: 22, color: AppColors.navy, fontWeight: FontWeight.w800,
      )),
      const Text('Votre épargne, vos projets, notre priorité.',
        style: TextStyle(color: AppColors.muted, fontSize: 12)),
      vGap(16),
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Solde total épargné', style: TextStyle(color: Colors.white70, fontSize: 12)),
        const Text('— FCFA', style: TextStyle(
          color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800,
        )),
        vGap(12),
        const Row(children: [
          Expanded(child: _BalancePlaceholder(label: 'Disponible')),
          Expanded(child: _BalancePlaceholder(label: 'Dans les coffres')),
        ]),
        vGap(8),
        const Text('Fonds détenus par votre établissement financier.',
          style: TextStyle(color: Colors.white70, fontSize: 10)),
      ]), color: AppColors.navy),
      sectionTitle('Accès rapides'),
      Row(children: [
        _quick(context, Icons.savings_outlined, 'Épargner', const SaveScreen()),
        _quick(context, Icons.lock_outline, 'Coffre', const VaultsScreen()),
        _quick(context, Icons.groups_outlined, 'Tontine', const TontineScreen()),
        _quick(context, Icons.volunteer_activism_outlined, 'Cotiser', const ContributionsScreen()),
      ]),
      sectionTitle('Mes coffres', action: 'Voir tout'),
      appCard(const EmptyState(
        icon: Icons.lock_outline,
        title: 'Aucun coffre à afficher',
        message: 'Les coffres associés au compte apparaîtront ici.',
      )),
      sectionTitle('Prochaine cotisation'),
      appCard(const EmptyState(
        icon: Icons.event_available_outlined,
        title: 'Aucune échéance affichée',
        message: 'Les prochaines cotisations apparaîtront ici.',
      )),
    ],
  );

  Widget _quick(BuildContext context, IconData icon, String title, Widget page) =>
    Expanded(child: InkWell(
      onTap: () => _open(context, page),
      child: Column(children: [
        CircleAvatar(radius: 24, backgroundColor: const Color(0xFFE5F5EC),
          child: Icon(icon, color: AppColors.green)),
        vGap(5),
        Text(title, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w600)),
      ]),
    ));
}

class _BalancePlaceholder extends StatelessWidget {
  final String label;
  const _BalancePlaceholder({required this.label});
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: const TextStyle(color: Colors.white70, fontSize: 11)),
      const Text('— FCFA', style: TextStyle(
        color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700,
      )),
    ],
  );
}
