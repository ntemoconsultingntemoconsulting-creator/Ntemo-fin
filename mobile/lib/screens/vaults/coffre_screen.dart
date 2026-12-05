import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'coffre_carte.dart';
import 'montant_coffre_screen.dart';

/// Un coffre : montant, objectif, blocage, déblocage en cours ; ajouter, retirer, clôturer.
class CoffreScreen extends StatefulWidget {
  final String coffreId;
  /// Vient d'être créé : on le dit, et on propose d'y mettre de l'argent.
  final bool nouveau;
  const CoffreScreen({super.key, required this.coffreId, this.nouveau = false});
  @override
  State<CoffreScreen> createState() => _CoffreScreenState();
}

class _CoffreScreenState extends State<CoffreScreen> {
  bool _occupe = false;
  String? _erreur;

  void _ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  Future<void> _agir(Future<void> Function() action, {bool fermer = false}) async {
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      await action();
      await argent.rafraichir();
      if (fermer) nav.pop();
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<bool> _confirmer(String titre, String texte, String action) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(titre),
          content: Text(texte),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Non')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(action)),
          ],
        ),
      ) ==
      true;

  @override
  Widget build(BuildContext context) {
    final k = ArgentPortee.of(context).compte?.coffre(widget.coffreId);
    if (k == null) {
      return const AppPage(
        title: 'Coffre',
        child: EmptyState(icon: Icons.lock_outline, title: 'Coffre introuvable', message: 'Il a peut-être été clôturé.'),
      );
    }
    final d = k.demande;
    final vide = k.solde == 0;
    return AppScrollPage(
      title: k.nom,
      onRefresh: ArgentPortee.of(context).rafraichir,
      bottom: Row(children: [
        Expanded(
          child: OutlinedButton(
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
            onPressed: _occupe || vide || d != null ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: false)),
            child: const Text('Retirer', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(child: appButton('Ajouter', onPressed: _occupe ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: true)))),
      ]),
      children: [
        if (widget.nouveau && vide) ...[
          appCard(
            const Row(children: [
              Icon(Icons.check_circle, color: Color(0xFF14743F)),
              SizedBox(width: 10),
              Expanded(child: Text('Coffre créé. Ajoutez-y de l’argent depuis votre épargne.', style: TextStyle(fontSize: 13))),
            ]),
            color: const Color(0xFFEAF5EF),
          ),
          vGap(12),
        ],
        CoffreCarte(coffre: k),
        if (d != null) ...[
          sectionTitle('Déblocage anticipé en cours'),
          appCard(Column(children: [
            infoRow('Montant retiré du coffre', fcfa(d.montant)),
            infoRow('Frais', d.frais == 0 ? 'Aucun' : fcfa(d.frais)),
            infoRow('Versé sur votre épargne', fcfa(d.net), valueColor: AppColors.navy),
            infoRow('Disponible le', '${jourLisible(d.disponibleLe)} à ${d.disponibleLe.hour.toString().padLeft(2, '0')}:${d.disponibleLe.minute.toString().padLeft(2, '0')}'),
            vGap(6),
            const Text('L’argent reste dans le coffre jusqu’à cette date. Vous pouvez encore changer d’avis : l’annulation est gratuite.',
                style: TextStyle(fontSize: 11, color: AppColors.muted)),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: _occupe
                    ? null
                    : () async {
                        if (await _confirmer('Annuler le déblocage ?', 'L’argent reste dans le coffre, sans frais.', 'Annuler le déblocage')) {
                          await _agir(() => ClientService.instance.annulerDeblocage(k.id));
                        }
                      },
                child: const Text('Annuler le déblocage'),
              ),
            ),
          ])),
        ],
        sectionTitle('Détails'),
        appCard(Column(children: [
          infoRow('Catégorie', categoriesCoffre[k.categorie] ?? k.categorie),
          infoRow('Objectif', k.objectif == null ? 'Aucun' : fcfa(k.objectif!)),
          if (k.objectif != null && !k.objectifAtteint) infoRow('Reste à épargner', fcfa(k.objectif! - k.solde)),
          infoRow(k.bloque ? 'Bloqué jusqu’au' : 'Date visée', k.dateCible == null ? 'Aucune' : jourLisible(k.dateCible!)),
          infoRow('Retrait', k.libre ? 'Libre, sans frais' : 'Déblocage anticipé (délai et frais)'),
        ])),
        vGap(12),
        appErreur(_erreur),
        if (vide && d == null)
          Center(
            child: TextButton.icon(
              onPressed: _occupe
                  ? null
                  : () async {
                      if (await _confirmer('Clôturer « ${k.nom} » ?', 'Le coffre est vide. Il disparaîtra de votre liste.', 'Clôturer')) {
                        await _agir(() => ClientService.instance.cloturerCoffre(k.id), fermer: true);
                      }
                    },
              icon: const Icon(Icons.delete_outline, size: 18),
              label: const Text('Clôturer ce coffre'),
            ),
          ),
      ],
    );
  }
}
