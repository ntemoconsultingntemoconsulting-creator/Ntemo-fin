import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/reclamation.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/support/nouvelle_reclamation_screen.dart';
import 'package:ntemo_mobile/screens/support/reclamation_screen.dart';
import 'package:ntemo_mobile/screens/support/support_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/reclamations.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '+242 06 123 45 67', niveauKyc: 2, statut: 'ACTIF');
const _sansEmf = FicheClient(uid: 'u2', emfId: '', nom: '', prenoms: 'Awa', telephone: '+242 06 765 43 21', niveauKyc: 1, statut: 'EN_INSCRIPTION');

final _compte = CompteClient(
  ouvert: true,
  numero: 'EMFD-001',
  solde: 12500,
  operations: [
    OperationClient(id: 'op-1', libelle: 'Dépôt mobile money', type: 'DEPOT_MM', statut: 'REUSSIE', montant: 12500, frais: 0, effet: 12500, date: DateTime(2026, 12, 4, 9, 5)),
  ],
);

Widget _app(Widget ecran, {FicheClient fiche = _fiche}) {
  final argent = ArgentClient(source: () async => _compte)..compte = _compte;
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(
      fiche: fiche,
      dossiers: const [],
      child: ArgentPortee(argent: argent, child: TontinesPortee(suivi: TontinesSuivi(source: () async => const TontinesClient()), child: nav)),
    ),
  );
}

/// Dépôt en mémoire : mêmes flux que Firestore, sans serveur.
class _FauxDepot extends DepotReclamations {
  final reclamations = <Reclamation>[];
  final fil = <String, List<MessageReclamation>>{};
  final _maj = StreamController<void>.broadcast();
  NouvelleReclamation? creee;
  final reponses = <String>[];

  void _signaler() => _maj.add(null);

  @override
  Stream<List<Reclamation>> mesReclamations() async* {
    yield List.of(reclamations);
    await for (final _ in _maj.stream) {
      yield List.of(reclamations);
    }
  }

  @override
  Stream<List<MessageReclamation>> messages(String id) async* {
    yield List.of(fil[id] ?? const []);
    await for (final _ in _maj.stream) {
      yield List.of(fil[id] ?? const []);
    }
  }

  @override
  Future<String> creer(NouvelleReclamation r, FicheClient fiche) async {
    creee = r;
    reclamations.insert(0, Reclamation(id: 'r-new', numero: 'REC-20270102-NEW0', categorie: r.categorie, objet: r.objet, description: r.description, statut: 'OUVERTE', creeLe: DateTime(2027, 1, 2, 10)));
    _signaler();
    return 'r-new';
  }

  @override
  Future<void> repondre(String id, {required String contenu, required String auteurNom, List<FichierAJoindre> pieces = const []}) async {
    reponses.add(contenu);
    (fil[id] ??= []).add(MessageReclamation(id: 'm${reponses.length}', auteurType: 'CLIENT', auteurNom: auteurNom, contenu: contenu, creeLe: DateTime(2027, 1, 2, 11)));
    _signaler();
  }

  @override
  Future<String> lienPiece(String chemin) async => 'https://exemple.invalid/$chemin';
}

Reclamation _rec(String id, String statut, {String objet = 'Dépôt non crédité'}) => Reclamation(
      id: id,
      numero: 'REC-20270101-${id.toUpperCase().padRight(4, '0')}',
      categorie: 'OPERATION',
      objet: objet,
      description: 'J’ai déposé 5 000 FCFA hier, rien sur mon épargne.',
      statut: statut,
      creeLe: DateTime(2027, 1, 1, 9),
    );

