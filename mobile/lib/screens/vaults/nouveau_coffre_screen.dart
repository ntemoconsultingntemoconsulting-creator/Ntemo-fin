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

  /// Choisir une catégorie : le nom proposé remplace le nom tant que le client ne l'a pas changé.
  void _choisirCategorie(String cat) => setState(() {
        final nom = _nom.text.trim();
        if (nom.isEmpty || _nomsProposes.containsValue(nom)) _nom.text = _nomsProposes[cat] ?? '';
        _categorie = cat;
      });

  /// Date dans [mois] mois, à la même date.
  DateTime _dansMois(int mois) {
    final n = DateTime.now();
    return DateTime(n.year, n.month + mois, n.day);
  }

  @override
  Widget build(BuildContext context) {
    final cond = ArgentPortee.of(context).compte?.conditionsCoffres ?? const ConditionsCoffres();
    final palette = Theme.of(context).colorScheme;
    final teinte = couleurCoffre(_categorie);
    return AppScrollPage(
      title: context.tr('Nouveau coffre', "New vault"),
      // L'erreur juste au-dessus du bouton : toujours visible, même en bas d'un long formulaire.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Création…' : 'Créer le coffre', onPressed: _occupe ? null : _creer),
      ]),
      children: [
        // Aperçu en direct : la carte du coffre telle qu'elle apparaîtra.
        ExcludeSemantics(
          child: ListenableBuilder(
            listenable: Listenable.merge([_nom, _objectif]),
            builder: (context, _) {
              final objectif = montantSaisi(_objectif.text);
              return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('APERÇU', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .8, color: palette.onSurfaceVariant)),
                vGap(AppSpace.s),
                CarteCoffre(
                  coffre: CoffreClient(
                    id: 'apercu',
                    nom: _nom.text.trim().isEmpty ? 'Mon coffre' : _nom.text.trim(),
                    categorie: _categorie,
                    objectif: objectif != null && objectif >= 1000 ? objectif : null,
                    dateCible: _date,
                    bloque: _bloque,
                    libre: !_bloque,
                  ),
                ),
              ]);
            },
          ),
        ),
        vGap(AppSpace.xl),
        Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SectionNumerotee(numero: 1, titre: 'Votre projet', couleur: teinte, children: [
              GrilleChoix(
                choix: [for (final e in categoriesCoffre.entries) (e.key, e.value, iconeCoffre(e.key), couleurCoffre(e.key))],
                choisi: _categorie,
                onChoix: _choisirCategorie,
              ),
              vGap(AppSpace.l),
              appTextField(
                'Nom du coffre',
                key: const Key('champ-nom-coffre'),
                controller: _nom,
                hint: 'Ex. : Terrain à Kintélé',
                capitalization: TextCapitalization.sentences,
                maxLength: 40,
                validator: (v) => (v ?? '').trim().length < 2 ? 'Donnez un nom au coffre (2 caractères au moins).' : null,
              ),
            ]),
            vGap(AppSpace.m),
            SectionNumerotee(numero: 2, titre: 'Objectif et date', aide: 'Facultatifs : ils vous aident à suivre votre progression.', couleur: teinte, children: [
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
              vGap(AppSpace.s),
              ListenableBuilder(
                listenable: _objectif,
                builder: (context, _) => PucesRaccourcis<int>(
                  couleur: teinte,
                  raccourcis: const [('100 000', 100000), ('500 000', 500000), ('1 million', 1000000), ('5 millions', 5000000)],
                  choisi: montantSaisi(_objectif.text),
                  onChoix: (m) => _objectif.text = '$m',
                ),
              ),
              vGap(AppSpace.l),
              appLabel(_bloque ? 'Date de déblocage' : 'Date visée (facultative)'),
              ChampDateFormulaire(
                date: _date,
                onChoisir: _choisirDate,
                onRetirer: _bloque ? null : () => setState(() => _date = null),
              ),
              vGap(AppSpace.s),
              PucesRaccourcis<int>(
                couleur: teinte,
                raccourcis: const [('Dans 6 mois', 6), ('1 an', 12), ('2 ans', 24), ('5 ans', 60)],
                choisi: _date == null ? null : [6, 12, 24, 60].where((m) => DateUtils.isSameDay(_dansMois(m), _date)).firstOrNull,
                onChoix: (m) => setState(() => _date = _dansMois(m)),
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
                      decoration: BoxDecoration(color: teinte.withValues(alpha: .1), borderRadius: BorderRadius.circular(16)),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Icon(AppIcones.conseil, color: teinte, size: 20),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text.rich(
                            TextSpan(style: TextStyle(fontSize: 13, color: palette.onSurface, height: 1.4), children: [
                              const TextSpan(text: 'Soit environ '),
                              TextSpan(text: '${fcfa(conseil)} par mois', style: TextStyle(fontWeight: FontWeight.w800, color: teinte)),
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
            vGap(AppSpace.m),
            SectionNumerotee(numero: 3, titre: 'Retrait de l’argent', couleur: teinte, children: [
              _OptionRetrait(
                icone: AppIcones.debloque,
                titre: 'Retrait libre',
                detail: 'À tout moment, sans frais.',
                choisi: !_bloque,
                couleur: teinte,
                onTap: () => setState(() => _bloque = false),
              ),
              vGap(AppSpace.s),
              _OptionRetrait(
                icone: AppIcones.cadenas,
                titre: 'Bloquer jusqu’à la date',
                detail: cond.tauxRemuneration > 0
                    ? 'Pour ne pas être tenté d’y toucher. Rapporte ${tauxLisible(cond.tauxRemuneration)} par an.'
                    : 'Pour ne pas être tenté d’y toucher.',
                choisi: _bloque,
                couleur: teinte,
                onTap: () => setState(() => _bloque = true),
              ),
              if (_bloque && cond.tauxRemuneration > 0) ...[
                vGap(AppSpace.m),
                EncadreInfo(
                  icone: AppIcones.epargner,
                  texte: 'Votre épargne bloquée rapporte ${tauxLisible(cond.tauxRemuneration)} par an, jusqu’à la date de déblocage : '
                      'environ ${fcfa(interetsSurUnAn(100000, cond.tauxRemuneration))} sur un an pour ${fcfa(100000)}. '
                      'Les intérêts sont versés dans le coffre chaque mois. Ce taux est fixé aujourd’hui pour toute la durée du coffre.',
                ),
              ],
              vGap(AppSpace.m),
              NoteInfo(
                icone: AppIcones.info,
                texte: _bloque
                    ? 'Avant la date, un retrait reste possible mais il est différé de ${cond.delaiJours} jour${cond.delaiJours > 1 ? 's' : ''}'
                        '${cond.fraisPct > 0 ? ' et coûte ${pourcentage(cond.fraisPct)} du montant retiré' : ''}. '
                        'Le blocage et la date ne pourront plus être changés.'
                    : 'Sans blocage, vous pouvez retirer l’argent du coffre à tout moment, sans frais.',
              ),
            ]),
          ]),
        ),
      ],
    );
  }
}

/// Une façon de retirer l'argent (libre ou bloqué), choisie comme un bouton radio.
class _OptionRetrait extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String detail;
  final bool choisi;
  final Color couleur;
  final VoidCallback onTap;
  const _OptionRetrait({required this.icone, required this.titre, required this.detail, required this.choisi, required this.couleur, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: choisi,
      button: true,
      child: Material(
        color: choisi ? couleur.withValues(alpha: .1) : palette.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: choisi ? couleur : Colors.transparent, width: 1.6),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(children: [
              TuileIcone(icone: icone, couleur: couleur, taille: 38),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(titre, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: palette.onSurface)),
                  Text(detail, style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant)),
                ]),
              ),
              AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                width: 22,
                height: 22,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: choisi ? couleur : Colors.transparent,
                  border: Border.all(color: choisi ? couleur : palette.outlineVariant, width: 2),
                ),
                child: choisi ? const Icon(AppIcones.coche, size: 13, color: Colors.white) : null,
              ),
            ]),
          ),
        ),
      ),
    );
  }
}
