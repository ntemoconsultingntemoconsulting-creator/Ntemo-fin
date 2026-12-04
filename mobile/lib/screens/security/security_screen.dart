import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class SecurityScreen extends StatefulWidget {
  const SecurityScreen({super.key});
  @override
  State<SecurityScreen> createState() => _SecurityScreenState();
}

class _SecurityScreenState extends State<SecurityScreen> {
  bool hideBalances = false;

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Sécurité du compte',
    children: [
      appCard(Row(children: const [
        CircleAvatar(
          backgroundColor: Color(0xFFE5F5EC),
          child: Icon(Icons.shield_outlined, color: AppColors.green),
        ),
        SizedBox(width: 12),
        Expanded(child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Sécurité du compte', style: TextStyle(
              color: AppColors.navy, fontWeight: FontWeight.w800,
            )),
            Text('État de protection du compte', style: TextStyle(
              color: AppColors.muted, fontSize: 10,
            )),
          ],
        )),
      ])),
      sectionTitle('Méthodes de sécurité'),
      appCard(Column(children: [
        appItemTile(
          Icons.fingerprint,
          'Empreinte ou reconnaissance faciale',
          'Pour ouvrir l’application et valider certaines opérations',
          trailing: const Icon(Icons.chevron_right),
        ),
        const Divider(color: AppColors.line),
        appItemTile(
          Icons.sms_outlined,
          'Code SMS',
          'Pour les changements sensibles',
          trailing: const Icon(Icons.chevron_right),
        ),
        const Divider(color: AppColors.line),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          value: hideBalances,
          onChanged: (value) => setState(() => hideBalances = value),
          activeThumbColor: AppColors.green,
          title: const Text('Masquer les soldes à l’ouverture',
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
          subtitle: const Text('Affichage sur demande', style: TextStyle(fontSize: 10)),
        ),
      ])),
      sectionTitle('Code PIN'),
      appCard(appItemTile(
        Icons.password,
        'Changer mon code PIN',
        'Modifier le code de sécurité',
        trailing: const Icon(Icons.chevron_right),
      )),
      sectionTitle('Appareils connectés'),
      appCard(const EmptyState(
        icon: Icons.devices_outlined,
        title: 'Liste des appareils',
        message: 'Les appareils associés au compte apparaîtront ici.',
      )),
      sectionTitle('Activité de sécurité'),
      appCard(const EmptyState(
        icon: Icons.verified_user_outlined,
        title: 'Aucune activité affichée',
        message: 'Les alertes de sécurité seront présentées dans cette section.',
      )),
      const Text('Après plusieurs codes PIN erronés, le compte peut être verrouillé.',
        style: TextStyle(color: AppColors.muted, fontSize: 10)),
    ],
  );
}
