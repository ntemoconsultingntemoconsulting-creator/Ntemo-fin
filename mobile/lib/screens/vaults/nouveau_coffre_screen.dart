import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'coffre_carte.dart';
import 'coffre_screen.dart';
import '../../core/app_icones.dart';

/// Création d'un coffre : nom, catégorie, objectif facultatif, date de déblocage et blocage.
class NouveauCoffreScreen extends StatefulWidget {
  /// Projet choisi d'avance (suggestion de la page Coffres) : catégorie et nom proposés.
  final String? categorie;
  const NouveauCoffreScreen({super.key, this.categorie});
  @override
  State<NouveauCoffreScreen> createState() => _NouveauCoffreScreenState();
}

class _NouveauCoffreScreenState extends State<NouveauCoffreScreen> {
  final _form = GlobalKey<FormState>();
  final _nom = TextEditingController();
  final _objectif = TextEditingController();
  var _categorie = 'MAISON';
  DateTime? _date;
  bool _bloque = false;
  bool _occupe = false;
  String? _erreur;
  // Gardée si l'envoi échoue puis est réessayé : pas de coffre en double.
  final _reference = ClientService.instance.nouvelleReference();

  /// Nom proposé pour chaque projet ; le client peut le changer.
  static const _nomsProposes = {
    'MAISON': 'Ma maison',
    'ETUDES': 'Études des enfants',
    'VEHICULE': 'Ma voiture',
    'VOYAGE': 'Voyage',
    'URGENCE': 'Fonds d’urgence',
    'COMMERCE': 'Mon commerce',
    'FETE': 'Mariage',
  };

  @override
  void initState() {
    super.initState();
    final cat = widget.categorie;
    if (cat != null && categoriesCoffre.containsKey(cat)) {
      _categorie = cat;
      _nom.text = _nomsProposes[cat] ?? '';
    }
  }

  @override
  void dispose() {
    _nom.dispose();
    _objectif.dispose();
    super.dispose();
  }

