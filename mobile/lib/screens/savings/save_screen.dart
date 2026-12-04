// ignore_for_file: deprecated_member_use

import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class SaveScreen extends StatefulWidget {
  const SaveScreen({super.key});
  @override
  State<SaveScreen> createState() => _SaveScreenState();
}

class _SaveScreenState extends State<SaveScreen> {
  String? paymentMethod;
  String? destination;
  final amountController = TextEditingController();

  @override
  void dispose() {
    amountController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Épargner',
    bottom: appButton('Continuer'),
    children: [
      sectionTitle('Montant à déposer'),
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('FCFA', style: TextStyle(color: AppColors.muted, fontSize: 11)),
        TextField(
          controller: amountController,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(
            border: InputBorder.none,
            hintText: 'Saisir un montant',
            hintStyle: TextStyle(fontSize: 23),
          ),
        ),
      ])),
      sectionTitle('Depuis'),
      appCard(Column(children: [
        RadioListTile<String>(
          value: 'momo',
          groupValue: paymentMethod,
          onChanged: (value) => setState(() => paymentMethod = value),
          title: const Text('MTN Mobile Money', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
          subtitle: const Text('Compte de paiement', style: TextStyle(fontSize: 11)),
          activeColor: AppColors.green,
          contentPadding: EdgeInsets.zero,
        ),
        const Divider(color: AppColors.line),
        RadioListTile<String>(
          value: 'airtel',
          groupValue: paymentMethod,
          onChanged: (value) => setState(() => paymentMethod = value),
          title: const Text('Airtel Money', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
          subtitle: const Text('Compte de paiement', style: TextStyle(fontSize: 11)),
          activeColor: AppColors.green,
          contentPadding: EdgeInsets.zero,
        ),
      ])),
      sectionTitle('Vers'),
      appCard(Column(children: [
        RadioListTile<String>(
          value: 'vault',
          groupValue: destination,
          onChanged: (value) => setState(() => destination = value),
          title: const Text('Coffre d’épargne', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
          subtitle: const Text('Sélectionner un coffre', style: TextStyle(fontSize: 11)),
          activeColor: AppColors.green,
          contentPadding: EdgeInsets.zero,
        ),
        const Divider(color: AppColors.line),
        infoRow('Montant', '— FCFA'),
        infoRow('Frais opérateur', 'À confirmer'),
        infoRow('Compte crédité chez', 'Établissement financier'),
      ])),
      const Text('Une demande de validation pourra être envoyée par votre opérateur.',
        style: TextStyle(color: AppColors.muted, fontSize: 10)),
    ],
  );
}
