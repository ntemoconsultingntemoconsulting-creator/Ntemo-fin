import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/navigation/main_navigation.dart';
import 'package:ntemo_mobile/screens/auth/presentation_screen.dart';
import 'package:ntemo_mobile/screens/identity/identity_screen.dart';
import 'package:ntemo_mobile/screens/argent/historique_screen.dart';
import 'package:ntemo_mobile/screens/argent/operation_argent_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/session.dart';

const _fiche = FicheClient(
  uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia Grâce',
  telephone: '+242 06 123 45 67', niveauKyc: 1, statut: 'EN_INSCRIPTION',
);

Widget _app(Widget ecran, {FicheClient fiche = _fiche, List<DossierKyc> dossiers = const [], CompteClient? compte}) {
  final argent = ArgentClient(source: () async => compte ?? const CompteClient(ouvert: false));
  if (compte != null) argent.compte = compte;
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(fiche: fiche, dossiers: dossiers, child: ArgentPortee(argent: argent, child: nav)),
  );
}

const _ouvert = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');
final _compte = CompteClient(
  ouvert: true,
  numero: 'EMFD-001',
  solde: 12500,
  coffres: 3000,
  operateur: 'MTN',
  mobileMoney: 'SIMULATEUR',
  operations: [
    OperationClient(id: 'o2', libelle: 'Retrait mobile money', type: 'RETRAIT_MM', statut: 'ECHOUEE', montant: 5000, frais: 100, effet: -5100, operateur: 'MTN', motif: 'Numéro inactif', date: DateTime(2026, 12, 5, 10, 30)),
    OperationClient(id: 'o1', libelle: 'Dépôt mobile money', type: 'DEPOT_MM', statut: 'REUSSIE', montant: 12500, frais: 0, effet: 12500, operateur: 'MTN', date: DateTime(2026, 12, 4, 9, 5)),
  ],
);

