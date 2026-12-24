import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/tontine.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import 'tontine_detail_screen.dart';
import '../../core/app_icones.dart';

/// Création d'une tontine [TON-01] : nom, cotisation, fréquence, nombre de membres, ordre de passage.
/// La garantie (une cotisation), la commission de l'EMF et la pénalité de retard sont fixées par le
/// serveur selon les règles de la plateforme.
class NouvelleTontineScreen extends StatefulWidget {
  const NouvelleTontineScreen({super.key});
  @override
  State<NouvelleTontineScreen> createState() => _NouvelleTontineScreenState();
}

class _NouvelleTontineScreenState extends State<NouvelleTontineScreen> {
  final _form = GlobalKey<FormState>();
  final _nom = TextEditingController();
  final _description = TextEditingController();
  final _cotisation = TextEditingController();
  var _frequence = 'MENSUELLE';
  var _membres = 5;
  var _ordre = 'FIXE';
  bool _occupe = false;
  String? _erreur;
  // Gardée si l'envoi échoue puis est réessayé : pas de tontine en double.
  final _reference = ClientService.instance.nouvelleReference();

  @override
  void initState() {
    super.initState();
    _cotisation.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _nom.dispose();
    _description.dispose();
    _cotisation.dispose();
    super.dispose();
  }

  Future<void> _creer() async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    setState(() => _occupe = true);
    final suivi = TontinesPortee.of(context);
    final nav = Navigator.of(context);
    try {
      final t = await ClientService.instance.creerTontine(
        reference: _reference,
        nom: _nom.text.trim(),
        description: _description.text.trim().isEmpty ? null : _description.text.trim(),
        cotisation: montantSaisi(_cotisation.text)!,
        frequence: _frequence,
        nbMembres: _membres,
        modeOrdre: _ordre,
      );
      suivi.remplacer(t);
      suivi.rafraichir();
      nav.pushReplacement(MaterialPageRoute(builder: (_) => TontineDetailScreen(tontineId: t.id)));
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final regles = TontinesPortee.of(context).donnees ?? const TontinesClient();
    final cotisation = montantSaisi(_cotisation.text);
    final valide = cotisation != null && cotisation >= 500 && cotisation <= 1000000;
    return AppScrollPage(
      title: 'Nouvelle tontine',
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Création…' : 'Créer la tontine', onPressed: _occupe ? null : _creer),
      ]),
      children: [
        Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            appTextField(
              'Nom de la tontine',
              key: const Key('champ-nom-tontine'),
              controller: _nom,
              hint: 'Ex. : Tontine des collègues',
              capitalization: TextCapitalization.sentences,
              maxLength: 60,
              validator: (v) => (v ?? '').trim().length < 3 ? 'Donnez un nom (3 caractères au moins).' : null,
            ),
            appTextField(
              'Description (facultative)',
              controller: _description,
              hint: 'Ex. : pour les fêtes de fin d’année',
              capitalization: TextCapitalization.sentences,
              maxLength: 200,
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              // Pas de MergeSemantics : le suffixe « FCFA » a son propre nœud, qui ne se fusionne pas
              // (assertion de Flutter à la saisie). Le libellé est porté par le champ lui-même.
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  ExcludeSemantics(child: appLabel('Cotisation par tour')),
                  Semantics(
                    label: 'Cotisation par tour, en FCFA',
                    child: TextFormField(
                    key: const Key('champ-cotisation'),
                    controller: _cotisation,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(7)],
                    decoration: appInputDecoration('Montant versé par chaque membre').copyWith(suffixText: 'FCFA'),
                    validator: (v) {
                      final m = montantSaisi(v ?? '');
                      return m == null || m < 500 || m > 1000000 ? 'Entre 500 et 1 000 000 FCFA.' : null;
                    },
                  ),
                  ),
                ]),
            ),
            appLabel('Fréquence'),
            Wrap(spacing: 8, runSpacing: 4, children: [
              for (final e in frequencesTontine.entries)
                ChoiceChip(
                  label: Text(e.value),
                  selected: _frequence == e.key,
                  showCheckmark: false,
                  onSelected: (_) => setState(() => _frequence = e.key),
                ),
            ]),
            vGap(14),
            appLabel('Nombre de membres (vous compris)'),
            appCard(
              Row(children: [
                IconButton(
                  tooltip: 'Un membre de moins',
                  onPressed: _membres > 3 ? () => setState(() => _membres--) : null,
                  icon: const Icon(AppIcones.retirer),
                ),
                Expanded(
                  child: Semantics(
                    liveRegion: true,
                    child: Text('$_membres membres', textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.navy)),
                  ),
                ),
                IconButton(
                  tooltip: 'Un membre de plus',
                  onPressed: _membres < 20 ? () => setState(() => _membres++) : null,
                  icon: const Icon(AppIcones.ajouter),
                ),
              ]),
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
            ),
            vGap(14),
            appLabel('Ordre de passage'),
            Wrap(spacing: 8, runSpacing: 4, children: [
              ChoiceChip(label: const Text('Ordre d’arrivée'), selected: _ordre == 'FIXE', showCheckmark: false, onSelected: (_) => setState(() => _ordre = 'FIXE')),
              ChoiceChip(label: const Text('Tirage au sort'), selected: _ordre == 'TIRAGE', showCheckmark: false, onSelected: (_) => setState(() => _ordre = 'TIRAGE')),
            ]),
            vGap(4),
            Text(
              _ordre == 'FIXE'
                  ? 'Vous passez en premier, puis chacun dans l’ordre où vous l’avez accepté.'
                  : 'L’ordre est tiré au sort au démarrage. Le tirage peut être vérifié par tous les membres.',
              style: const TextStyle(fontSize: 11, color: AppColors.muted),
            ),
            vGap(14),
            appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Règles appliquées', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: AppColors.ink)),
              vGap(4),
              infoRow('Cagnotte de chaque tour', valide ? fcfa(cotisation * _membres) : '—'),
              infoRow('Garantie de chaque membre', valide ? fcfa(cotisation) : 'une cotisation'),
              infoRow('Délai de grâce', '${regles.delaiGraceJours} jour${regles.delaiGraceJours > 1 ? 's' : ''}'),
              infoRow('Pénalité par retard', '${regles.penaliteRetardPct} % de la cotisation'),
              vGap(4),
              const Text(
                'La garantie est versée par chaque membre avant le démarrage. Elle couvre une cotisation en retard, puis elle est rendue '
                'en fin de cycle, moins les pénalités éventuelles. Votre établissement prélève une petite commission sur chaque cagnotte versée.',
                style: TextStyle(fontSize: 12, color: AppColors.muted),
              ),
            ])),
          ]),
        ),
      ],
    );
  }
}