  Future<void> _choisirDate() async {
    final demain = DateTime.now().add(const Duration(days: 1));
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: _date ?? DateTime(demain.year + 1, demain.month, demain.day),
      firstDate: demain,
      lastDate: DateTime(demain.year + 10, demain.month, demain.day - 1),
      helpText: 'Date de déblocage',
    );
    if (d != null) setState(() => _date = d);
  }

  Future<void> _creer() async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    if (_bloque && _date == null) {
      setState(() => _erreur = 'Choisissez la date jusqu’à laquelle le coffre reste bloqué.');
      return;
    }
    final objectif = _objectif.text.trim().isEmpty ? null : montantSaisi(_objectif.text);
    setState(() => _occupe = true);
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      final k = await ClientService.instance.creerCoffre(
        reference: _reference,
        nom: _nom.text.trim(),
        categorie: _categorie,
        objectif: objectif,
        dateCible: _date,
        bloque: _bloque,
      );
      await argent.rafraichir();
      nav.pushReplacement(MaterialPageRoute(builder: (_) => CoffreScreen(coffreId: k.id, nouveau: true)));
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cond = ArgentPortee.of(context).compte?.conditionsCoffres ?? const ConditionsCoffres();
    return AppScrollPage(
      title: context.tr('Nouveau coffre', "New vault"),
      // L'erreur juste au-dessus du bouton : toujours visible, même en bas d'un long formulaire.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Création…' : 'Créer le coffre', onPressed: _occupe ? null : _creer),
      ]),
      children: [
        Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            CarteSection(icone: AppIcones.coffre, titre: 'Votre projet', champs: [
              appTextField(
                'Nom du coffre',
                key: const Key('champ-nom-coffre'),
                controller: _nom,
                hint: 'Ex. : Terrain à Kintélé',
                capitalization: TextCapitalization.sentences,
                maxLength: 40,
                validator: (v) => (v ?? '').trim().length < 2 ? 'Donnez un nom au coffre (2 caractères au moins).' : null,
              ),
              appLabel('Catégorie'),
              Wrap(spacing: AppSpace.s, runSpacing: AppSpace.s, children: [
                for (final e in categoriesCoffre.entries)
                  PuceIcone(
                    texte: e.value,
                    icone: iconeCoffre(e.key),
                    couleur: couleurCoffre(e.key),
                    choisi: _categorie == e.key,
                    onTap: () => setState(() => _categorie = e.key),
                  ),
              ]),
            ]),
            vGap(AppSpace.l),
            CarteSection(icone: AppIcones.calendrierOk, titre: 'Objectif et date', champs: [
              // Pas de MergeSemantics : le suffixe « FCFA » a son propre nœud, qui ne se fusionne pas
              // (assertion de Flutter à la saisie, arbre d'accessibilité figé sur le web). Le libellé
              // est donc porté par le champ lui-même.
              ExcludeSemantics(child: appLabel('Objectif (facultatif)')),
              Semantics(
                label: 'Objectif (facultatif), en FCFA',
                child: TextFormField(
                  key: const Key('champ-objectif'),
                  controller: _objectif,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
                  decoration: appInputDecoration('Montant à atteindre').copyWith(suffixText: 'FCFA'),
                  validator: (v) {
                    if ((v ?? '').trim().isEmpty) return null;
                    final m = montantSaisi(v!);
                    return m == null || m < 1000 || m > 1000000000 ? 'Entre 1 000 et 1 000 000 000 FCFA.' : null;
                  },
                ),
              ),
              vGap(AppSpace.l),
              appLabel(_bloque ? 'Date de déblocage' : 'Date visée (facultative)'),
              Container(
                padding: const EdgeInsets.fromLTRB(14, 4, 4, 4),
                decoration: BoxDecoration(color: Theme.of(context).scaffoldBackgroundColor, borderRadius: BorderRadius.circular(16)),
                child: Row(children: [
                  Icon(AppIcones.calendrier, color: Theme.of(context).colorScheme.onSurfaceVariant, size: 20),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(_date == null ? 'Aucune date' : jourLisible(_date!),
                        style: TextStyle(fontSize: 14.5, fontWeight: _date == null ? FontWeight.w400 : FontWeight.w600, color: _date == null ? Theme.of(context).colorScheme.onSurfaceVariant : Theme.of(context).colorScheme.onSurface)),
                  ),
                  if (_date != null && !_bloque)
                    IconButton(tooltip: 'Retirer la date', onPressed: () => setState(() => _date = null), icon: const Icon(AppIcones.fermer, size: 18)),
                  TextButton(onPressed: _choisirDate, child: Text(_date == null ? context.tr('Choisir', "Choose") : 'Changer')),
                ]),
              ),
              // Seul l'encadré du conseil suit la saisie de l'objectif (pas tout le formulaire).
              ListenableBuilder(
                listenable: _objectif,
                builder: (context, _) {
                  final objectif = montantSaisi(_objectif.text);
                  final conseil = objectif == null || objectif < 1000 || _date == null
                      ? null
                      : epargneMensuelleConseillee(objectif, _date!, DateTime.now());
                  if (conseil == null) return const SizedBox.shrink();
                  return Padding(
                    padding: const EdgeInsets.only(top: AppSpace.m),
                    child: Container(
                      padding: const EdgeInsets.all(AppSpace.m),
                      decoration: BoxDecoration(color: Theme.of(context).colorScheme.primaryContainer, borderRadius: BorderRadius.circular(16)),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Icon(AppIcones.conseil, color: Theme.of(context).colorScheme.primary, size: 20),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text.rich(
                            TextSpan(style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurface, height: 1.4), children: [
                              const TextSpan(text: 'Soit environ '),
                              TextSpan(text: '${fcfa(conseil)} par mois', style: TextStyle(fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary)),
                              TextSpan(text: ' à mettre de côté d’ici le ${jourLisible(_date!)}.'),
                            ]),
                          ),
                        ),
                      ]),
                    ),
                  );
                },
              ),
            ]),
            vGap(AppSpace.l),
            appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              MergeSemantics(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => setState(() => _bloque = !_bloque),
                  child: Row(children: [
                    TuileIcone(icone: _bloque ? AppIcones.cadenas : AppIcones.debloque, couleur: _bloque ? AppColors.navy : AppColors.blue, taille: 36),
                    const SizedBox(width: AppSpace.m),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('Bloquer jusqu’à la date', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface)),
                        Text('Pour ne pas être tenté d’y toucher.', style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                      ]),
                    ),
                    Switch(
                      value: _bloque,
                      activeThumbColor: Colors.white,
                      activeTrackColor: AppColors.blue,
                      onChanged: (v) => setState(() => _bloque = v),
                    ),
                  ]),
                ),
              ),
              vGap(AppSpace.m),
              NoteInfo(
                icone: AppIcones.info,
                texte: _bloque
                    ? 'Avant la date, un retrait reste possible mais il est différé de ${cond.delaiJours} jour${cond.delaiJours > 1 ? 's' : ''}'
                        '${cond.fraisPct > 0 ? ' et coûte ${pourcentage(cond.fraisPct)} du montant retiré' : ''}. '
                        'Le blocage et la date ne pourront plus être changés.'
                    : 'Sans blocage, vous pouvez retirer l’argent du coffre à tout moment, sans frais.',
              ),
            ])),
          ]),
        ),
      ],
    );
  }
}
