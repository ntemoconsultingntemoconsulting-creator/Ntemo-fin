import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import '../data/session.dart';
import '../core/app_theme.dart';
import '../screens/home/home_screen.dart';
import '../screens/vaults/vaults_screen.dart';
import '../screens/tontines/tontine_screen.dart';
import '../screens/contributions/contributions_screen.dart';
import '../screens/savings/save_screen.dart';
import '../screens/withdrawals/withdraw_screen.dart';
import '../screens/identity/identity_screen.dart';
import '../screens/security/security_screen.dart';
import '../screens/agent/agent_screen.dart';

class MainNavigation extends StatefulWidget {
  const MainNavigation({super.key});
  @override
  State<MainNavigation> createState() => _MainNavigationState();
}

class _MainNavigationState extends State<MainNavigation> {
  int selectedIndex = 0;

  final pages = const [
    HomeScreen(),
    VaultsScreen(),
    TontineScreen(),
    ContributionsScreen(),
  ];

  void _open(Widget page) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  void _showMore() {
    final user = Session.userOf(context);
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) => SafeArea(
        child: Wrap(children: [
          ListTile(
            leading: CircleAvatar(
              backgroundColor: AppColors.greenSoft,
              child: Text(user.firstName.isEmpty ? '?' : user.firstName[0].toUpperCase(),
                style: const TextStyle(color: AppColors.green, fontWeight: FontWeight.w800)),
            ),
            title: Text(user.fullName, style: const TextStyle(
              fontWeight: FontWeight.w700, color: AppColors.navy,
            )),
            subtitle: Text(user.email),
          ),
          const Divider(height: 1),
          _menuItem(sheetContext, Icons.savings_outlined, 'Épargner', const SaveScreen()),
          _menuItem(sheetContext, Icons.payments_outlined, 'Retirer', const WithdrawScreen()),
          _menuItem(sheetContext, Icons.verified_user_outlined, 'Vérification d’identité', const IdentityScreen()),
          _menuItem(sheetContext, Icons.security_outlined, 'Sécurité du compte', const SecurityScreen()),
          if (user.isAgent)
            _menuItem(sheetContext, Icons.point_of_sale_outlined, 'Espace agent', const AgentScreen()),
          ListTile(
            leading: const Icon(Icons.logout_rounded, color: AppColors.red),
            title: const Text('Se déconnecter', style: TextStyle(color: AppColors.red)),
            onTap: () {
              Navigator.pop(sheetContext);
              Navigator.of(context).popUntil((r) => r.isFirst);
              FirebaseAuth.instance.signOut();
            },
          ),
        ]),
      ),
    );
  }

  Widget _menuItem(BuildContext sheetContext, IconData icon, String label, Widget page) =>
    ListTile(
      leading: Icon(icon, color: AppColors.navy),
      title: Text(label),
      onTap: () {
        Navigator.pop(sheetContext);
        _open(page);
      },
    );

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(child: IndexedStack(index: selectedIndex, children: pages)),
    bottomNavigationBar: Container(
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: AppColors.line)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(children: [
            _navItem(0, Icons.home_outlined, 'Accueil'),
            _navItem(1, Icons.camera_outlined, 'Coffres'),
            _navItem(2, Icons.people_outline_rounded, 'Tontines'),
            _navItem(3, Icons.favorite_border_rounded, 'Cotisations'),
            _navItem(4, Icons.more_horiz_rounded, 'Plus'),
          ]),
        ),
      ),
    ),
  );

  Widget _navItem(int index, IconData icon, String label) {
    final selected = index == selectedIndex;
    final color = selected ? AppColors.green : AppColors.muted;
    return Expanded(
      child: InkWell(
        onTap: () => index == 4 ? _showMore() : setState(() => selectedIndex = index),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, color: color, size: 28),
          const SizedBox(height: 6),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(
            color: color,
            fontSize: 13,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          )),
        ]),
      ),
    );
  }
}
