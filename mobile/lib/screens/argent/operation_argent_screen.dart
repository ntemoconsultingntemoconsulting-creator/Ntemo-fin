import '../../core/widgets/hors_ligne_widgets.dart';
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
  /// Tests : remplace le serveur (aperçu, envoi, simulateur).
  @visibleForTesting
  static ClientService? serviceDeTest;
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
  ClientService get _service => OperationArgentScreen.serviceDeTest ?? ClientService.instance;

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
      final a = await _service.apercu(depot: _depot, montant: m);
      if (!_depot && c != null && a.debit != null && a.debit! > c.solde) {
        throw ErreurApp('Solde insuffisant : avec les frais (${fcfa(a.frais)}), il faut ${fcfa(a.debit!)}.');
      }
      setState(() {
        _apercu = a;
        _valeur = m;
        // Nouvelle demande : nouvelle référence. Elle est gardée si l'on réessaie la confirmation.
        _reference = _service.nouvelleReference();
        _etape = _Etape.recapitulatif;
      });
    } on ErreurApp catch (e) {
      setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _confirmer() async {
    if (_depot && await operationImpossibleHorsLigne(context)) return;
    if (!mounted) return;
    // Retrait : code PIN demandé avant l'envoi [CPT-03].
    final preuve = _depot ? null : await demanderPin(context, titre: 'Retrait de ${fcfa(_valeur!)}', detail: 'Saisissez votre code PIN pour confirmer.');
    if (!_depot && preuve == null) return;
    if (!mounted) return;
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final service = _service;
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
      await _service.simulerOperateur(_operationId!, succes: succes);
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
        _MobileMoneyFerme(depot: _depot, operateur: c.operateur, numero: session.fiche.telephone),
      ]);
    }

    return switch (_etape) {
      _Etape.saisie => _saisie(titre, c),
      _Etape.recapitulatif => _recapitulatif(titre),
      _Etape.envoye => _suivi(titre, c),
    };
  }

  Widget _saisie(String titre, CompteClient c) {
    final fiche = SessionClient.of(context).fiche;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return AppScrollPage(
      title: titre,
      // Le message d'erreur reste juste au-dessus du bouton : visible sans défiler.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Calcul des frais…' : 'Continuer', onPressed: _occupe ? null : _continuer),
      ]),
      children: [
        bloc(_Etapes(depot: _depot, etape: 0)),
        vGap(AppSpace.l),
        bloc(_Trajet(depot: _depot, operateur: c.operateur, numero: fiche.telephone, compte: fiche.numeroCompte ?? c.numero, solde: c.solde)),
        vGap(AppSpace.l),
        bloc(SaisieMontant(
          controller: _montant,
          champ: const Key('champ-montant'),
          libelle: _depot ? 'Montant à déposer' : 'Montant à retirer',
          montants: const [5000, 10000, 20000, 50000],
        )),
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
    final fiche = SessionClient.of(context).fiche;
    final teinte = _depot ? AppColors.green : AppColors.blue;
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
        Apparition(child: _Etapes(depot: _depot, etape: 1)),
        Apparition(
          rang: 1,
          child: Column(children: [
            vGap(AppSpace.xl),
            Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(color: teinte.withValues(alpha: .12), shape: BoxShape.circle),
              child: Icon(_depot ? AppIcones.depot : AppIcones.retrait, color: teinte, size: 26),
            ),
            vGap(AppSpace.m),
            Text(_depot ? 'Vous déposez' : 'Vous recevez', style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant)),
            vGap(AppSpace.xs),
            FittedBox(fit: BoxFit.scaleDown, child: Text(fcfa(_valeur!), style: AppTexte.montant(36))),
            vGap(AppSpace.xl),
          ]),
        ),
        Apparition(rang: 2, child: _Trajet(depot: _depot, operateur: a.operateur, numero: a.numero, compte: fiche.numeroCompte)),
        vGap(AppSpace.l),
        Apparition(
          rang: 3,
          child: CarteRecapitulatif(lignes: [
            ligneRecap('Montant', fcfa(_valeur!)),
            ligneRecap('Frais', a.frais == 0 ? 'Gratuit' : fcfa(a.frais)),
            if (_depot) ligneRecap('Crédité sur votre épargne', fcfa(a.credit ?? _valeur!), total: true),
            if (!_depot) ligneRecap('Débité de votre épargne', fcfa(a.debit ?? _valeur!), total: true),
          ]),
        ),
        vGap(AppSpace.l),
        Apparition(
          rang: 4,
          child: a.doubleValidation
              ? EncadreInfo(
                  icone: AppIcones.etablissement,
                  texte: 'Ce retrait dépasse ${fcfa(a.seuil ?? 0)} : il sera envoyé à votre établissement, où deux personnes le valideront '
                      '(48 h au plus). Vous serez payé ensuite sur votre numéro.',
                )
              : NoteInfo(
                  icone: AppIcones.telephone,
                  texte: _depot
                      ? 'Après confirmation, ${libellesOperateur[a.operateur]} vous demandera de valider sur votre téléphone avec votre code secret.'
                      : 'Après confirmation, ${libellesOperateur[a.operateur]} verse l’argent sur votre numéro. Si le versement n’aboutit pas, le montant revient sur votre épargne.',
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
                : _depot
                    ? (AppIcones.telephone, AppColors.blue, 'Validez sur votre téléphone',
                        '${libellesOperateur[_apercu?.operateur] ?? 'Votre opérateur'} vous demande de confirmer le paiement de '
                            '${fcfa(_valeur!)} avec votre code secret. Cet écran se met à jour tout seul.')
                    : (AppIcones.enAttente, AppColors.blue, 'Retrait en cours',
                        '${libellesOperateur[_apercu?.operateur] ?? 'Votre opérateur'} verse ${fcfa(_valeur!)} sur votre numéro. '
                            'Cet écran se met à jour tout seul.');
    final attente = enCours && !_enValidation;
    return AppScrollPage(
      title: titre,
      bottom: attente ? null : appButton('Terminé', onPressed: () => Navigator.of(context).pop()),
      children: [
        _Etapes(depot: _depot, etape: 2, termine: !attente),
        vGap(AppSpace.xl),
        // Changement d'état (en attente → reçu, refusé) : l'icône et le texte se remplacent en fondu.
        AnimatedSwitcher(
          duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.moyen,
          child: Column(
            key: ValueKey(texteTitre),
            children: [
              PastilleResultat(icone: icone, couleur: couleur),
              vGap(AppSpace.l),
              Text(texteTitre, textAlign: TextAlign.center, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface, letterSpacing: -.3)),
              vGap(AppSpace.s),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpace.l),
                child: Text(texte, textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.45)),
              ),
            ],
          ),
        ),
        if (!_enValidation) ...[
          vGap(AppSpace.xl),
          _Avancement(
            depot: _depot,
            operateur: libellesOperateur[_apercu?.operateur] ?? 'votre opérateur',
            etat: reussi ? 2 : (op?.echouee ?? false) ? -1 : 1,
          ),
        ],
        if (attente && _depot) ...[
          vGap(AppSpace.m),
          _RienNeSAffiche(numero: _apercu?.numero ?? ''),
        ],
        vGap(AppSpace.l),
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

