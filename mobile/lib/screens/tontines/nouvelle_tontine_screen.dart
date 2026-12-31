import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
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
      title: context.tr('Nouvelle tontine', "New tontine"),
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Création…' : 'Créer la tontine', onPressed: _occupe ? null : _creer),
      ]),
      children: [
        Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            CarteSection(icone: AppIcones.tontine, titre: 'Votre tontine', champs: [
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
            ]),
            vGap(AppSpace.l),
            CarteSection(icone: AppIcones.calendrier, titre: 'Cotisation et rythme', champs: [
              // Pas de MergeSemantics : le suffixe « FCFA » a son propre nœud, qui ne se fusionne pas
              // (assertion de Flutter à la saisie). Le libellé est porté par le champ lui-même.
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
              vGap(AppSpace.l),
              appLabel('Fréquence'),
              Wrap(spacing: AppSpace.s, runSpacing: AppSpace.s, children: [
                for (final e in frequencesTontine.entries)
                  PuceChoix(texte: e.value, choisi: _frequence == e.key, onTap: () => setState(() => _frequence = e.key)),
              ]),
            ]),
            vGap(AppSpace.l),
            CarteSection(icone: AppIcones.communaute, titre: 'Membres', champs: [
              appLabel('Nombre de membres (vous compris)'),
              Container(
                padding: const EdgeInsets.all(AppSpace.xs),
                decoration: BoxDecoration(color: Theme.of(context).scaffoldBackgroundColor, borderRadius: BorderRadius.circular(18)),
                child: Row(children: [
                  _BoutonRond(
                    icone: AppIcones.retirer,
                    libelle: 'Un membre de moins',
                    onPressed: _membres > 3 ? () => setState(() => _membres--) : null,
                  ),
                  Expanded(
                    child: Semantics(
                      liveRegion: true,
                      child: Text('$_membres membres', textAlign: TextAlign.center, style: AppTexte.montant(18)),
                    ),
                  ),
                  _BoutonRond(
                    icone: AppIcones.ajouter,
                    libelle: 'Un membre de plus',
                    onPressed: _membres < 20 ? () => setState(() => _membres++) : null,
                  ),
                ]),
              ),
              vGap(AppSpace.l),
              appLabel('Ordre de passage'),
              Wrap(spacing: AppSpace.s, runSpacing: AppSpace.s, children: [
                PuceChoix(texte: 'Ordre d’arrivée', choisi: _ordre == 'FIXE', onTap: () => setState(() => _ordre = 'FIXE')),
                PuceChoix(texte: 'Tirage au sort', choisi: _ordre == 'TIRAGE', onTap: () => setState(() => _ordre = 'TIRAGE')),
              ]),
              vGap(AppSpace.s),
              NoteInfo(
                icone: AppIcones.info,
                texte: _ordre == 'FIXE'
                    ? 'Vous passez en premier, puis chacun dans l’ordre où vous l’avez accepté.'
                    : 'L’ordre est tiré au sort au démarrage. Le tirage peut être vérifié par tous les membres.',
              ),
            ]),
            vGap(AppSpace.l),
            Padding(
              padding: const EdgeInsets.only(left: AppSpace.xs, bottom: AppSpace.s),
              child: Text('Règles appliquées', style: AppTexte.titreSection),
            ),
            CarteRecapitulatif(lignes: [
              ligneRecap('Garantie de chaque membre', valide ? fcfa(cotisation) : 'une cotisation'),
              ligneRecap('Délai de grâce', '${regles.delaiGraceJours} jour${regles.delaiGraceJours > 1 ? 's' : ''}'),
              ligneRecap('Pénalité par retard', '${regles.penaliteRetardPct} % de la cotisation'),
              ligneRecap('Cagnotte de chaque tour', valide ? fcfa(cotisation * _membres) : '—', total: true),
            ]),
            vGap(AppSpace.m),
            const NoteInfo(
              icone: AppIcones.garantie,
              texte: 'La garantie est versée par chaque membre avant le démarrage. Elle couvre une cotisation en retard, puis elle est rendue '
                  'en fin de cycle, moins les pénalités éventuelles. Votre établissement prélève une petite commission sur chaque cagnotte versée.',
            ),
          ]),
        ),
      ],
    );
  }
}

/// Bouton rond « − » / « + » du nombre de membres.
class _BoutonRond extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final VoidCallback? onPressed;
  const _BoutonRond({required this.icone, required this.libelle, this.onPressed});

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: libelle,
        onPressed: onPressed,
        style: IconButton.styleFrom(
          backgroundColor: Theme.of(context).colorScheme.surface,
          foregroundColor: AppColors.blue,
          disabledBackgroundColor: Colors.white.withValues(alpha: .6),
          fixedSize: const Size(46, 46),
        ),
        icon: Icon(icone, size: 20),
      );
}
