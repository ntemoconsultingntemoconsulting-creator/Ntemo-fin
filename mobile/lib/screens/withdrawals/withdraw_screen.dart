import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class WithdrawScreen extends StatelessWidget {
  const WithdrawScreen({super.key});

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Retirer',
    bottom: appButton('Continuer'),
    children: [
      appCard(const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Montant disponible', style: TextStyle(color: AppColors.muted, fontSize: 11)),
        Text('— FCFA', style: TextStyle(
          color: AppColors.navy, fontSize: 26, fontWeight: FontWeight.w800,
        )),
      ])),
      sectionTitle('Montant à retirer'),
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        appField('Montant (FCFA)', hint: 'Saisir un montant', type: TextInputType.number),
        vGap(10),
        const Text('Les retraits importants peuvent nécessiter une validation complémentaire.',
          style: TextStyle(color: Colors.orange, fontSize: 11)),
      ])),
      sectionTitle('Depuis'),
      appCard(appItemTile(
        Icons.account_balance_wallet_outlined,
        'Source du retrait',
        'Choisir un compte ou un coffre disponible',
      )),
      sectionTitle('Vers'),
      appCard(appItemTile(
        Icons.phone_android,
        'Moyen de réception',
        'Sélectionner un compte de paiement vérifié',
      )),
      sectionTitle('Avant validation'),
      appCard(const Column(children: [
        _WithdrawalInfo(label: 'Plafond journalier'),
        _WithdrawalInfo(label: 'Frais opérateur'),
        _WithdrawalInfo(label: 'Validation complémentaire'),
      ])),
    ],
  );
}

class _WithdrawalInfo extends StatelessWidget {
  final String label;
  const _WithdrawalInfo({required this.label});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(children: [
      Expanded(child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 12))),
      const Text('—', style: TextStyle(color: AppColors.ink, fontWeight: FontWeight.w700)),
    ]),
  );
}
