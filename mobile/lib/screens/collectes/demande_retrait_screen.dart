import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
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
      title: 'Demander un retrait',
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Envoi…' : 'Envoyer au validateur', onPressed: _occupe ? null : _demander),
      ]),
      children: [
        appCard(Column(children: [
          infoRow('Disponible dans la collecte', fcfa(_c.solde ?? 0)),
          infoRow('Retrait maximum', fcfa(_maximum)),
          infoRow('Commission de l’établissement', pourcentage(_c.tauxCommission.toDouble())),
        ])),
        vGap(14),
        ExcludeSemantics(child: appLabel('Montant versé sur votre épargne')),
        Semantics(
          label: 'Montant versé sur votre épargne, en FCFA',
          child: TextField(
            controller: _montant,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
            decoration: appInputDecoration('Ex. : 100000').copyWith(suffixText: 'FCFA'),
            onChanged: (_) => setState(() => _reference = null),
          ),
        ),
        if (commission != null) ...[
          vGap(6),
          Text('Prélevé sur la collecte : ${fcfa(m! + commission)} (dont ${fcfa(commission)} de commission).',
              style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        ],
        vGap(12),
        appTextField('Motif', controller: _motif, hint: 'Ex. : Location de la salle', maxLength: 120, capitalization: TextCapitalization.sentences),
        appCard(Text(
          '${_c.validateur} doit approuver ce retrait. Pour un gros montant, l’établissement l’approuve aussi. '
          'L’argent arrive ensuite sur votre épargne.',
          style: const TextStyle(fontSize: 12, color: AppColors.muted),
        ), color: AppColors.bleuClair),
      ],
    );
  }
}
