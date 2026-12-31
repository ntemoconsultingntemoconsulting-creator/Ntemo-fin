import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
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
    final fiche = SessionClient.of(context).fiche;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return AppScrollPage(
      title: titre,
      bottom: appButton(_occupe ? 'Calcul des frais…' : 'Continuer', onPressed: _occupe ? null : _continuer),
      children: [
        bloc(_Etapes(depot: _depot, etape: 0)),
        vGap(AppSpace.l),
        bloc(CarteNtemo(
          couleurs: _depot ? CarteNtemo.depuis(AppColors.green) : CarteNtemo.bleu,
          proportions: false,
          entete: EnteteCarte(icone: _depot ? AppIcones.depot : AppIcones.retrait, texte: _depot ? 'Dépôt mobile money' : 'Retrait mobile money'),
          child: Padding(
            padding: const EdgeInsets.only(top: AppSpace.l),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_depot ? 'Solde actuel' : 'Disponible', style: const TextStyle(color: blanc85, fontSize: 12.5)),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(fcfa(c.solde), style: AppTexte.montant(28, couleur: Colors.white)),
              ),
            ]),
          ),
        )),
        vGap(AppSpace.xl),
        bloc(SaisieMontant(
          controller: _montant,
          champ: const Key('champ-montant'),
          libelle: _depot ? 'Montant à déposer' : 'Montant à retirer',
          montants: const [5000, 10000, 20000, 50000],
        )),
        // Juste sous le montant : le message reste visible sans défiler.
        if (_erreur != null) ...[vGap(AppSpace.m), appErreur(_erreur)],
        vGap(AppSpace.l),
        bloc(_Trajet(depot: _depot, operateur: c.operateur, numero: fiche.telephone, compte: fiche.numeroCompte ?? c.numero)),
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
  const _Trajet({required this.depot, required this.operateur, required this.numero, required this.compte});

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
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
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
      ),
    );
  }
}