void main() {
  late _FauxDepot depot;
  setUp(() => DepotReclamations.instance = depot = _FauxDepot());

  test('numéro lisible : même calcul que le portail (date UTC, 4 caractères de l’identifiant)', () {
    expect(numeroReclamation(DateTime.utc(2027, 1, 2, 10), 'ab-12xyz'), 'REC-20270102-AB12');
    expect(numeroReclamation(DateTime.utc(2027, 1, 2), 'a'), 'REC-20270102-A000');
    expect(nomStockage('Reçu opérateur (1).jpg', 2), '2-Recu_operateur_1_.jpg');
  });

  testWidgets('aide et support : accueil, questions fréquentes filtrées, aucune réclamation', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const SupportScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Un souci ? Écrivez-nous.'), findsOneWidget);
    expect(find.text('Nouvelle réclamation'), findsOneWidget);
    expect(find.textContaining('Mes réclamations'), findsNothing);
    expect(find.text('J’ai oublié mon code PIN'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'coffre');
    await tester.pumpAndSettle();
    expect(find.text('Puis-je retirer l’argent d’un coffre bloqué ?'), findsOneWidget);
    expect(find.text('J’ai oublié mon code PIN'), findsNothing);
    await tester.tap(find.text('Puis-je retirer l’argent d’un coffre bloqué ?'));
    await tester.pumpAndSettle();
    expect(find.textContaining('déblocage anticipé'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'zzz');
    await tester.pumpAndSettle();
    expect(find.text('Aucune question trouvée'), findsOneWidget);
  });

  testWidgets('mes réclamations : état dans les mots du client, puis le fil et une réponse', (tester) async {
    depot.reclamations.addAll([_rec('a1', 'ATTENTE_CLIENT'), _rec('b2', 'RESOLUE', objet: 'Frais de retrait')]);
    depot.fil['a1'] = [
      MessageReclamation(id: 'e1', auteurType: 'SUPPORT', auteurNom: 'Sarah', contenu: 'Prise en charge', evenement: 'PRENDRE_EN_CHARGE', creeLe: DateTime(2027, 1, 1, 10)),
      MessageReclamation(id: 'm1', auteurType: 'SUPPORT', auteurNom: 'Sarah', contenu: 'Pouvez-vous envoyer le SMS de l’opérateur ?', creeLe: DateTime(2027, 1, 1, 10, 5)),
    ];
    await tester.binding.setSurfaceSize(const Size(420, 2600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const SupportScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Mes réclamations · 1 en cours'), findsOneWidget);
    expect(find.text('Votre réponse est attendue'), findsOneWidget);
    expect(find.text('Résolue'), findsOneWidget);

    await tester.tap(find.text('Dépôt non crédité'));
    await tester.pumpAndSettle();
    expect(find.byType(ReclamationScreen), findsOneWidget);
    expect(find.text('N° REC-20270101-A100'), findsOneWidget);
    expect(find.text('Le support attend votre réponse : écrivez-lui ci-dessous.'), findsOneWidget);
    expect(find.textContaining('J’ai déposé 5 000 FCFA'), findsOneWidget, reason: 'description du client en premier');
    expect(find.text('Prise en charge'), findsOneWidget);
    expect(find.text('Pouvez-vous envoyer le SMS de l’opérateur ?'), findsOneWidget);
    expect(find.text('Sarah'), findsNothing, reason: 'le client voit « Support NTÊMO », pas le nom de l’agent');

    await tester.enterText(find.widgetWithText(TextField, 'Écrire au support…'), 'Voici le SMS : transaction 123.');
    await tester.pump();
    await tester.tap(find.byTooltip('Envoyer'));
    await tester.pumpAndSettle();
    expect(depot.reponses, ['Voici le SMS : transaction 123.']);
    expect(find.text('Voici le SMS : transaction 123.'), findsOneWidget);
  });

  testWidgets('réclamation clôturée : plus de réponse possible', (tester) async {
    depot.reclamations.add(_rec('c3', 'CLOTUREE'));
    await tester.pumpWidget(_app(const ReclamationScreen(reclamationId: 'c3')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Réclamation clôturée'), findsOneWidget);
    expect(find.byTooltip('Envoyer'), findsNothing);
  });

  testWidgets('nouvelle réclamation : sujet exigé, opération proposée, envoi puis le fil', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const NouvelleReclamationScreen()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Envoyer ma réclamation'));
    await tester.pumpAndSettle();
    expect(find.text('Choisissez le sujet de votre réclamation.'), findsOneWidget);

    await tester.tap(find.text('Dépôt ou retrait'));
    await tester.pumpAndSettle();
    expect(find.text('Opération concernée (facultatif)'), findsOneWidget);
    await tester.tap(find.text('Dépôt mobile money'));
    await tester.enterText(find.widgetWithText(TextFormField, 'Ex. : dépôt non reçu sur mon épargne'), 'Dépôt non reçu');
    await tester.enterText(find.widgetWithText(TextFormField, 'Décrivez le problème…'), 'Court');
    await tester.tap(find.text('Envoyer ma réclamation'));
    await tester.pumpAndSettle();
    expect(find.text('Décrivez le problème (10 caractères au moins).'), findsOneWidget);
    expect(depot.creee, isNull);

    await tester.enterText(find.widgetWithText(TextFormField, 'Court'), 'Mon dépôt d’hier n’est pas arrivé sur mon épargne.');
    await tester.tap(find.text('Envoyer ma réclamation'));
    await tester.pumpAndSettle();
    expect(depot.creee?.categorie, 'OPERATION');
    expect(depot.creee?.referenceOperation, 'op-1');
    expect(depot.creee?.objet, 'Dépôt non reçu');
    expect(find.byType(ReclamationScreen), findsOneWidget);
    expect(find.text('Réclamation envoyée au support NTÊMO.'), findsOneWidget);
  });

  testWidgets('nouvelle réclamation depuis un reçu : sujet et objet déjà remplis', (tester) async {
    await tester.pumpWidget(_app(NouvelleReclamationScreen(categorie: 'OPERATION', operation: _compte.operations.first)));
    await tester.pumpAndSettle();
    expect(find.text('Problème avec : Dépôt mobile money'), findsOneWidget);
  });

  testWidgets('client sans établissement : invité à le choisir, envoi impossible', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const NouvelleReclamationScreen(), fiche: _sansEmf));
    await tester.pumpAndSettle();
    expect(find.textContaining('Choisissez d’abord votre établissement'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Envoyer ma réclamation')).onPressed, isNull);
  });
}
