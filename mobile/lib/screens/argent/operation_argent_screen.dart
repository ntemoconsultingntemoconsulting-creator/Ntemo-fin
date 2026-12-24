import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/session.dart';
import '../identity/identity_screen.dart';
import '../security/clavier_pin.dart';
import '../../core/app_icones.dart';

/// Dépôt ou retrait mobile money, en trois temps :
/// 1. le montant ; 2. le récapitulatif (frais, montant crédité ou débité) ; 3. la validation sur le
/// téléphone (code secret de l'opérateur), suivie jusqu'à la confirmation. L'argent part de, ou
/// arrive sur, le numéro vérifié du client : il n'y a pas d'autre choix possible.
class OperationArgentScreen extends StatefulWidget {
  final bool depot;
  const OperationArgentScreen({super.key, required this.depot});
  @override
  State<OperationArgentScreen> createState() => _OperationArgentScreenState();
}

enum _Etape { saisie, recapitulatif, envoye }

class _OperationArgentScreenState extends State<OperationArgentScreen> {
  final _montant = TextEditingController();
  var _etape = _Etape.saisie;
  ApercuArgent? _apercu;
  int? _valeur;
  String? _reference;
  String? _operationId;
  bool _enValidation = false;
  bool _occupe = false;
  String? _erreur;

  bool get _depot => widget.depot;

  @override
  void dispose() {
    _montant.dispose();
    super.dispose();
  }

