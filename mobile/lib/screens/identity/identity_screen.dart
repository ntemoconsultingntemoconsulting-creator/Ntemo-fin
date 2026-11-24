import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';

class IdentityScreen extends StatelessWidget {
  const IdentityScreen({super.key});

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: 'Vérification d’identité',
    bottom: appButton('Continuer'),
    children: [
      appCard(Row(children: [
        _step('1', 'Téléphone', false),
        _step('2', 'Identité', false),
        _step('3', 'Pièce', true),
        _step('4', 'Selfie', false),
        _step('5', 'Validation', false),
      ])),
      sectionTitle('Photographiez votre pièce d’identité'),
      const Text('Carte nationale d’identité, passeport ou carte de séjour, recto et verso.',
        style: TextStyle(color: AppColors.muted, fontSize: 11)),
      vGap(12),
      appCard(Column(children: [
        Container(
          height: 110,
          width: double.infinity,
          decoration: BoxDecoration(
            color: const Color(0xFFF0F5FB),
            borderRadius: BorderRadius.circular(12),
          ),
          child: const Icon(Icons.credit_card, size: 48, color: AppColors.blue),
        ),
        vGap(8),
        appPill('Aucun document ajouté', color: AppColors.muted),
        vGap(8),
        OutlinedButton.icon(
          onPressed: null,
          icon: const Icon(Icons.camera_alt_outlined),
          label: const Text('Photographier le recto'),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(45)),
        ),
        vGap(8),
        OutlinedButton.icon(
          onPressed: null,
          icon: const Icon(Icons.camera_alt_outlined),
          label: const Text('Photographier le verso'),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(45)),
        ),
      ])),
      sectionTitle('Niveaux de vérification'),
      _level('Niveau 1 · numéro vérifié', 'Plafond de base', 'Fonctionnalités selon le niveau du compte', false),
      _level('Niveau 2 · pièce et selfie', 'Plafond intermédiaire', 'Accès aux fonctions nécessitant une identité vérifiée', false),
      _level('Niveau 3 · vérification renforcée', 'Plafond avancé', 'Accès soumis aux règles de l’établissement', false),
      const Text('Vos documents sont protégés et transmis à votre établissement pour la vérification du compte.',
        style: TextStyle(color: AppColors.muted, fontSize: 10)),
    ],
  );

  Widget _step(String number, String label, bool selected) => Expanded(
    child: Column(children: [
      CircleAvatar(
        radius: 13,
        backgroundColor: selected ? AppColors.blue : const Color(0xFFEAF0F8),
        child: Text(number, style: TextStyle(
          color: selected ? Colors.white : AppColors.navy,
          fontSize: 11, fontWeight: FontWeight.w700,
        )),
      ),
      vGap(5),
      Text(label, textAlign: TextAlign.center,
        style: const TextStyle(fontSize: 8, color: AppColors.muted)),
    ]),
  );

  Widget _level(String title, String tier, String description, bool selected) =>
    Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: selected ? AppColors.blue : AppColors.line,
            width: selected ? 2 : 1),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text(title, style: const TextStyle(
              fontWeight: FontWeight.w700, fontSize: 12,
            ))),
            Text(tier, style: const TextStyle(
              color: AppColors.blue, fontSize: 10, fontWeight: FontWeight.w700,
            )),
          ]),
          vGap(4),
          Text(description, style: const TextStyle(color: AppColors.muted, fontSize: 10)),
        ]),
      ),
    );
}
