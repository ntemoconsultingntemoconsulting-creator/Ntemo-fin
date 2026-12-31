import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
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
    final titre = _depot ? context.tr('Déposer', "Deposit") : context.tr('Retirer', "Withdraw");

    if (session.fiche.niveauKyc < 2 || (c != null && !c.ouvert)) {
      return AppScrollPage(title: titre, children: [
        appCard(EmptyState(
          icon: AppIcones.identite,
          title: context.tr('Compte pas encore ouvert', "Account not open yet"),
          message: context.tr('Votre compte d’épargne sera ouvert dès que votre établissement aura vérifié votre identité.', "Your savings account will open once your institution verifies your identity."),
        )),
        vGap(12),
        appButton(context.tr('Vérifier mon identité', "Verify my identity"),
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
          title: c.operateur == null ? 'Mobile money indisponible' : context.tr('Bientôt disponible', "Coming soon"),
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

  Widget _saisie(String titre, CompteClient c) {
    final numero = SessionClient.of(context).fiche.telephone;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return AppScrollPage(
      title: titre,
      bottom: appButton(_occupe ? 'Calcul des frais…' : 'Continuer', onPressed: _occupe ? null : _continuer),
      children: [
        if (!_depot)
          bloc(Center(
            child: Container(
              margin: const EdgeInsets.only(bottom: AppSpace.m),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
              decoration: BoxDecoration(color: AppColors.bleuClair, borderRadius: BorderRadius.circular(20)),
              child: Text.rich(
                TextSpan(children: [
                  const TextSpan(text: 'Disponible : '),
                  TextSpan(text: fcfa(c.solde), style: const TextStyle(fontWeight: FontWeight.w800, fontFeatures: [FontFeature.tabularFigures()])),
                ]),
                style: const TextStyle(fontSize: 13, color: AppColors.navy),
              ),
            ),
          )),
        bloc(SaisieMontant(
          controller: _montant,
          champ: const Key('champ-montant'),
          libelle: _depot ? 'Montant à déposer' : 'Montant à retirer',
          montants: const [5000, 10000, 20000, 50000],
        )),
        // Juste sous le montant : le message reste visible sans défiler.
        if (_erreur != null) ...[vGap(AppSpace.m), appErreur(_erreur)],
        bloc(sectionTitle(_depot ? 'Depuis' : 'Vers')),
        bloc(CarteOperateur(operateur: c.operateur, numero: numero, detail: 'votre numéro confirmé')),
        vGap(AppSpace.l),
        bloc(NoteInfo(
          icone: _depot ? AppIcones.info : AppIcones.cadenas,
          texte: _depot
              ? 'L’argent arrive sur votre compte d’épargne, détenu par votre établissement. Dépôt en espèces : à votre agence.'
              : 'Vous recevez l’argent sur votre numéro mobile money. Votre code PIN vous sera demandé ; au-delà d’un certain montant, votre établissement valide le retrait.',
        )),
      ],
    );
  }

  Widget _recapitulatif(String titre) {
    final a = _apercu!;
    final operateur = '${libellesOperateur[a.operateur] ?? a.operateur} · ${a.numero}';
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
        Apparition(
          child: Column(children: [
            vGap(AppSpace.s),
            Text(_depot ? 'Vous déposez' : 'Vous recevez', style: const TextStyle(fontSize: 13, color: AppColors.muted)),
            vGap(AppSpace.xs),
            Text(fcfa(_valeur!), style: AppTexte.montant(36)),
            vGap(AppSpace.xl),
          ]),
        ),
        Apparition(
          rang: 1,
          child: CarteRecapitulatif(lignes: [
            ligneRecap('Frais', a.frais == 0 ? 'Gratuit' : fcfa(a.frais)),
            ligneRecap(_depot ? 'Depuis' : 'Vers', operateur),
            if (_depot) ligneRecap('Crédité sur votre épargne', fcfa(a.credit ?? _valeur!), total: true),
            if (!_depot) ligneRecap('Débité de votre épargne', fcfa(a.debit ?? _valeur!), total: true),
          ]),
        ),
        vGap(AppSpace.l),
        Apparition(
          rang: 2,
          child: a.doubleValidation
              ? EncadreInfo(
                  icone: AppIcones.etablissement,
                  texte: 'Ce retrait dépasse ${fcfa(a.seuil ?? 0)} : il sera envoyé à votre établissement, où deux personnes le valideront '
                      '(48 h au plus). Vous serez payé ensuite sur votre numéro.',
                )
              : NoteInfo(
                  icone: AppIcones.telephone,
                  texte: 'Après confirmation, ${libellesOperateur[a.operateur]} vous demandera de valider sur votre téléphone avec votre code secret.',
                ),
        ),
        vGap(AppSpace.m),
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
            ? (AppIcones.succesPlein, AppColors.green, _depot ? 'Dépôt reçu' : 'Retrait payé',
                _depot ? '${fcfa(op.effet)} ont été crédités sur votre épargne.' : '${fcfa(op.montant)} ont été envoyés sur votre numéro.')
            : (op?.echouee ?? false)
                ? (AppIcones.annule, AppColors.rouge, _depot ? 'Dépôt non abouti' : 'Retrait non abouti',
                    '${op!.motif ?? 'L’opérateur a refusé l’opération.'}${_depot ? '' : ' Le montant vous a été restitué.'}')
                : (AppIcones.telephone, AppColors.blue, 'Validez sur votre téléphone',
                    '${libellesOperateur[_apercu?.operateur] ?? 'Votre opérateur'} vous demande de confirmer le ${_depot ? 'paiement' : 'retrait'} de '
                        '${fcfa(_valeur!)} avec votre code secret. Cet écran se met à jour tout seul.');
    final attente = enCours && !_enValidation;
    return AppScrollPage(
      title: titre,
      bottom: attente ? null : appButton('Terminé', onPressed: () => Navigator.of(context).pop()),
      children: [
        vGap(AppSpace.xl),
        // Changement d'état (en attente → reçu, refusé) : l'icône et le texte se remplacent en fondu.
        AnimatedSwitcher(
          duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.moyen,
          child: Column(
            key: ValueKey(texteTitre),
            children: [
              Container(
                width: 88,
                height: 88,
                decoration: BoxDecoration(color: couleur.withValues(alpha: .1), shape: BoxShape.circle),
                child: Icon(icone, size: 42, color: couleur),
              ),
              vGap(AppSpace.l),
              Text(texteTitre, textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.ink, letterSpacing: -.3)),
              vGap(AppSpace.s),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpace.l),
                child: Text(texte, textAlign: TextAlign.center, style: const TextStyle(fontSize: 14, color: AppColors.muted, height: 1.45)),
              ),
              if (attente) ...[
                vGap(AppSpace.l),
                const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)),
              ],
            ],
          ),
        ),
        vGap(AppSpace.xl),
        CarteRecapitulatif(lignes: [
          ligneRecap('Montant', fcfa(_valeur!)),
          if (_apercu != null) ligneRecap(_depot ? 'Depuis' : 'Vers', '${libellesOperateur[_apercu!.operateur] ?? _apercu!.operateur} · ${_apercu!.numero}'),
        ]),
        if (attente && c.mobileMoney == 'SIMULATEUR' && _operationId != null) ...[
          vGap(AppSpace.l),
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
        vGap(AppSpace.m),
        appErreur(_erreur),
      ],
    );
  }
}
