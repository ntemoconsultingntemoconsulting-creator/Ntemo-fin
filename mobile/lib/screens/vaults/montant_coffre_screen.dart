import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';
import 'coffre_carte.dart';
import '../../core/app_icones.dart';

/// Ajouter de l'argent à un coffre (depuis l'épargne) ou en retirer (vers l'épargne), en trois temps :
/// le montant, le récapitulatif, le résultat. Un retrait d'un coffre bloqué avant sa date est un
/// déblocage anticipé : délai et frais de l'établissement, annoncés avant de confirmer [RG-08].
class MontantCoffreScreen extends StatefulWidget {
  final String coffreId;
  final bool ajout;
  const MontantCoffreScreen({super.key, required this.coffreId, required this.ajout});
  @override
  State<MontantCoffreScreen> createState() => _MontantCoffreScreenState();
}

enum _Etape { saisie, recapitulatif, termine }

class _MontantCoffreScreenState extends State<MontantCoffreScreen> {
  final _montant = TextEditingController();
  var _etape = _Etape.saisie;
  int? _valeur;
  String? _reference;
  Map<String, dynamic>? _resultat;
  bool _occupe = false;
  String? _erreur;

  bool get _ajout => widget.ajout;

  @override
  void dispose() {
    _montant.dispose();
    super.dispose();
  }

  void _continuer(CompteClient c, CoffreClient k) {
    final m = montantSaisi(_montant.text);
    String? e;
    if (m == null || m < 100) {
      e = 'Saisissez un montant d’au moins 100 FCFA.';
    } else if (_ajout && m > c.solde) {
      e = 'Votre épargne disponible est de ${fcfa(c.solde)}.';
    } else if (!_ajout && m > k.solde) {
      e = 'Le coffre contient ${fcfa(k.solde)}.';
    } else if (!_ajout && k.retraitAnticipe && (c.conditionsCoffres ?? const ConditionsCoffres()).fraisAnticipe(m) >= m) {
      e = 'Montant trop faible : les frais de déblocage anticipé le dépassent.';
    }
    setState(() {
      _erreur = e;
      if (e != null) return;
      _valeur = m;
      // Nouvelle demande : nouvelle référence, gardée si l'on réessaie la confirmation.
      _reference = ClientService.instance.nouvelleReference();
      _etape = _Etape.recapitulatif;
    });
  }