/// Les trois temps de l'opération : montant, vérification, validation. L'étape en cours est
/// pleine, celles d'avant cochées.
class _Etapes extends StatelessWidget {
  final bool depot;
  final int etape;
  final bool termine;
  const _Etapes({required this.depot, required this.etape, this.termine = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final teinte = depot ? AppColors.green : AppColors.blue;
    const libelles = ['Montant', 'Vérification', 'Validation'];
    return Semantics(
      label: 'Étape ${etape + 1} sur 3 : ${libelles[etape]}',
      excludeSemantics: true,
      child: Row(children: [
        for (var i = 0; i < 3; i++) ...[
          if (i > 0) const SizedBox(width: 6),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              AnimatedContainer(
                duration: Mouvement.moyen,
                height: 5,
                decoration: BoxDecoration(
                  color: i < etape || (i == etape && termine) ? teinte : i == etape ? teinte.withValues(alpha: .55) : palette.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(3),
                ),
              ),
              const SizedBox(height: 6),
              Row(children: [
                if (i < etape || (i == etape && termine)) ...[Icon(AppIcones.coche, size: 12, color: teinte), const SizedBox(width: 3)],
                Flexible(
                  child: Text(
                    libelles[i],
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 11.5, fontWeight: i == etape ? FontWeight.w800 : FontWeight.w500, color: i <= etape ? palette.onSurface : palette.onSurfaceVariant),
                  ),
                ),
              ]),
            ]),
          ),
        ],
      ]),
    );
  }
}

