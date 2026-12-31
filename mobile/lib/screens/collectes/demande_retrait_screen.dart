import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/app_icones.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../models/collecte.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';

/// Le trésorier demande un retrait vers son épargne [COT-04, RG-07]. Le validateur devra l'approuver ;
/// au-delà du seuil de l'établissement, l'établissement aussi. Renvoie la collecte à jour.
class DemandeRetraitScreen extends StatefulWidget {
  final Collecte collecte;
  const DemandeRetraitScreen({super.key, required this.collecte});
  @override
  State<DemandeRetraitScreen> createState() => _DemandeRetraitScreenState();
}

class _DemandeRetraitScreenState extends State<DemandeRetraitScreen> {
  final _montant = TextEditingController();
  final _motif = TextEditingController();
  bool _occupe = false;
  String? _erreur;
  String? _reference;
  // Montant pour lequel [_reference] a été tirée : un autre montant, une autre demande.
  int? _montantReference;

  @override
  void initState() {
    super.initState();
    // La commission affichée suit la saisie.
    _montant.addListener(_surSaisie);
  }

  void _surSaisie() => setState(() {});

  @override
  void dispose() {
    _montant.dispose();
    _motif.dispose();
    super.dispose();
  }

  Collecte get _c => widget.collecte;

  /// Le plus grand montant net possible : solde moins la commission.
  int get _maximum {
    final solde = _c.solde ?? 0;
    var m = (solde * 100 / (100 + _c.tauxCommission)).floor();
    while (m > 0 && m + commissionRetrait(m, _c.tauxCommission) > solde) {
      m--;
    }
    return m;
  }

  Future<void> _demander() async {
    final m = montantSaisi(_montant.text);
    if (m == null || m < 100) return setState(() => _erreur = 'Montant : 100 FCFA au moins.');
    if (m > _maximum) return setState(() => _erreur = 'Au plus ${fcfa(_maximum)} (le solde couvre aussi la commission).');
    if (_motif.text.trim().length < 3) return setState(() => _erreur = 'Indiquez le motif du retrait.');
    setState(() => _erreur = null);
    final preuve = await demanderPin(context, titre: 'Retrait de ${fcfa(m)}', detail: 'Saisissez votre code PIN pour envoyer la demande au validateur.');
    if (preuve == null || !mounted) return;
    setState(() => _occupe = true);
    if (_montantReference != m) _reference = null;
    _montantReference = m;
    _reference ??= ClientService.instance.nouvelleReference();
    final nav = Navigator.of(context);
    try {
      final c = await ClientService.instance.demanderRetraitCollecte(
        collecteId: _c.id,
        reference: _reference!,
        montant: m,
        motif: _motif.text.trim(),
        preuve: preuve,
      );
      nav.pop(c);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = montantSaisi(_montant.text);
    final commission = m == null ? null : commissionRetrait(m, _c.tauxCommission);
    return AppScrollPage(
      title: context.tr('Demander un retrait', "Request a withdrawal"),
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Envoi…' : 'Envoyer au validateur', onPressed: _occupe ? null : _demander),
      ]),
      children: [
        CarteRecapitulatif(lignes: [
          ligneRecap('Disponible dans la collecte', fcfa(_c.solde ?? 0)),
          ligneRecap('Commission de l’établissement', pourcentage(_c.tauxCommission.toDouble())),
          ligneRecap('Retrait maximum', fcfa(_maximum), total: true),
        ]),
        vGap(AppSpace.l),
        SaisieMontant(
          controller: _montant,
          libelle: context.tr('Montant versé sur votre épargne', "Amount paid into your savings"),
          semantique: 'Montant versé sur votre épargne, en FCFA',
          montants: const [10000, 25000, 50000, 100000],
          maxi: _maximum,
        ),
        if (commission != null) ...[
          vGap(AppSpace.s),
          NoteInfo(
            icone: AppIcones.info,
            texte: 'Prélevé sur la collecte : ${fcfa(m! + commission)} (dont ${fcfa(commission)} de commission).',
          ),
        ],
        vGap(AppSpace.l),
        appTextField('Motif', controller: _motif, hint: 'Ex. : Location de la salle', maxLength: 120, capitalization: TextCapitalization.sentences),
        EncadreInfo(
          icone: AppIcones.inscription,
          texte: '${_c.validateur} doit approuver ce retrait. Pour un gros montant, l’établissement l’approuve aussi. '
              'L’argent arrive ensuite sur votre épargne.',
        ),
      ],
    );
  }
}