  Future<void> _confirmer() async {
    // Retrait : code PIN demandé avant l'envoi [CPT-03].
    final preuve = _ajout ? null : await demanderPin(context, titre: 'Retrait de ${fcfa(_valeur!)}', detail: 'Saisissez votre code PIN pour confirmer.');
    if (!_ajout && preuve == null) return;
    if (!mounted) return;
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final service = ClientService.instance;
    final argent = ArgentPortee.of(context);
    try {
      if (_ajout) {
        await service.alimenterCoffre(reference: _reference!, coffreId: widget.coffreId, montant: _valeur!);
        _resultat = {'statut': 'REUSSIE'};
      } else {
        _resultat = await service.retirerCoffre(reference: _reference!, coffreId: widget.coffreId, montant: _valeur!, preuve: preuve!);
      }
      await argent.rafraichir();
      if (mounted) setState(() => _etape = _Etape.termine);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = ArgentPortee.of(context).compte;
    final k = c?.coffre(widget.coffreId);
    final titre = _ajout ? 'Ajouter au coffre' : 'Retirer du coffre';
    if (_etape == _Etape.termine) return _termine(titre);
    if (c == null || k == null) {
      return AppPage(title: titre, child: const EmptyState(icon: AppIcones.cadenas, title: 'Coffre introuvable', message: 'Il a peut-être été clôturé.'));
    }
    return _etape == _Etape.saisie ? _saisie(titre, c, k) : _recapitulatif(titre, c, k);
  }

  Widget _saisie(String titre, CompteClient c, CoffreClient k) {
    final cond = c.conditionsCoffres ?? const ConditionsCoffres();
    final maxi = _ajout ? c.solde : k.solde;
    return AppScrollPage(
      title: titre,
      bottom: appButton('Continuer', onPressed: () => _continuer(c, k)),
      children: [
        appCard(Row(children: [
          _ajout
              ? Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: AppColors.bleuClair, borderRadius: BorderRadius.circular(14)),
                  child: const Icon(AppIcones.portefeuille, color: AppColors.blue, size: 22),
                )
              : PastilleCoffre(categorie: k.categorie),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_ajout ? 'Épargne disponible' : 'Dans le coffre « ${k.nom} »', style: const TextStyle(color: AppColors.muted, fontSize: 12)),
              Text(fcfa(maxi), style: const TextStyle(color: AppColors.ink, fontSize: 22, fontWeight: FontWeight.w800)),
            ]),
          ),
        ])),
        sectionTitle(_ajout ? 'Montant à mettre de côté' : 'Montant à retirer'),
        appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Semantics(
            label: 'Montant en FCFA',
            child: TextField(
              key: const Key('champ-montant-coffre'),
              controller: _montant,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(9)],
              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: AppColors.navy),
              decoration: const InputDecoration(
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: EdgeInsets.symmetric(vertical: 4),
                hintText: '0',
                suffixText: 'FCFA',
              ),
            ),
          ),
          Wrap(spacing: 8, children: [
            for (final m in const [1000, 5000, 10000])
              if (m <= maxi) ActionChip(label: Text(fcfa(m)), onPressed: () => setState(() => _montant.text = '$m')),
            if (maxi >= 100) ActionChip(label: const Text('Tout'), onPressed: () => setState(() => _montant.text = '$maxi')),
          ]),
        ])),
        vGap(8),
        appErreur(_erreur),
        Text(
          _ajout
              ? 'L’argent passe de votre épargne au coffre, sans frais. Il reste détenu par votre établissement.'
              : k.retraitAnticipe
                  ? 'Ce coffre est bloqué jusqu’au ${jourLisible(k.dateCible!)}. Un retrait avant cette date est versé sur votre épargne '
                      'après ${cond.delaiJours} jour${cond.delaiJours > 1 ? 's' : ''}${cond.fraisPct > 0 ? ', avec ${pourcentage(cond.fraisPct)} de frais' : ', sans frais'}.'
                  : 'L’argent revient sur votre épargne tout de suite, sans frais.',
          style: const TextStyle(color: AppColors.muted, fontSize: 11),
        ),
      ],
    );
  }

  Widget _recapitulatif(String titre, CompteClient c, CoffreClient k) {
    final cond = c.conditionsCoffres ?? const ConditionsCoffres();
    final m = _valeur!;
    final anticipe = !_ajout && k.retraitAnticipe;
    final frais = anticipe ? cond.fraisAnticipe(m) : 0;
    final dispo = DateTime.now().add(Duration(days: cond.delaiJours));
    return AppScrollPage(
      title: titre,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Envoi…' : (anticipe ? 'Demander le déblocage' : 'Confirmer'), onPressed: _occupe ? null : _confirmer),
        TextButton(onPressed: _occupe ? null : () => setState(() => _etape = _Etape.saisie), child: const Text('Modifier le montant')),
      ]),
      children: [
        sectionTitle('Récapitulatif'),
        appCard(Column(children: [
          if (_ajout) ...[
            infoRow('Depuis', 'Votre épargne'),
            infoRow('Vers', 'Coffre « ${k.nom} »'),
            infoRow('Montant', fcfa(m), valueColor: AppColors.navy),
            infoRow('Frais', 'Gratuit'),
          ] else ...[
            infoRow('Retiré du coffre', fcfa(m)),
            infoRow(anticipe ? 'Frais de déblocage anticipé' : 'Frais', frais == 0 ? 'Gratuit' : fcfa(frais)),
            const Divider(color: AppColors.line),
            infoRow('Versé sur votre épargne', fcfa(m - frais), valueColor: AppColors.navy),
            infoRow('Disponible', anticipe && cond.delaiJours > 0 ? 'le ${jourLisible(dispo)}' : 'Tout de suite'),
          ],
        ])),
        if (anticipe) ...[
          vGap(12),
          appCard(
            Text(
              cond.delaiJours > 0
                  ? 'L’argent reste dans le coffre pendant ${cond.delaiJours} jour${cond.delaiJours > 1 ? 's' : ''}. '
                      'Jusque-là, vous pouvez annuler gratuitement depuis la page du coffre.'
                  : 'Le déblocage est immédiat.',
              style: const TextStyle(fontSize: 12),
            ),
            color: AppColors.bleuClair,
          ),
        ],
      ],
    );
  }

  Widget _termine(String titre) {
    final r = _resultat ?? const {};
    final enDelai = r['statut'] == 'EN_DELAI';
    final dispo = DateTime.tryParse(r['disponible_le'] as String? ?? '')?.toLocal();
    final net = (r['net'] as num?)?.toInt() ?? _valeur!;
    final (icone, titreResultat, texte) = _ajout
        ? (AppIcones.succesPlein, 'Argent mis de côté', '${fcfa(_valeur!)} sont dans votre coffre.')
        : enDelai
            ? (AppIcones.enAttente, 'Déblocage demandé',
                '${fcfa(net)} seront versés sur votre épargne le ${dispo == null ? '' : jourLisible(dispo)}. Vous pouvez annuler d’ici là.')
            : (AppIcones.succesPlein, 'Retrait effectué', '${fcfa(net)} sont revenus sur votre épargne.');
    final couleur = enDelai ? AppColors.blue : vertReussite;
    return AppScrollPage(
      title: titre,
      bottom: appButton('Terminé', onPressed: () => Navigator.of(context).pop()),
      children: [
        vGap(12),
        appCard(Column(children: [
          Icon(icone, size: 44, color: couleur),
          vGap(10),
          Text(titreResultat, textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: couleur)),
          vGap(6),
          Text(texte, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13)),
        ])),
      ],
    );
  }
}
