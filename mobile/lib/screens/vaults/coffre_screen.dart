import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'coffre_carte.dart';
import 'montant_coffre_screen.dart';
import '../../core/app_icones.dart';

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
      return AppPage(
        title: context.tr('Coffre', "Vault"),
        child: EmptyState(icon: AppIcones.cadenas, title: 'Coffre introuvable', message: 'Il a peut-être été clôturé.'),
      );
    }
    final d = k.demande;
    final vide = k.solde == 0;
    final conseil = k.objectif == null || k.dateCible == null || d != null
        ? null
        : epargneMensuelleConseillee(k.objectif! - k.solde, k.dateCible!, DateTime.now());
    return AppScrollPage(
      title: k.nom,
      onRefresh: ArgentPortee.of(context).rafraichir,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        Row(children: [
        Expanded(
          child: appButtonContour(
            context.tr('Retirer', "Withdraw"),
            icone: AppIcones.depot,
            onPressed: _occupe || vide || d != null ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: false)),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(child: appButton('Ajouter', onPressed: _occupe ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: true)))),
        ]),
      ]),
      children: [
        if (widget.nouveau && vide) ...[
          appCard(
            const Row(children: [
              Icon(AppIcones.succesPlein, color: vertReussite),
              SizedBox(width: 10),
              Expanded(child: Text('Coffre créé. Ajoutez-y de l’argent depuis votre épargne.', style: TextStyle(fontSize: 13))),
            ]),
            color: Theme.of(context).colorScheme.secondaryContainer,
          ),
          vGap(12),
        ],
        Apparition(child: EnTeteCoffre(coffre: k)),
        if (conseil != null) ...[
          vGap(12),
          appCard(
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(AppIcones.conseil, color: Theme.of(context).colorScheme.primary, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Text.rich(
                  TextSpan(style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurface, height: 1.4), children: [
                    TextSpan(text: 'Pour atteindre votre objectif d’ici le ${jourLisible(k.dateCible!)}, mettez de côté environ '),
                    TextSpan(text: '${fcfa(conseil)} par mois', style: TextStyle(fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary)),
                    const TextSpan(text: '.'),
                  ]),
                ),
              ),
            ]),
            color: Theme.of(context).colorScheme.primaryContainer,
          ),
        ],
        if (d != null) ...[
          sectionTitle('Déblocage anticipé en cours'),
          appCard(Column(children: [
            infoRow('Montant retiré du coffre', fcfa(d.montant)),
            infoRow('Frais', d.frais == 0 ? 'Aucun' : fcfa(d.frais)),
            infoRow('Versé sur votre épargne', fcfa(d.net), valueColor: AppColors.navy),
            infoRow('Disponible le', '${jourLisible(d.disponibleLe)} à ${d.disponibleLe.hour.toString().padLeft(2, '0')}:${d.disponibleLe.minute.toString().padLeft(2, '0')}'),
            vGap(6),
            Text('L’argent reste dans le coffre jusqu’à cette date. Vous pouvez encore changer d’avis : l’annulation est gratuite.',
                style: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant)),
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
        sectionTitle(context.tr('Détails', "Details")),
        appCard(padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.s), Column(children: [
          infoRow('Catégorie', categoriesCoffre[k.categorie] ?? k.categorie),
          infoRow('Objectif', k.objectif == null ? 'Aucun' : fcfa(k.objectif!)),
          if (k.objectif != null && !k.objectifAtteint) infoRow('Reste à épargner', fcfa(k.objectif! - k.solde)),
          infoRow(k.bloque ? 'Bloqué jusqu’au' : 'Date visée', k.dateCible == null ? 'Aucune' : jourLisible(k.dateCible!)),
          infoRow(context.tr('Retrait', "Withdrawal"), k.libre ? 'Libre, sans frais' : 'Déblocage anticipé (délai et frais)'),
        ])),
        vGap(12),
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
              icon: const Icon(AppIcones.supprimer, size: 18),
              label: const Text('Clôturer ce coffre'),
            ),
          ),
      ],
    );
  }
}

/// En-tête du coffre : dégradé dans la couleur de sa catégorie, montant et progression.
class EnTeteCoffre extends StatelessWidget {
  final CoffreClient coffre;
  const EnTeteCoffre({super.key, required this.coffre});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final p = k.progression;
    final c = k.objectifAtteint ? vertReussite : couleurCoffre(k.categorie);
    return Semantics(
      container: true,
      label: [
        'Coffre ${k.nom}',
        fcfa(k.solde),
        if (k.objectif != null) 'objectif ${fcfa(k.objectif!)}, atteint à ${((p ?? 0) * 100).floor()} %',
        etatCoffre(k),
      ].join(', '),
      excludeSemantics: true,
      child: CarteDegrade(
        couleurs: degradeDe(c),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), borderRadius: BorderRadius.circular(13)),
              child: Icon(iconeCoffre(k.categorie), color: Colors.white, size: 22),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(categoriesCoffre[k.categorie] ?? k.categorie, style: const TextStyle(color: Colors.white70, fontSize: 12)),
                Text(etatCoffre(k), style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600)),
              ]),
            ),
            if (k.bloque && !k.libre) const Icon(AppIcones.cadenasPlein, color: Colors.white, size: 20),
          ]),
          vGap(18),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: MontantAnime(valeur: k.solde, style: AppTexte.montant(34, couleur: Colors.white)),
          ),
          if (k.objectif != null)
            Text('épargnés sur ${fcfa(k.objectif!)}', style: const TextStyle(color: Colors.white70, fontSize: 13)),
          if (p != null) ...[
            vGap(14),
            Row(children: [
              Expanded(child: BarreObjectif(valeur: p, couleur: Colors.white, fond: Colors.white24)),
              const SizedBox(width: 10),
              Text(
                k.objectifAtteint ? 'Objectif atteint' : '${(p * 100).floor()} %',
                style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800),
              ),
            ]),
          ],
        ]),
      ),
    );
  }
}