/// D'où vient l'argent et où il va : le numéro mobile money confirmé et le compte d'épargne,
/// reliés par une flèche. Il n'y a pas d'autre choix possible.
class _Trajet extends StatelessWidget {
  final bool depot;
  final String? operateur;
  final String numero;
  final String? compte;
  /// Solde de l'épargne, rappelé sous le trajet (écran du montant).
  final int? solde;
  const _Trajet({required this.depot, required this.operateur, required this.numero, required this.compte, this.solde});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final (fond, texte, sigle) = couleursOperateur(operateur);
    final nomOperateur = libellesOperateur[operateur] ?? operateur ?? 'Mobile money';
    Widget noeud(Widget pastille, String titre, String detail, String role) => Expanded(
          child: Column(children: [
            Text(role, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .5, color: palette.onSurfaceVariant)),
            vGap(AppSpace.s),
            pastille,
            vGap(AppSpace.s),
            Text(titre, textAlign: TextAlign.center, maxLines: 2, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: palette.onSurface)),
            vGap(2),
            Text(detail, textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
          ]),
        );
    final mobile = noeud(
      Container(
        width: 48,
        height: 48,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: fond, shape: BoxShape.circle),
        child: Text(sigle, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: texte)),
      ),
      nomOperateur,
      numero.isEmpty ? 'votre numéro confirmé' : numero,
      depot ? 'DEPUIS' : 'VERS',
    );
    final epargne = noeud(
      Container(
        width: 48,
        height: 48,
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), AppColors.navy]),
        ),
        child: const Icon(AppIcones.portefeuille, color: Colors.white, size: 22),
      ),
      'Votre épargne',
      compte ?? 'Compte d’épargne',
      depot ? 'VERS' : 'DEPUIS',
    );
    return Semantics(
      label: depot ? 'Depuis $nomOperateur, $numero, vers votre épargne' : 'Depuis votre épargne vers $nomOperateur, $numero',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.m, vertical: AppSpace.l),
        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
        child: Column(children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            depot ? mobile : epargne,
            Padding(
              padding: const EdgeInsets.only(top: 32),
              child: Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(color: palette.surface, shape: BoxShape.circle),
                child: Icon(AppIcones.continuer, size: 17, color: depot ? AppColors.green : AppColors.blue),
              ),
            ),
            depot ? epargne : mobile,
          ]),
          if (solde != null) ...[
            vGap(AppSpace.m),
            Divider(height: 1, color: palette.outlineVariant),
            vGap(AppSpace.m),
            Row(children: [
              Icon(AppIcones.verifie, size: 16, color: AppColors.green),
              const SizedBox(width: 6),
              Expanded(
                child: Text('Numéro confirmé par votre établissement', style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
              ),
            ]),
            vGap(6),
            Row(children: [
              Expanded(child: Text(depot ? 'Solde de votre épargne' : 'Disponible sur votre épargne', style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant))),
              const SizedBox(width: AppSpace.s),
              Text(fcfa(solde!), style: AppTexte.montant(16)),
            ]),
          ],
        ]),
      ),
    );
  }
}