void main() {
  testWidgets('visiteur : présentation, puis écran du numéro et retour', (tester) async {
    await tester.pumpWidget(_app(const AccueilVisiteur()));
    expect(find.text('Ouvrir votre compte en 3 étapes'), findsOneWidget);
    await tester.tap(find.text('Créer mon compte'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Étape 1 sur 3'), findsOneWidget);
    expect(find.text('Recevoir le code'), findsOneWidget);
    await tester.tap(find.byTooltip('Retour'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('J’ai déjà un compte'));
    await tester.pumpAndSettle();
    expect(find.text('Se connecter'), findsOneWidget);
    expect(find.textContaining('Étape 1 sur 3'), findsNothing);
  });

  testWidgets('accueil : prénom et invitation à vérifier son identité', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation()));
    expect(find.text('Bonjour Nadia'), findsOneWidget);
    expect(find.text('Vérifiez votre identité'), findsOneWidget);
    expect(find.text('Commencer'), findsOneWidget);
  });

  testWidgets('accueil : dossier en examen, puis compte ouvert', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation(), dossiers: [const DossierKyc(id: 'd1', niveauDemande: 2, statut: 'SOUMIS')]));
    expect(find.text('Dossier en cours d’examen'), findsOneWidget);

    await tester.pumpWidget(_app(const MainNavigation(), fiche: _ouvert, compte: _compte));
    expect(find.text('Vérifiez votre identité'), findsNothing);
    expect(find.textContaining('EMFD-001'), findsOneWidget);
  });

  testWidgets('accueil → identité : l’écran ouvert par-dessus lit la session', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation()));
    await tester.tap(find.text('Commencer'));
    await tester.pumpAndSettle();
    expect(find.text('Vérifier mon identité (niveau 2)'), findsOneWidget);
  });

  testWidgets('identité : formulaire avec les photos de la CNI', (tester) async {
    await tester.pumpWidget(_app(const IdentityScreen()));
    expect(find.text('Vérifier mon identité (niveau 2)'), findsOneWidget);
    final liste = find.byType(Scrollable).first;
    for (final photo in ['Recto de la pièce', 'Verso de la pièce', 'Selfie']) {
      await tester.scrollUntilVisible(find.text(photo), 200, scrollable: liste);
      expect(find.text(photo), findsOneWidget);
    }
    expect(find.text('Justificatif de domicile'), findsNothing);
  });

  testWidgets('identité : motif du refus affiché, nouveau dossier possible', (tester) async {
    await tester.pumpWidget(_app(const IdentityScreen(), dossiers: [const DossierKyc(id: 'd1', niveauDemande: 2, statut: 'A_COMPLETER', motif: 'Photo du recto floue.')]));
    expect(find.text('Dossier à compléter'), findsOneWidget);
    expect(find.text('Photo du recto floue.'), findsOneWidget);
    expect(find.text('Vérifier mon identité (niveau 2)'), findsOneWidget);
  });

  testWidgets('identité : dossier en examen, pas de second envoi', (tester) async {
    await tester.pumpWidget(_app(const IdentityScreen(), dossiers: [const DossierKyc(id: 'd1', niveauDemande: 2, statut: 'SOUMIS')]));
    expect(find.text('Dossier en cours d’examen'), findsOneWidget);
    expect(find.text('Envoyer mon dossier'), findsNothing);
  });

  testWidgets('accueil : solde réel (épargne + coffres) et dernières opérations', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation(), fiche: _ouvert, compte: _compte));
    expect(find.text('15\u202f500\u00a0FCFA'), findsOneWidget, reason: 'total');
    expect(find.text('12\u202f500\u00a0FCFA'), findsOneWidget, reason: 'disponible');
    expect(find.text('3\u202f000\u00a0FCFA'), findsOneWidget, reason: 'coffres');
    await tester.scrollUntilVisible(find.text('Dépôt mobile money'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('Retrait mobile money'), findsOneWidget);
    expect(find.text('ÉCHOUÉ'), findsOneWidget);
  });

  testWidgets('historique : retrait échoué barré, motif et restitution expliqués', (tester) async {
    await tester.pumpWidget(_app(const HistoriqueScreen(), fiche: _ouvert, compte: _compte));
    expect(find.text('Numéro inactif'), findsOneWidget);
    expect(find.text('Le montant vous a été restitué.'), findsOneWidget);
    expect(find.text('+ 12\u202f500\u00a0FCFA'), findsOneWidget);
  });

  testWidgets('dépôt : fermé en ligne tant que les opérateurs ne sont pas branchés', (tester) async {
    final ferme = CompteClient(ouvert: true, solde: 0, operateur: 'MTN', mobileMoney: 'FERME');
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: true), fiche: _ouvert, compte: ferme));
    expect(find.text('Bientôt disponible'), findsOneWidget);
  });

  testWidgets('dépôt : compte pas encore ouvert → vérifier son identité', (tester) async {
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: true)));
    expect(find.text('Compte pas encore ouvert'), findsOneWidget);
    expect(find.text('Vérifier mon identité'), findsOneWidget);
  });

  testWidgets('retrait : montant au-delà du solde refusé avant tout appel', (tester) async {
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: false), fiche: _ouvert, compte: _compte));
    await tester.enterText(find.byKey(const Key('champ-montant')), '20000');
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.textContaining('Solde insuffisant'), findsOneWidget);
  });

  test('suivi automatique tant qu’une opération est en cours, arrêt ensuite', () async {
    var appels = 0;
    final enCours = OperationClient(id: 'o', libelle: 'Dépôt', type: 'DEPOT_MM', statut: 'EN_COURS', montant: 1000, frais: 0, effet: 1000, date: DateTime(2026));
    final argent = ArgentClient(
      intervalleSuivi: const Duration(milliseconds: 20),
      source: () async => CompteClient(ouvert: true, operations: [if (++appels < 3) enCours]),
    );
    await argent.rafraichir();
    await Future<void>.delayed(const Duration(milliseconds: 150));
    expect(appels, 3, reason: '2 relectures automatiques, puis plus rien une fois l’opération terminée');
    argent.dispose();
  });
}
