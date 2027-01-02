import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/argent/operation_argent_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/client_service.dart';
import 'package:ntemo_mobile/services/regles.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '+242 06 123 45 67', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');

/// Serveur simulé : frais fixes, dépôt en attente de l'opérateur.
class _FauxServeur extends ClientService {
  _FauxServeur() : super.pourTests();
  final appels = <String>[];

  @override
  String nouvelleReference() => 'ref-1';

  @override
  Future<ApercuArgent> apercu({required bool depot, required int montant}) async {
    appels.add('apercu:$montant');
    return ApercuArgent(operateur: 'MTN', numero: '+242 06 123 45 67', frais: 100, credit: depot ? montant - 100 : null, debit: depot ? null : montant + 100);
  }

  @override
  Future<Map<String, dynamic>> deposer({required String reference, required int montant}) async {
    appels.add('deposer:$reference:$montant');
    return {'operation_id': 'op9', 'statut': 'EN_ATTENTE'};
  }
}

void main() {
  late _FauxServeur serveur;
  setUp(() => OperationArgentScreen.serviceDeTest = serveur = _FauxServeur());
  tearDown(() => OperationArgentScreen.serviceDeTest = null);

  testWidgets('dépôt MTN : montant, vérification, validation suivie jusqu’au crédit', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 1800));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    var compte = const CompteClient(ouvert: true, numero: 'EMFD-001', solde: 12500, operateur: 'MTN', mobileMoney: 'SIMULATEUR');
    final argent = ArgentClient(source: () async => compte)..compte = compte;
    await tester.pumpWidget(NtemoApp(
      home: const OperationArgentScreen(depot: true),
      portee: (nav) => SessionClient(
        fiche: _fiche,
        dossiers: const [],
        child: ArgentPortee(argent: argent, child: TontinesPortee(suivi: TontinesSuivi(source: () async => const TontinesClient()), child: nav)),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Numéro confirmé par votre établissement'), findsOneWidget);
    expect(find.text(fcfa(12500)), findsOneWidget);

    await tester.enterText(find.byKey(const Key('champ-montant')), '50');
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.text('Saisissez un montant d’au moins 100 FCFA.'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('champ-montant')), '10000');
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    expect(find.text('Crédité sur votre épargne'), findsOneWidget);
    expect(find.text(fcfa(9900)), findsOneWidget);
    expect(find.textContaining('MTN Mobile Money vous demandera de valider'), findsOneWidget);

    await tester.tap(find.text('Confirmer'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(serveur.appels, ['apercu:10000', 'deposer:ref-1:10000']);
    expect(find.text('Validez sur votre téléphone'), findsOneWidget);
    expect(find.text('Demande envoyée à MTN Mobile Money'), findsOneWidget);
    expect(find.text('Validation avec votre code secret'), findsOneWidget);
    expect(find.text('Rien ne s’affiche sur votre téléphone ?'), findsOneWidget);
    expect(find.text('Terminé'), findsNothing, reason: 'on attend la réponse de l’opérateur');

    // L'opérateur confirme : l'historique relu montre l'opération réussie.
    compte = CompteClient(
      ouvert: true, numero: 'EMFD-001', solde: 22400, operateur: 'MTN', mobileMoney: 'SIMULATEUR',
      operations: [OperationClient(id: 'op9', libelle: 'Dépôt mobile money', type: 'DEPOT_MM', statut: 'REUSSIE', montant: 10000, frais: 100, effet: 9900, operateur: 'MTN', date: DateTime(2027, 1, 2, 10))],
    );
    await argent.rafraichir();
    await tester.pumpAndSettle();
    expect(find.text('Dépôt reçu'), findsOneWidget);
    expect(find.text('Rien ne s’affiche sur votre téléphone ?'), findsNothing);
    expect(find.text('Terminé'), findsOneWidget);
  });
}
