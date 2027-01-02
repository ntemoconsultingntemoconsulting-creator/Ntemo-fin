import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/offre.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';

/// Code de l'offre dont profite le client : tous les comptes sont pour l'instant sur l'offre gratuite
/// (le serveur applique ses limites), le paiement d'un abonnement n'étant pas encore ouvert.
const offreActuelle = 'GRATUIT';

/// Abonnement : l'offre actuelle, les offres publiées par NTÊMO (prix TVA comprise, ce qu'elles
/// permettent) et le bouton « S'abonner ».
class AbonnementScreen extends StatefulWidget {
  /// Chargement des offres (remplacé dans les tests, sans serveur).
  final Future<(List<OffreAbonnement>, double)> Function()? charger;
  const AbonnementScreen({super.key, this.charger});

  @override
  State<AbonnementScreen> createState() => _AbonnementScreenState();
}

class _AbonnementScreenState extends State<AbonnementScreen> {
  List<OffreAbonnement>? _offres;
  double _tva = tauxTvaParDefaut;
  String? _erreur;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    try {
      final (offres, tva) = await (widget.charger ?? ClientService.instance.offresAbonnement)();
      if (mounted) {
        setState(() {
          _offres = offres;
          _tva = tva;
          _erreur = null;
        });
      }
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    }
  }

  void _sAbonner(OffreAbonnement o) => showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        builder: (c) {
          final palette = Theme.of(c).colorScheme;
          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(AppSpace.xl, 0, AppSpace.xl, AppSpace.xl),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const TuileIcone(icone: AppIcones.horloge, taille: 56),
                vGap(AppSpace.l),
                Text('Offre ${o.nom} : bientôt disponible',
                    textAlign: TextAlign.center, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: palette.onSurface)),
                vGap(AppSpace.s),
                Text(
                  'Vous pourrez bientôt payer votre abonnement depuis l’application, par MTN Mobile Money ou Airtel Money. '
                  'En attendant, votre offre actuelle reste active, sans rien à payer.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 14, color: palette.onSurfaceVariant, height: 1.45),
                ),
                vGap(AppSpace.xl),
                appButton('J’ai compris', onPressed: () => Navigator.of(c).pop()),
              ]),
            ),
          );
        },
      );

  @override
  Widget build(BuildContext context) {
    final offres = _offres;
    final actuelle = offres?.where((o) => o.code == offreActuelle).firstOrNull;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return AppScrollPage(
      title: 'Abonnement',
      onRefresh: _charger,
      children: [
        bloc(_CarteActuelle(offre: actuelle)),
        vGap(AppSpace.l),
        if (_erreur != null) ...[appErreur(_erreur), vGap(AppSpace.m), appButtonContour('Réessayer', onPressed: _charger)],
        if (offres == null && _erreur == null)
          const Padding(padding: EdgeInsets.all(AppSpace.xxl), child: Center(child: CircularProgressIndicator()))
        else if (offres != null) ...[
          bloc(sectionTitle('Les offres')),
          if (offres.isEmpty)
            bloc(const NoteInfo(icone: AppIcones.info, texte: 'Aucune offre n’est publiée pour l’instant.'))
          else
            for (final o in offres)
              bloc(Padding(
                padding: const EdgeInsets.only(bottom: AppSpace.m),
                child: _CarteOffre(
                  offre: o,
                  tva: _tva,
                  actuelle: o.code == offreActuelle,
                  onAbonner: () => _sAbonner(o),
                ),
              )),
          vGap(AppSpace.s),
          bloc(NoteInfo(
            icone: AppIcones.info,
            texte: 'Prix par mois, TVA de ${pourcentage((_tva * 1000).round() / 10)} comprise. Votre épargne reste sur votre compte, '
                'quelle que soit l’offre.',
          )),
        ],
      ],
    );
  }
}

/// L'offre dont le client profite aujourd'hui, sur une carte NTÊMO Fin.
class _CarteActuelle extends StatelessWidget {
  final OffreAbonnement? offre;
  const _CarteActuelle({required this.offre});

  @override
  Widget build(BuildContext context) {
    final o = offre;
    final avantages = o == null
        ? const <String>[]
        : [
            for (final (code, libelle, limite) in droitsAffiches)
              if (lireDroit(o, code, limite) case (true, final valeur)) valeur == null ? libelle : '$libelle : $valeur',
          ].take(3).toList();
    return CarteNtemo(
      couleurs: CarteNtemo.depuis(const Color(0xFF6A3FD0)),
      proportions: false,
      entete: const EnteteCarte(icone: AppIcones.verifie, texte: 'Mon abonnement'),
      child: Padding(
        padding: const EdgeInsets.only(top: AppSpace.l),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Offre actuelle', style: TextStyle(color: blanc85, fontSize: 12.5)),
          Text(o?.nom ?? 'Gratuit', style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -.4)),
          const Text('0 FCFA par mois', style: TextStyle(color: blanc85, fontSize: 13)),
          if (avantages.isNotEmpty) ...[
            vGap(AppSpace.m),
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final a in avantages)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .16), borderRadius: BorderRadius.circular(20)),
                  child: Text(a, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
                ),
            ]),
          ],
        ]),
      ),
    );
  }
}

/// Une offre : nom, prix TTC, ce qu'elle permet, et le bouton pour s'y abonner.
class _CarteOffre extends StatelessWidget {
  final OffreAbonnement offre;
  final double tva;
  final bool actuelle;
  final VoidCallback onAbonner;
  const _CarteOffre({required this.offre, required this.tva, required this.actuelle, required this.onAbonner});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final o = offre;
    const violet = Color(0xFF6A3FD0);
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(
        color: actuelle ? violet.withValues(alpha: .06) : palette.surfaceContainerLow,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: actuelle ? violet.withValues(alpha: .45) : Colors.transparent, width: 1.5),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(o.nom, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: palette.onSurface)),
              if (o.description.isNotEmpty) ...[
                vGap(2),
                Text(o.description, style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant, height: 1.4)),
              ],
            ]),
          ),
          const SizedBox(width: AppSpace.m),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(o.gratuite ? '0 FCFA' : fcfa(o.prixTtc(tva)), style: AppTexte.montant(18)),
            Text('par mois', style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
          ]),
        ]),
        vGap(AppSpace.m),
        Divider(height: 1, color: palette.outlineVariant.withValues(alpha: .6)),
        vGap(AppSpace.s),
        for (final (code, libelle, limite) in droitsAffiches)
          if (o.droits.containsKey(code))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Builder(builder: (context) {
                final (accorde, valeur) = lireDroit(o, code, limite);
                return Row(children: [
                  Icon(accorde ? AppIcones.coche : AppIcones.fermer, size: 16, color: accorde ? AppColors.green : palette.onSurfaceVariant),
                  const SizedBox(width: AppSpace.s),
                  Expanded(
                    child: Text(libelle,
                        style: TextStyle(fontSize: 13.5, color: accorde ? palette.onSurface : palette.onSurfaceVariant)),
                  ),
                  if (valeur != null) Text(valeur, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: palette.onSurface)),
                ]);
              }),
            ),
        vGap(AppSpace.m),
        if (actuelle)
          Row(children: [
            const Icon(AppIcones.succesPlein, size: 18, color: violet),
            const SizedBox(width: AppSpace.s),
            Expanded(child: Text('Votre offre actuelle', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: palette.onSurface))),
          ])
        else
          appButton('S’abonner à ${o.nom}', onPressed: onAbonner),
      ]),
    );
  }
}
