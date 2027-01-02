import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/notification.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/home/home_screen.dart';
import 'package:ntemo_mobile/screens/notifications/notifications_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/notifications.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');
const _compte = CompteClient(ouvert: true, numero: 'EMFD-001', solde: 50000);

NotificationClient _n(String id, String type, {bool lue = false, DateTime? le}) => NotificationClient(
      id: id,
      type: type,
      titre: 'Titre $id',
      corps: 'Corps $id',
      lien: const LienNotification(ecran: 'TONTINE', id: 'ton-0123456789abcdef'),
      lue: lue,
      creeLe: le,
    );

Widget _app(Widget ecran, NotificationsSuivi notifications) {
  final argent = ArgentClient(source: () async => _compte)..compte = _compte;
  final suivi = TontinesSuivi(source: () async => const TontinesClient())..donnees = const TontinesClient();
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(
      fiche: _fiche,
      child: ArgentPortee(
        argent: argent,
        child: TontinesPortee(suivi: suivi, child: NotificationsPortee(suivi: notifications, child: nav)),
      ),
    ),
  );
}

void main() {
  test('suivi : rien d’annoncé au premier chargement, puis chaque nouvelle non lue', () async {
    final flux = StreamController<List<NotificationClient>>();
    final annoncees = <String>[];
    final suivi = NotificationsSuivi(source: flux.stream, surNouvelle: (n) => annoncees.add(n.id), marquer: (_) async {});
    flux.add([_n('a', 'TONTINE_DEMANDE')]);
    await Future<void>.delayed(Duration.zero);
    expect(suivi.charge, isTrue);
    expect(suivi.nonLues, 1);
    expect(annoncees, isEmpty, reason: 'déjà là à l’ouverture');
    flux.add([_n('c', 'TONTINE_INVITATION'), _n('b', 'COTISATION_RAPPEL', lue: true), _n('a', 'TONTINE_DEMANDE')]);
    await Future<void>.delayed(Duration.zero);
    expect(annoncees, ['c'], reason: 'b est déjà lue');
    suivi.dispose();
    await flux.close();
  });

  test('suivi : marquer comme lu change l’écran tout de suite et prévient le serveur', () async {
    final flux = StreamController<List<NotificationClient>>();
    final envoye = <List<String>?>[];
    final suivi = NotificationsSuivi(source: flux.stream, marquer: (ids) async => envoye.add(ids));
    flux.add([_n('a', 'TONTINE_DEMANDE'), _n('b', 'TONTINE_INVITATION')]);
    await Future<void>.delayed(Duration.zero);
    await suivi.marquerLues(['a']);
    expect(suivi.nonLues, 1);
    await suivi.marquerLues();
    expect(suivi.nonLues, 0);
    await suivi.marquerLues();
    expect(envoye, [
      ['a'],
      null,
    ], reason: 'rien à envoyer quand tout est déjà lu');
    suivi.dispose();
    await flux.close();
  });

  test('date lisible', () {
    final maintenant = DateTime(2026, 12, 23, 15, 30);
    expect(quandLisible(DateTime(2026, 12, 23, 15, 29, 40), maintenant), 'à l’instant');
    expect(quandLisible(DateTime(2026, 12, 23, 15, 10), maintenant), 'il y a 20 min');
    expect(quandLisible(DateTime(2026, 12, 23, 8, 5), maintenant), 'aujourd’hui à 08:05');
    expect(quandLisible(DateTime(2026, 12, 22, 21, 0), maintenant), 'hier à 21:00');
    expect(quandLisible(DateTime(2026, 12, 10, 9, 0), maintenant), '10/12/2026');
  });

  testWidgets('accueil : la cloche annonce le nombre de notifications non lues', (tester) async {
    final semantique = tester.ensureSemantics();
    final flux = StreamController<List<NotificationClient>>();
    final suivi = NotificationsSuivi(source: flux.stream, marquer: (_) async {});
    flux.add([_n('a', 'TONTINE_DEMANDE'), _n('b', 'TONTINE_INVITATION'), _n('c', 'COTISATION_RAPPEL', lue: true)]);
    await tester.pumpWidget(_app(const HomeScreen(), suivi));
    await tester.pump();
    expect(find.byTooltip('Notifications, 2 non lues'), findsOneWidget);
    expect(find.text('2'), findsOneWidget);
    await tester.tap(find.byType(ClocheNotifications));
    await tester.pumpAndSettle();
    expect(find.byType(NotificationsScreen), findsOneWidget);
    semantique.dispose();
    await flux.close();
  });

  testWidgets('liste : non lues annoncées, « Tout marquer comme lu »', (tester) async {
    final semantique = tester.ensureSemantics();
    final flux = StreamController<List<NotificationClient>>();
    final suivi = NotificationsSuivi(source: flux.stream, marquer: (_) async {});
    flux.add([_n('a', 'TONTINE_DEMANDE'), _n('b', 'CAGNOTTE_VERSEE', lue: true)]);
    await tester.pumpWidget(_app(const NotificationsScreen(), suivi));
    // Les groupes apparaissent en fondu : leur contenu n'est annoncé qu'une fois visibles.
    await tester.pumpAndSettle();
    final carte = find.bySemanticsLabel(RegExp(r'^Non lue\. Titre a\. Corps a'));
    expect(carte, findsOneWidget);
    expect(tester.getSemantics(carte).flagsCollection.isButton, isTrue);
    expect(find.bySemanticsLabel(RegExp(r'^Titre b\. Corps b')), findsOneWidget);
    await tester.tap(find.text('Tout marquer comme lu'));
    await tester.pump();
    expect(suivi.nonLues, 0);
    expect(find.text('Tout marquer comme lu'), findsNothing);
    semantique.dispose();
    await flux.close();
  });

  testWidgets('liste vide : message d’explication', (tester) async {
    final flux = StreamController<List<NotificationClient>>();
    final suivi = NotificationsSuivi(source: flux.stream, marquer: (_) async {});
    flux.add(const []);
    await tester.pumpWidget(_app(const NotificationsScreen(), suivi));
    await tester.pump();
    expect(find.text('Aucune notification'), findsOneWidget);
    await flux.close();
  });

  test('liens : tontine, invitation, collecte ; sécurité sans identifiant', () {
    expect(LienNotification.depuis({'ecran': 'COLLECTE', 'id': 'col-1'})?.id, 'col-1');
    expect(LienNotification.depuis({'ecran': 'SECURITE', 'id': ''})?.ecran, 'SECURITE');
    expect(LienNotification.depuis({'ecran': 'TONTINE', 'id': ''}), isNull, reason: 'une tontine a toujours un identifiant');
    expect(LienNotification.depuis('n’importe quoi'), isNull);
    // Relevé du mois : le lien porte le mois (AAAA-MM).
    final releve = LienNotification.depuis({'ecran': 'RELEVE', 'id': '2027-01'});
    expect(releve?.ecran, 'RELEVE');
    expect(releve?.id, '2027-01');
    expect(_n('a', 'COLLECTE_CONTRIBUTION').collecte, isTrue);
    expect(_n('a', 'COLLECTE_CONTRIBUTION').tontine, isFalse);
    expect(_n('a', 'COTISATION_RAPPEL').tontine, isTrue);
  });

  test('chaque sorte de notification du serveur a son icône', () {
    const types = [
      'TONTINE_INVITATION', 'TONTINE_INVITATION_ACCEPTEE', 'TONTINE_DEMANDE', 'TONTINE_DEMANDE_ACCEPTEE', 'TONTINE_DEMANDE_REFUSEE',
      'TONTINE_DEMARREE', 'TONTINE_ANNULEE', 'COTISATION_RAPPEL', 'COTISATION_DERNIER_JOUR', 'GARANTIE_MOBILISEE', 'CAGNOTTE_VERSEE',
      'COTISATION_PRELEVEMENT_DEMAIN', 'COTISATION_PRELEVEE', 'COTISATION_PRELEVEMENT_ECHEC', 'TONTINE_RETARD_AVERTISSEMENT',
      'TONTINE_EXCLUSION_PROPOSEE', 'TONTINE_EXCLU', 'TONTINE_MEMBRE_EXCLU', 'TONTINE_CAS_EMF', 'TONTINE_CAS_EMF_CREATEUR',
      'COLLECTE_VALIDATEUR', 'COLLECTE_CONTRIBUTION', 'COLLECTE_RETRAIT_A_APPROUVER', 'COLLECTE_RETRAIT_TRANSMIS', 'COLLECTE_RETRAIT_PAYE',
      'COLLECTE_RETRAIT_REFUSE', 'COLLECTE_CLOSE', 'SECURITE_NOUVEL_APPAREIL', 'SECURITE_COMPTE_BLOQUE', 'SECURITE_CONNEXION_SUSPENDUE',
      'SECURITE_PIN_CHANGE', 'SECURITE_MOT_DE_PASSE_CHANGE', 'SECURITE_DEBLOQUE',
      'COFFRE_VERSEMENT_DEMAIN', 'COFFRE_VERSEMENT_EFFECTUE', 'COFFRE_VERSEMENT_ECHEC', 'COFFRE_VERSEMENT_SUSPENDU', 'COFFRE_INTERETS_VERSES',
      'RELEVE_DISPONIBLE', 'KYC_VALIDE', 'KYC_A_COMPLETER', 'KYC_REFUSE', 'KYC_RAPPEL',
    ];
    final parDefaut = apparenceNotification('INCONNU').$1;
    for (final t in types) {
      expect(apparenceNotification(t).$1, isNot(parDefaut), reason: t);
    }
  });
}