/// Le suivi après confirmation : demande envoyée, validation sur le téléphone, argent arrivé.
/// `etat` : 1 = en attente de validation, 2 = réussi, -1 = refusé.
class _Avancement extends StatelessWidget {
  final bool depot;
  final String operateur;
  final int etat;
  const _Avancement({required this.depot, required this.operateur, required this.etat});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final refuse = etat < 0;
    final etapes = [
      ('Demande envoyée à $operateur', true, false),
      (refuse ? 'Refusée par l’opérateur' : depot ? 'Validation avec votre code secret' : 'Versement par $operateur', etat == 2, refuse),
      (depot ? 'Crédité sur votre épargne' : 'Envoyé sur votre numéro', etat == 2, false),
    ];
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
      child: Column(children: [
        for (final (i, (texte, fait, echec)) in etapes.indexed)
          Padding(
            padding: EdgeInsets.only(bottom: i == etapes.length - 1 ? 0 : AppSpace.m),
            child: Row(children: [
              SizedBox(
                width: 26,
                height: 26,
                child: echec
                    ? const Icon(AppIcones.annule, size: 22, color: AppColors.rouge)
                    : fait
                        ? const Icon(AppIcones.succesPlein, size: 22, color: AppColors.green)
                        : i == 1 && etat == 1
                            ? const Padding(padding: EdgeInsets.all(4), child: CircularProgressIndicator(strokeWidth: 2.2))
                            : Icon(AppIcones.enAttente, size: 20, color: palette.outline),
              ),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Text(
                  texte,
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: (i == 1 && etat == 1) || echec ? FontWeight.w700 : FontWeight.w500,
                    color: fait || echec || (i == 1 && etat == 1) ? palette.onSurface : palette.onSurfaceVariant,
                  ),
                ),
              ),
            ]),
          ),
      ]),
    );
  }
}

/// Aide pendant l'attente : la demande de l'opérateur n'apparaît pas sur le téléphone.
class _RienNeSAffiche extends StatefulWidget {
  final String numero;
  const _RienNeSAffiche({required this.numero});
  @override
  State<_RienNeSAffiche> createState() => _RienNeSAfficheState();
}

class _RienNeSAfficheState extends State<_RienNeSAffiche> {
  var _ouvert = false;

  @override
  Widget build(BuildContext context) {
    final numero = widget.numero;
    final palette = Theme.of(context).colorScheme;
    return Theme(
      data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
      child: Material(
        color: palette.surfaceContainerLow,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: ExpansionTile(
          onExpansionChanged: (v) => setState(() => _ouvert = v),
          trailing: AnimatedRotation(
            turns: _ouvert ? .5 : 0,
            duration: Mouvement.court,
            child: Icon(AppIcones.deplier, size: 18, color: _ouvert ? palette.primary : palette.onSurfaceVariant),
          ),
          leading: Icon(AppIcones.conseil, color: palette.primary, size: 20),
          title: Text('Rien ne s’affiche sur votre téléphone ?', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: palette.onSurface)),
          childrenPadding: const EdgeInsets.fromLTRB(AppSpace.l, 0, AppSpace.l, AppSpace.l),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final t in [
              'Vérifiez que la carte SIM du ${numero.isEmpty ? 'numéro confirmé' : numero} est dans ce téléphone et qu’elle capte le réseau.',
              'Ouvrez votre service mobile money : selon l’opérateur, la demande peut y attendre votre approbation.',
              'Sans validation, l’opérateur annule la demande : rien n’est débité. Vous pourrez recommencer.',
            ])
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: const EdgeInsets.only(top: 7), child: Container(width: 5, height: 5, decoration: BoxDecoration(color: palette.primary, shape: BoxShape.circle))),
                  const SizedBox(width: AppSpace.s),
                  Expanded(child: Text(t, style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant, height: 1.45))),
                ]),
              ),
          ],
        ),
      ),
    );
  }
}

