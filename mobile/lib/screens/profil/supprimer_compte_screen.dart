import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/cles.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/securite.dart';
import '../../services/client_service.dart';
import '../security/clavier_pin.dart';

/// Mot à taper pour confirmer (vérifié aussi par le serveur).
const motSuppression = 'SUPPRIMER';

/// Suppression du compte, depuis le Profil. Le client lit ce qu'il perd et ce qui est gardé, tape
/// « SUPPRIMER », puis son code PIN. Le serveur refuse tant qu'il reste de l'argent, un coffre, une
/// tontine ou une collecte en cours, et dit quoi faire pour chacun.
class SupprimerCompteScreen extends StatefulWidget {
  /// Appel au serveur (remplacé dans les tests).
  final Future<void> Function(PreuvePin preuve, String confirmation)? supprimer;
  const SupprimerCompteScreen({super.key, this.supprimer});

  @override
  State<SupprimerCompteScreen> createState() => _SupprimerCompteScreenState();
}

class _SupprimerCompteScreenState extends State<SupprimerCompteScreen> {
  final _mot = TextEditingController();
  bool _occupe = false;
  String? _erreur;
  List<String> _obstacles = const [];

  bool get _confirme => _mot.text.trim().toUpperCase() == motSuppression;

  @override
  void initState() {
    super.initState();
    _mot.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _mot.dispose();
    super.dispose();
  }

  Future<void> _supprimer() async {
    final preuve = await demanderPin(context, titre: 'Supprimer mon compte', detail: 'Saisissez votre code PIN pour confirmer.');
    if (preuve == null || !mounted) return;
    setState(() {
      _occupe = true;
      _erreur = null;
      _obstacles = const [];
    });
    try {
      final mot = _mot.text.trim();
      await (widget.supprimer ?? (p, c) => ClientService.instance.supprimerCompte(preuve: p, confirmation: c))(preuve, mot);
      // La session se ferme : l'application revient à l'écran d'accueil.
      messagerNtemo.currentState?.showSnackBar(const SnackBar(content: Text('Votre compte NTÊMO Fin a été supprimé.')));
    } on ErreurApp catch (e) {
      if (!mounted) return;
      setState(() {
        _occupe = false;
        _obstacles = e.obstacles;
        _erreur = e.obstacles.isEmpty ? e.message : null;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    Widget point(IconData icone, String texte, {Color? couleur}) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icone, size: 20, color: couleur ?? palette.onSurfaceVariant),
            const SizedBox(width: 10),
            Expanded(child: Text(texte, style: TextStyle(fontSize: 14, height: 1.35, color: palette.onSurface))),
          ]),
        );
    return AppScrollPage(
      title: 'Supprimer mon compte',
      children: [
        appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Ce que la suppression fait', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: palette.onSurface)),
          vGap(12),
          point(AppIcones.verrou, 'Vous ne pourrez plus vous connecter : mot de passe, code PIN, empreinte et appareils sont effacés.', couleur: AppColors.rouge),
          point(AppIcones.compte, 'Votre compte d’épargne NTÊMO est clôturé. Votre numéro est libéré : vous pourrez créer un nouveau compte plus tard.'),
          point(AppIcones.document,
              'Votre établissement garde votre fiche, vos pièces d’identité et l’historique de vos opérations le temps que la loi l’exige. Ils ne sont plus visibles dans l’application.'),
          point(AppIcones.attention, 'Cette action est définitive.', couleur: AppColors.rouge),
        ])),
        vGap(AppSpace.m),
        appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Avant de supprimer', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: palette.onSurface)),
          vGap(12),
          point(AppIcones.coche, 'Retirez l’argent de votre compte d’épargne, videz et clôturez vos coffres.'),
          point(AppIcones.coche, 'Quittez vos tontines (ou attendez leur fin) et soldez les collectes dont vous êtes responsable.'),
          point(AppIcones.coche, 'Attendez la fin d’une opération en cours.'),
        ])),
        vGap(AppSpace.l),
        if (_obstacles.isNotEmpty)
          Semantics(
            liveRegion: true,
            child: Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: const Color(0xFFFDECEC), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Votre compte ne peut pas encore être supprimé :',
                    style: TextStyle(color: Color(0xFF8C1D18), fontSize: 14, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                for (final o in _obstacles)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Text('• $o', style: const TextStyle(color: Color(0xFF8C1D18), fontSize: 13, height: 1.35)),
                  ),
              ]),
            ),
          ),
        appErreur(_erreur),
        appTextField('Pour confirmer, tapez $motSuppression', controller: _mot, hint: motSuppression, capitalization: TextCapitalization.characters, enabled: !_occupe),
        vGap(AppSpace.s),
        SizedBox(
          width: double.infinity,
          height: 54,
          child: FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.rouge,
              disabledBackgroundColor: AppColors.rouge.withValues(alpha: .4),
              disabledForegroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppSpace.l)),
            ),
            onPressed: _confirme && !_occupe ? _supprimer : null,
            icon: _occupe
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Icon(AppIcones.supprimer),
            label: const Text('Supprimer définitivement', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          ),
        ),
        vGap(AppSpace.s),
        appButtonContour('Garder mon compte', onPressed: _occupe ? null : () => Navigator.of(context).pop()),
      ],
    );
  }
}