  Future<void> _continuer() async {
    final m = montantSaisi(_montant.text);
    if (m == null || m < 100) {
      setState(() => _erreur = 'Saisissez un montant d’au moins 100 FCFA.');
      return;
    }
    final c = ArgentPortee.of(context).compte;
    if (!_depot && c != null && m > c.solde) {
      setState(() => _erreur = 'Solde insuffisant : vous avez ${fcfa(c.solde)} disponibles.');
      return;
    }
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      final a = await ClientService.instance.apercu(depot: _depot, montant: m);
      if (!_depot && c != null && a.debit != null && a.debit! > c.solde) {
        throw ErreurApp('Solde insuffisant : avec les frais (${fcfa(a.frais)}), il faut ${fcfa(a.debit!)}.');
      }
      setState(() {
        _apercu = a;
        _valeur = m;
        // Nouvelle demande : nouvelle référence. Elle est gardée si l'on réessaie la confirmation.
        _reference = ClientService.instance.nouvelleReference();
        _etape = _Etape.recapitulatif;
      });
    } on ErreurApp catch (e) {
      setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _confirmer() async {
    // Retrait : code PIN demandé avant l'envoi [CPT-03].
    final preuve = _depot ? null : await demanderPin(context, titre: 'Retrait de ${fcfa(_valeur!)}', detail: 'Saisissez votre code PIN pour confirmer.');
    if (!_depot && preuve == null) return;
    if (!mounted) return;
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final service = ClientService.instance;
    final argent = ArgentPortee.of(context);
    try {
      final r = _depot
          ? await service.deposer(reference: _reference!, montant: _valeur!)
          : await service.retirer(reference: _reference!, montant: _valeur!, preuve: preuve!);
      setState(() {
        _operationId = r['operation_id'] as String?;
        _enValidation = r['statut'] == 'EN_VALIDATION';
        _etape = _Etape.envoye;
      });
      await argent.rafraichir();
    } on ErreurApp catch (e) {
      setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _simuler(bool succes) async {
    setState(() => _occupe = true);
    try {
      await ClientService.instance.simulerOperateur(_operationId!, succes: succes);
      if (mounted) await ArgentPortee.of(context).rafraichir();
    } on ErreurApp catch (e) {
      setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    final titre = _depot ? 'Déposer' : 'Retirer';

    if (session.fiche.niveauKyc < 2 || (c != null && !c.ouvert)) {
      return AppScrollPage(title: titre, children: [
        appCard(const EmptyState(
          icon: AppIcones.identite,
          title: 'Compte pas encore ouvert',
          message: 'Votre compte d’épargne sera ouvert dès que votre établissement aura vérifié votre identité.',
        )),
        vGap(12),
        appButton('Vérifier mon identité',
            onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => const IdentityScreen()))),
      ]);
    }
    if (c == null) {
      return AppPage(
        title: titre,
        child: Center(
          child: argent.erreur == null
              ? const CircularProgressIndicator()
              : Padding(padding: const EdgeInsets.all(16), child: appErreur(argent.erreur)),
        ),
      );
    }
    if (!c.mobileMoneyOuvert) {
      return AppScrollPage(title: titre, children: [
        appCard(EmptyState(
          icon: AppIcones.horloge,
          title: c.operateur == null ? 'Mobile money indisponible' : 'Bientôt disponible',
          message: c.operateur == null
              ? 'Votre numéro n’est pas un numéro MTN ou Airtel du Congo.'
              : 'Les dépôts et retraits mobile money ouvrent bientôt. En attendant, vous pouvez déposer en espèces à votre agence.',
        )),
      ]);
    }

    return switch (_etape) {
      _Etape.saisie => _saisie(titre, c),
      _Etape.recapitulatif => _recapitulatif(titre),
      _Etape.envoye => _suivi(titre, c),
    };
  }

  Widget _saisie(String titre, CompteClient c) => AppScrollPage(
        title: titre,
        bottom: appButton(_occupe ? 'Calcul des frais…' : 'Continuer', onPressed: _occupe ? null : _continuer),
        children: [
          if (!_depot)
            appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Disponible', style: TextStyle(color: AppColors.muted, fontSize: 11)),
              Text(fcfa(c.solde), style: const TextStyle(color: AppColors.navy, fontSize: 24, fontWeight: FontWeight.w800)),
            ])),
          sectionTitle(_depot ? 'Montant à déposer' : 'Montant à retirer'),
          appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Semantics(
              label: 'Montant en FCFA',
              child: TextField(
                key: const Key('champ-montant'),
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
              for (final m in const [1000, 5000, 10000, 25000])
                ActionChip(label: Text(fcfa(m)), onPressed: () => setState(() => _montant.text = '$m')),
            ]),
          ])),
          // Juste sous le montant : le message reste visible sans défiler.
          if (_erreur != null) ...[vGap(10), appErreur(_erreur)],
          sectionTitle(_depot ? 'Depuis' : 'Vers'),
          appCard(appItemTile(
            AppIcones.telephone,
            libellesOperateur[c.operateur] ?? c.operateur!,
            '${SessionClient.of(context).fiche.telephone} · votre numéro confirmé par votre établissement',
          )),
          vGap(8),
          Text(
            _depot
                ? 'L’argent arrive sur votre compte d’épargne, détenu par votre établissement.'
                : 'Vous recevez l’argent sur votre numéro mobile money. Au-delà d’un certain montant, votre établissement valide le retrait.',
            style: const TextStyle(color: AppColors.muted, fontSize: 12),
          ),
        ],
      );

  Widget _recapitulatif(String titre) {
    final a = _apercu!;
    return AppScrollPage(
      title: titre,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appButton(_occupe ? 'Envoi…' : (a.doubleValidation ? 'Demander le retrait' : 'Confirmer'), onPressed: _occupe ? null : _confirmer),
        TextButton(
          onPressed: _occupe ? null : () => setState(() => _etape = _Etape.saisie),
          child: const Text('Modifier le montant'),
        ),
      ]),
      children: [
        sectionTitle('Récapitulatif'),
        appCard(Column(children: [
          infoRow(_depot ? 'Vous déposez' : 'Vous recevez', fcfa(_valeur!)),
          infoRow('Frais', a.frais == 0 ? 'Gratuit' : fcfa(a.frais)),
          const Divider(color: AppColors.line),
          if (_depot) infoRow('Crédité sur votre épargne', fcfa(a.credit ?? _valeur!), valueColor: AppColors.navy),
          if (!_depot) infoRow('Débité de votre épargne', fcfa(a.debit ?? _valeur!), valueColor: AppColors.navy),
          infoRow(_depot ? 'Depuis' : 'Vers', '${libellesOperateur[a.operateur] ?? a.operateur} · ${a.numero}'),
        ])),
        vGap(12),
        if (a.doubleValidation)
          appCard(
            Text(
              'Ce retrait dépasse ${fcfa(a.seuil ?? 0)} : il sera envoyé à votre établissement, où deux personnes le valideront '
              '(48 h au plus). Vous serez payé ensuite sur votre numéro.',
              style: const TextStyle(fontSize: 12),
            ),
            color: const Color(0xFFEAF0F8),
          )
        else
          Text(
            'Après confirmation, ${libellesOperateur[a.operateur]} vous demandera de valider sur votre téléphone avec votre code secret.',
            style: const TextStyle(color: AppColors.muted, fontSize: 11),
          ),
        vGap(12),
        appErreur(_erreur),
      ],
    );
  }

  Widget _suivi(String titre, CompteClient c) {
    final op = _operationId == null ? null : c.operation(_operationId!);
    final enCours = op == null ? !_enValidation : op.enCours;
    final reussi = op != null && op.statut == 'REUSSIE';
    final (icone, couleur, texteTitre, texte) = _enValidation
        ? (AppIcones.enAttente, AppColors.blue, 'Retrait envoyé à votre établissement',
            'Deux personnes de votre établissement vont le valider. Vous serez payé ensuite sur votre numéro ; suivez-le dans l’historique.')
        : reussi
            ? (AppIcones.succesPlein, const Color(0xFF14743F), _depot ? 'Dépôt reçu' : 'Retrait payé',
                _depot ? '${fcfa(op.effet)} ont été crédités sur votre épargne.' : '${fcfa(op.montant)} ont été envoyés sur votre numéro.')
            : (op?.echouee ?? false)
                ? (AppIcones.annule, const Color(0xFFB3261E), _depot ? 'Dépôt non abouti' : 'Retrait non abouti',
                    '${op!.motif ?? 'L’opérateur a refusé l’opération.'}${_depot ? '' : ' Le montant vous a été restitué.'}')
                : (AppIcones.telephone, AppColors.blue, 'Validez sur votre téléphone',
                    '${libellesOperateur[_apercu?.operateur] ?? 'Votre opérateur'} vous demande de confirmer le ${_depot ? 'paiement' : 'retrait'} de '
                        '${fcfa(_valeur!)} avec votre code secret. Cet écran se met à jour tout seul.');
    return AppScrollPage(
      title: titre,
      bottom: enCours && !_enValidation ? null : appButton('Terminé', onPressed: () => Navigator.of(context).pop()),
      children: [
        vGap(12),
        appCard(Column(children: [
          Icon(icone, size: 44, color: couleur),
          vGap(10),
          Text(texteTitre, textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: couleur)),
          vGap(6),
          Text(texte, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13)),
          if (enCours && !_enValidation) ...[
            vGap(14),
            const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)),
          ],
        ])),
        if (enCours && !_enValidation && c.mobileMoney == 'SIMULATEUR' && _operationId != null) ...[
          vGap(16),
          appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            appPill('MODE TEST · SIMULATEUR D’OPÉRATEUR', color: const Color(0xFFB26A00)),
            vGap(8),
            const Text('Sur un vrai téléphone, le client tape son code secret. Ici, choisissez la réponse de l’opérateur :',
                style: TextStyle(fontSize: 12)),
            vGap(8),
            Row(children: [
              Expanded(child: OutlinedButton(onPressed: _occupe ? null : () => _simuler(false), child: const Text('Refuser'))),
              const SizedBox(width: 10),
              Expanded(child: FilledButton(onPressed: _occupe ? null : () => _simuler(true), child: const Text('Valider'))),
            ]),
          ])),
        ],
        vGap(12),
        appErreur(_erreur),
      ],
    );
  }
}
