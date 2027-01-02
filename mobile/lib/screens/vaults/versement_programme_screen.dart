import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';

/// Programmer (ou modifier, ou réactiver) un versement de l'épargne vers un coffre [COF-02] :
/// montant, chaque semaine ou chaque mois, jour ; confirmé par le code PIN, comme tout accord qui
/// fait sortir de l'argent de l'épargne.
class VersementProgrammeScreen extends StatefulWidget {
  final String coffreId;
  const VersementProgrammeScreen({super.key, required this.coffreId});
  @override
  State<VersementProgrammeScreen> createState() => _VersementProgrammeScreenState();
}

class _VersementProgrammeScreenState extends State<VersementProgrammeScreen> {
  final _montant = TextEditingController();
  bool _hebdomadaire = false;
  int _jour = 1;
  bool _initialise = false;
  bool _occupe = false;
  String? _erreur;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_initialise) return;
    _initialise = true;
    final v = ArgentPortee.maybeOf(context)?.compte?.coffre(widget.coffreId)?.versement;
    final aujourdhui = DateTime.now();
    if (v != null) {
      _montant.text = '${v.montant}';
      _hebdomadaire = v.hebdomadaire;
      _jour = v.jour;
    } else {
      // Par défaut : le jour du mois d'aujourd'hui (28 au plus).
      _jour = aujourdhui.day.clamp(1, jourMoisMax);
    }
  }

  @override
  void dispose() {
    _montant.dispose();
    super.dispose();
  }

  void _frequence(bool hebdomadaire) => setState(() {
        if (hebdomadaire == _hebdomadaire) return;
        _hebdomadaire = hebdomadaire;
        final n = DateTime.now();
        _jour = hebdomadaire ? n.weekday : n.day.clamp(1, jourMoisMax);
      });

  Future<void> _enregistrer(CoffreClient k) async {
    final m = montantSaisi(_montant.text);
    if (m == null || m < 100) {
      setState(() => _erreur = 'Saisissez un montant d’au moins 100 FCFA.');
      return;
    }
    setState(() => _erreur = null);
    final preuve = await demanderPin(context, titre: '${fcfa(m)} ${rythmeVersement(_hebdomadaire, _jour).toLowerCase()}', detail: 'Saisissez votre code PIN pour autoriser ce versement programmé.');
    if (preuve == null || !mounted) return;
    setState(() => _occupe = true);
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      await ClientService.instance.programmerVersement(coffreId: k.id, montant: m, hebdomadaire: _hebdomadaire, jour: _jour, preuve: preuve);
      await argent.rafraichir();
      nav.pop(true);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final k = ArgentPortee.of(context).compte?.coffre(widget.coffreId);
    if (k == null) {
      return const AppPage(title: 'Versement programmé', child: EmptyState(icon: AppIcones.cadenas, title: 'Coffre introuvable', message: 'Il a peut-être été clôturé.'));
    }
    final palette = Theme.of(context).colorScheme;
    final premier = prochaineEcheance(_hebdomadaire, _jour, DateTime.now());
    final modification = k.versement != null;
    return AppScrollPage(
      title: modification ? 'Modifier le versement' : 'Versement programmé',
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(
          modification ? (k.versement!.actif ? 'Enregistrer' : 'Réactiver') : 'Programmer le versement',
          onPressed: _occupe ? null : () => _enregistrer(k),
        ),
      ]),
      children: [
        Text.rich(
          TextSpan(style: TextStyle(fontSize: 13.5, color: palette.onSurfaceVariant, height: 1.45), children: [
            const TextSpan(text: 'Chaque échéance, une somme passe de votre épargne au coffre '),
            TextSpan(text: '« ${k.nom} »', style: TextStyle(fontWeight: FontWeight.w700, color: palette.onSurface)),
            TextSpan(
              text: k.estParticipant
                  ? ' ${deNom(k.proprietaire ?? 'votre proche')}, sans frais. Cet argent appartient ensuite au propriétaire du coffre.'
                  : ', sans frais et sans que vous ayez à y penser.',
            ),
          ]),
        ),
        vGap(AppSpace.l),
        SectionNumerotee(numero: 1, titre: 'Montant de chaque versement', children: [
          SaisieMontant(
            controller: _montant,
            champ: const Key('champ-montant-versement'),
            libelle: 'Montant en FCFA',
            montants: const [1000, 2000, 5000, 10000],
          ),
        ]),
        vGap(AppSpace.m),
        SectionNumerotee(numero: 2, titre: 'Fréquence', children: [
          GrilleChoix(
            colonnes: 2,
            choix: const [
              ('SEMAINE', 'Chaque semaine', AppIcones.automatique, AppColors.blue),
              ('MOIS', 'Chaque mois', AppIcones.calendrier, AppColors.blue),
            ],
            choisi: _hebdomadaire ? 'SEMAINE' : 'MOIS',
            onChoix: (c) => _frequence(c == 'SEMAINE'),
          ),
        ]),
        vGap(AppSpace.m),
        SectionNumerotee(
          numero: 3,
          titre: _hebdomadaire ? 'Jour de la semaine' : 'Jour du mois',
          aide: _hebdomadaire ? null : 'Jusqu’au 28, pour que le versement ait lieu chaque mois, février compris.',
          children: [
            _GrilleJours(
              jours: [
                if (_hebdomadaire)
                  for (var j = 1; j <= 7; j++) (j, joursSemaine[j - 1].substring(0, 3), joursSemaine[j - 1])
                else
                  for (var j = 1; j <= jourMoisMax; j++) (j, '$j', 'Le $j'),
              ],
              prefixe: _hebdomadaire ? 'jour-semaine' : 'jour-mois',
              choisi: _jour,
              onChoix: (j) => setState(() => _jour = j),
            ),
          ],
        ),
        vGap(AppSpace.l),
        EncadreInfo(
          icone: AppIcones.calendrierOk,
          texte: '${rythmeVersement(_hebdomadaire, _jour)}. Premier versement le ${jourLisible(premier)}.',
        ),
        vGap(AppSpace.m),
        const NoteInfo(
          icone: AppIcones.info,
          texte: 'Le versement part le jour de l’échéance, dans la nuit. La veille, vous êtes prévenu si votre épargne ne suffit pas. '
              'Sans argent, il est retenté à l’échéance suivante ; après trois échecs de suite, il est suspendu. '
              'Vous pouvez le modifier ou l’arrêter à tout moment depuis le coffre.',
        ),
      ],
    );
  }
}

