import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/collecte.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'collecte_detail_screen.dart';
import '../../core/app_icones.dart';

/// Création d'une collecte [COT-01] : le créateur en est le trésorier ; il désigne un validateur,
/// qui approuvera chaque retrait avec lui.
class NouvelleCollecteScreen extends StatefulWidget {
  const NouvelleCollecteScreen({super.key});
  @override
  State<NouvelleCollecteScreen> createState() => _NouvelleCollecteScreenState();
}

class _NouvelleCollecteScreenState extends State<NouvelleCollecteScreen> {
  final _form = GlobalKey<FormState>();
  final _titre = TextEditingController();
  final _description = TextEditingController();
  final _objectif = TextEditingController();
  final _validateur = TextEditingController();
  String _categorie = 'MARIAGE';
  DateTime? _cloture;
  bool _afficherMontants = true;
  bool _occupe = false;
  String? _erreur;
  // Gardée si l'on réessaie : le serveur ne crée jamais deux fois la même collecte.
  final _reference = ClientService.instance.nouvelleReference();

  @override
  void dispose() {
    for (final c in [_titre, _description, _objectif, _validateur]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _choisirDate() async {
    final demain = DateTime.now().add(const Duration(days: 1));
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: _cloture ?? demain.add(const Duration(days: 30)),
      firstDate: demain,
      lastDate: demain.add(const Duration(days: 364)),
      helpText: 'Date de clôture',
    );
    if (d != null) setState(() => _cloture = d);
  }

  /// Numéro saisi (06 123 45 67) au format international.
  String? get _numeroValidateur {
    final n = _validateur.text.replaceAll(RegExp(r'\D'), '');
    return RegExp(r'^0[456]\d{7}$').hasMatch(n) ? '+242$n' : null;
  }

  Future<void> _creer() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final nav = Navigator.of(context);
    try {
      final c = await ClientService.instance.creerCollecte(
        reference: _reference,
        titre: _titre.text.trim(),
        description: _description.text.trim().isEmpty ? null : _description.text.trim(),
        categorie: _categorie,
        objectif: _objectif.text.trim().isEmpty ? null : montantSaisi(_objectif.text),
        dateCloture: _cloture,
        afficherMontants: _afficherMontants,
        validateurTelephone: _numeroValidateur!,
      );
      nav.pushReplacement(MaterialPageRoute(builder: (_) => CollecteDetailScreen(collecte: c, nouvelle: true)));
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) => AppScrollPage(
        title: 'Nouvelle collecte',
        // L'erreur juste au-dessus du bouton : toujours visible.
        bottom: Column(mainAxisSize: MainAxisSize.min, children: [
          appErreur(_erreur),
          appButton(_occupe ? 'Création…' : 'Créer la collecte', onPressed: _occupe ? null : _creer),
        ]),
        children: [
          Form(
            key: _form,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              appTextField('Titre', controller: _titre, hint: 'Ex. : Mariage de Grâce et Paul', maxLength: 60, capitalization: TextCapitalization.sentences,
                  validator: (v) => (v ?? '').trim().length < 3 ? 'Le titre compte au moins 3 caractères.' : null),
              appLabel('Pour quelle occasion ?'),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final e in categoriesCollecte.entries)
                  ChoiceChip(
                    avatar: Icon(iconeCollecte(e.key), size: 16, color: couleurCollecte(e.key)),
                    label: Text(e.value),
                    showCheckmark: false,
                    selectedColor: couleurCollecte(e.key).withValues(alpha: .12),
                    side: BorderSide(color: _categorie == e.key ? couleurCollecte(e.key) : AppColors.line),
                    labelStyle: TextStyle(
                      color: _categorie == e.key ? couleurCollecte(e.key) : AppColors.ink,
                      fontWeight: _categorie == e.key ? FontWeight.w700 : FontWeight.w500,
                    ),
                    selected: _categorie == e.key,
                    onSelected: (_) => setState(() => _categorie = e.key),
                  ),
              ]),
              vGap(12),
              appTextField('Description (facultatif)', controller: _description, maxLength: 300, capitalization: TextCapitalization.sentences),
              appTextField('Objectif en FCFA (facultatif)', controller: _objectif, type: TextInputType.number, hint: 'Ex. : 500000', maxLength: 10,
                  validator: (v) {
                if ((v ?? '').trim().isEmpty) return null;
                final m = montantSaisi(v!);
                return m == null || m < 1000 ? 'Objectif : 1 000 FCFA au moins.' : null;
              }),
              appLabel('Date de clôture (facultatif)'),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _choisirDate,
                    icon: const Icon(AppIcones.calendrier),
                    label: Text(_cloture == null ? 'Choisir la date' : jourLisible(_cloture!)),
                  ),
                ),
                if (_cloture != null) IconButton(tooltip: 'Sans date de clôture', onPressed: () => setState(() => _cloture = null), icon: const Icon(AppIcones.fermer)),
              ]),
              vGap(4),
              const Text('Sans date, la collecte reste ouverte jusqu’à ce que vous la cloriez.', style: TextStyle(fontSize: 11, color: AppColors.muted)),
              vGap(16),
              ExcludeSemantics(child: appLabel('Numéro du validateur')),
              // Pas de MergeSemantics ici : le préfixe +242 a son propre nœud, qui ne se fusionne pas.
              Semantics(
                label: 'Numéro du validateur',
                child: TextFormField(
                  controller: _validateur,
                  keyboardType: TextInputType.phone,
                  inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d ]')), LengthLimitingTextInputFormatter(13)],
                  decoration: appInputDecoration('Ex. : 06 123 45 67').copyWith(prefixText: '+242 '),
                  validator: (_) => _numeroValidateur == null ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).' : null,
                ),
              ),
              vGap(4),
              const Text(
                'Un proche de confiance, client vérifié de votre établissement. Chaque retrait que vous demanderez devra être approuvé par lui.',
                style: TextStyle(fontSize: 11, color: AppColors.muted),
              ),
              vGap(8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _afficherMontants,
                onChanged: (v) => setState(() => _afficherMontants = v),
                activeThumbColor: AppColors.green,
                title: const Text('Montrer le total aux contributeurs', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                subtitle: const Text('Sinon, chacun ne voit que ce qu’il a donné. Vous et le validateur voyez toujours tout.', style: TextStyle(fontSize: 11)),
              ),
            ]),
          ),
          appCard(const Text(
            'Les contributions arrivent sur un compte propre à la collecte, dans votre établissement. '
            'Les retraits vont sur votre épargne, après l’accord du validateur (et de l’établissement pour les gros montants). '
            'L’établissement prélève une commission sur chaque retrait.',
            style: TextStyle(fontSize: 12, color: AppColors.muted),
          ), color: AppColors.bleuClair),
        ],
      );
}
