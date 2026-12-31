import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../models/collecte.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'collecte_detail_screen.dart';
import '../../core/app_icones.dart';

/// Création d'une collecte [COT-01] : le créateur en est le trésorier ; il désigne un validateur,
/// qui approuvera chaque retrait avec lui.
class NouvelleCollecteScreen extends StatefulWidget {
  /// Catégorie déjà choisie (suggestion de la liste vide).
  final String? categorie;
  const NouvelleCollecteScreen({super.key, this.categorie});
  @override
  State<NouvelleCollecteScreen> createState() => _NouvelleCollecteScreenState();
}

class _NouvelleCollecteScreenState extends State<NouvelleCollecteScreen> {
  final _form = GlobalKey<FormState>();
  final _titre = TextEditingController();
  final _description = TextEditingController();
  final _objectif = TextEditingController();
  final _validateur = TextEditingController();
  late String _categorie = widget.categorie ?? 'MARIAGE';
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
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final teinte = couleurCollecte(_categorie);
    final demain = DateTime.now().add(const Duration(days: 1));
    DateTime dans(int jours) => DateUtils.dateOnly(DateTime.now().add(Duration(days: jours)));
    return AppScrollPage(
      title: context.tr('Nouvelle collecte', "New fundraiser"),
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Création…' : 'Créer la collecte', onPressed: _occupe ? null : _creer),
      ]),
      children: [
        // Aperçu en direct : la carte de la collecte telle que les proches la verront.
        ExcludeSemantics(
          child: ListenableBuilder(
            listenable: Listenable.merge([_titre, _objectif]),
            builder: (context, _) {
              final objectif = montantSaisi(_objectif.text);
              return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('APERÇU', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .8, color: palette.onSurfaceVariant)),
                vGap(AppSpace.s),
                CarteNtemo(
                  couleurs: CarteNtemo.depuis(teinte),
                  entete: EnteteCarte(icone: iconeCollecte(_categorie), texte: categoriesCollecte[_categorie] ?? _categorie),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(
                      _titre.text.trim().isEmpty ? 'Votre collecte' : _titre.text.trim(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700),
                    ),
                    vGap(AppSpace.m),
                    Text('0 FCFA', style: AppTexte.montant(28, couleur: Colors.white)),
                    Text(
                      objectif != null && objectif >= 1000 ? 'collectés sur ${fcfa(objectif)}' : 'collectés',
                      style: const TextStyle(color: blanc85, fontSize: 12.5),
                    ),
                    if (objectif != null && objectif >= 1000) ...[
                      vGap(AppSpace.m),
                      const BarreProgression(valeur: 0, couleur: Colors.white, fond: Colors.white24),
                    ],
                    vGap(AppSpace.m),
                    Text(
                      _cloture == null ? 'Ouverte jusqu’à ce que vous la cloriez' : 'Clôture le ${jourLisible(_cloture!)}',
                      style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600),
                    ),
                  ]),
                ),
              ]);
            },
          ),
        ),
        vGap(AppSpace.xl),
        Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SectionNumerotee(numero: 1, titre: 'L’occasion', couleur: teinte, children: [
              appTextField('Titre', controller: _titre, hint: 'Ex. : Mariage de Grâce et Paul', maxLength: 60, capitalization: TextCapitalization.sentences,
                  validator: (v) => (v ?? '').trim().length < 3 ? 'Le titre compte au moins 3 caractères.' : null),
              appLabel('Pour quelle occasion ?'),
              GrilleChoix(
                choix: [for (final e in categoriesCollecte.entries) (e.key, e.value, iconeCollecte(e.key), couleurCollecte(e.key))],
                choisi: _categorie,
                onChoix: (c) => setState(() => _categorie = c),
              ),
              vGap(AppSpace.l),
              appTextField('Description (facultatif)', controller: _description, maxLength: 300, capitalization: TextCapitalization.sentences,
                  hint: 'Ce que finance la collecte, en quelques mots'),
            ]),
            vGap(AppSpace.m),
            SectionNumerotee(numero: 2, titre: 'Objectif et clôture', aide: 'Facultatifs : sans objectif ni date, la collecte reste simplement ouverte.', couleur: teinte, children: [
              appTextField('Objectif en FCFA (facultatif)', controller: _objectif, type: TextInputType.number, hint: 'Ex. : 500000', maxLength: 10,
                  validator: (v) {
                if ((v ?? '').trim().isEmpty) return null;
                final m = montantSaisi(v!);
                return m == null || m < 1000 ? 'Objectif : 1 000 FCFA au moins.' : null;
              }),
              ListenableBuilder(
                listenable: _objectif,
                builder: (context, _) => PucesRaccourcis<int>(
                  couleur: teinte,
                  raccourcis: const [('100 000', 100000), ('250 000', 250000), ('500 000', 500000), ('1 million', 1000000)],
                  choisi: montantSaisi(_objectif.text),
                  onChoix: (m) => _objectif.text = '$m',
                ),
              ),
              vGap(AppSpace.l),
              appLabel('Date de clôture (facultatif)'),
              ChampDateFormulaire(
                date: _cloture,
                vide: 'Sans date de clôture',
                onChoisir: _choisirDate,
                onRetirer: () => setState(() => _cloture = null),
              ),
              vGap(AppSpace.s),
              PucesRaccourcis<int>(
                couleur: teinte,
                raccourcis: const [('Dans 1 semaine', 7), ('2 semaines', 14), ('1 mois', 30), ('3 mois', 90)],
                choisi: _cloture == null ? null : [7, 14, 30, 90].where((j) => DateUtils.isSameDay(dans(j), _cloture)).firstOrNull,
                onChoix: (j) => setState(() => _cloture = dans(j).isBefore(demain) ? demain : dans(j)),
              ),
              vGap(AppSpace.m),
              const NoteInfo(icone: AppIcones.info, texte: 'Sans date, la collecte reste ouverte jusqu’à ce que vous la cloriez.'),
            ]),
            vGap(AppSpace.m),
            SectionNumerotee(
              numero: 3,
              titre: 'Sécurité des retraits',
              aide: 'Vous êtes le trésorier. Un proche de confiance valide avec vous chaque retrait.',
              couleur: teinte,
              children: [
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
                vGap(AppSpace.s),
                const NoteInfo(
                  icone: AppIcones.securite,
                  texte: 'Un proche de confiance, client vérifié de votre établissement. Chaque retrait que vous demanderez devra être approuvé par lui.',
                ),
                vGap(AppSpace.m),
                Material(
                  color: palette.surface,
                  borderRadius: BorderRadius.circular(16),
                  child: SwitchListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: AppSpace.m),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                    value: _afficherMontants,
                    onChanged: (v) => setState(() => _afficherMontants = v),
                    activeThumbColor: Colors.white,
                    activeTrackColor: teinte,
                    secondary: TuileIcone(icone: _afficherMontants ? AppIcones.voir : AppIcones.masquer, couleur: teinte, taille: 38),
                    title: Text('Montrer le total aux contributeurs', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: palette.onSurface)),
                    subtitle: Text('Sinon, chacun ne voit que ce qu’il a donné. Vous et le validateur voyez toujours tout.',
                        style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
                  ),
                ),
              ],
            ),
          ]),
        ),
        vGap(AppSpace.l),
        const EncadreInfo(
          icone: AppIcones.info,
          texte: 'Les contributions arrivent sur un compte propre à la collecte, dans votre établissement. '
              'Les retraits vont sur votre épargne, après l’accord du validateur (et de l’établissement pour les gros montants). '
              'L’établissement prélève une commission sur chaque retrait.',
        ),
      ],
    );
  }
}