/// Jours à choisir, sur 7 colonnes : les jours de la semaine tiennent sur une ligne, ceux du mois
/// sur quatre semaines.
class _GrilleJours extends StatelessWidget {
  /// (jour, texte, ce que lit le lecteur d'écran).
  final List<(int, String, String)> jours;
  final String prefixe;
  final int choisi;
  final ValueChanged<int> onChoix;
  const _GrilleJours({required this.jours, required this.prefixe, required this.choisi, required this.onChoix});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return LayoutBuilder(builder: (context, c) {
      const ecart = 6.0;
      final cote = (c.maxWidth - ecart * 6) / 7;
      return Wrap(spacing: ecart, runSpacing: ecart, children: [
        for (final (j, texte, lu) in jours)
          Semantics(
            button: true,
            selected: j == choisi,
            label: lu,
            excludeSemantics: true,
            child: Material(
              color: j == choisi ? AppColors.blue : palette.surface,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
                side: BorderSide(color: j == choisi ? AppColors.blue : palette.outlineVariant),
              ),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                key: Key('$prefixe-$j'),
                onTap: () => onChoix(j),
                child: SizedBox(
                  width: cote,
                  height: 44,
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          texte,
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            fontFeatures: const [FontFeature.tabularFigures()],
                            color: j == choisi ? Colors.white : palette.onSurface,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ]);
    });
  }
}