/// Mobile money pas encore ouvert (API des opérateurs non branchées), ou numéro hors MTN et Airtel :
/// le client voit son moyen de paiement, comment ça marchera, et quoi faire en attendant.
class _MobileMoneyFerme extends StatelessWidget {
  final bool depot;
  final String? operateur;
  final String numero;
  const _MobileMoneyFerme({required this.depot, required this.operateur, required this.numero});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    if (operateur == null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        appCard(const EmptyState(
          icon: AppIcones.telephone,
          title: 'Mobile money indisponible',
          message: 'Votre numéro n’est pas un numéro MTN ou Airtel du Congo. Le mobile money fonctionne avec les numéros MTN (06) et Airtel (04 et 05).',
        )),
        vGap(AppSpace.l),
        if (depot) const EncadreInfo(icone: AppIcones.agence, texte: 'Vous pouvez déposer en espèces à votre agence : l’argent arrive sur votre épargne.'),
      ]);
    }
    final (fond, texte, sigle) = couleursOperateur(operateur);
    final nom = libellesOperateur[operateur] ?? operateur!;
    final etapes = [
      'Vous saisissez le montant : les frais et ${depot ? 'ce qui arrivera sur votre épargne' : 'ce qui sera débité de votre épargne'} sont annoncés avant de confirmer.',
      depot ? 'Vous confirmez dans l’application.' : 'Vous confirmez avec votre code PIN NTÊMO.',
      depot
          ? '$nom vous demande de valider le paiement sur votre téléphone, avec votre code secret mobile money.'
          : 'L’argent arrive sur votre numéro $nom. Au-delà d’un certain montant, votre établissement valide d’abord le retrait.',
    ];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Semantics(
        label: '$nom, $numero. Bientôt disponible.',
        excludeSemantics: true,
        child: Container(
          padding: const EdgeInsets.all(AppSpace.l),
          decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(22)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Container(
                width: 52,
                height: 52,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: fond, shape: BoxShape.circle),
                child: Text(sigle, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: texte)),
              ),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(nom, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: palette.onSurface)),
                  vGap(2),
                  Text(numero.isEmpty ? 'Votre numéro confirmé' : numero, style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant)),
                ]),
              ),
            ]),
            vGap(AppSpace.m),
            appPill(context.tr('Bientôt disponible', 'Coming soon'), color: const Color(0xFFB26A00)),
            vGap(AppSpace.s),
            Text(
              depot
                  ? 'Les dépôts par $nom ouvrent bientôt dans l’application. Votre numéro est déjà confirmé : vous n’aurez rien à refaire.'
                  : 'Les retraits vers $nom ouvrent bientôt dans l’application. Votre numéro est déjà confirmé : vous n’aurez rien à refaire.',
              style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant, height: 1.45),
            ),
          ]),
        ),
      ),
      sectionTitle('Comment ça marchera'),
      Container(
        padding: const EdgeInsets.all(AppSpace.l),
        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
        child: Column(children: [
          for (final (i, e) in etapes.indexed)
            Padding(
              padding: EdgeInsets.only(bottom: i == etapes.length - 1 ? 0 : AppSpace.m),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: 26,
                  height: 26,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: (depot ? AppColors.green : AppColors.blue).withValues(alpha: .12), shape: BoxShape.circle),
                  child: Text('${i + 1}', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: depot ? AppColors.green : AppColors.blue)),
                ),
                const SizedBox(width: AppSpace.m),
                Expanded(child: Padding(padding: const EdgeInsets.only(top: 3), child: Text(e, style: TextStyle(fontSize: 13.5, color: palette.onSurface, height: 1.45)))),
              ]),
            ),
        ]),
      ),
      vGap(AppSpace.l),
      EncadreInfo(
        icone: depot ? AppIcones.agence : AppIcones.portefeuille,
        texte: depot
            ? 'En attendant, déposez en espèces à votre agence : l’argent arrive sur votre épargne et apparaît dans votre historique.'
            : 'En attendant, votre argent reste disponible sur votre épargne : vous pouvez le mettre dans un coffre ou cotiser à vos tontines.',
      ),
    ]);
  }
}
