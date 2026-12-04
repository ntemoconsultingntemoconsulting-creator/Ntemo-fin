import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/navigation/main_navigation.dart';
import 'package:ntemo_mobile/screens/identity/identity_screen.dart';
import 'package:ntemo_mobile/services/session.dart';

const _fiche = FicheClient(
  uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia Grâce',
  telephone: '+242 06 123 45 67', niveauKyc: 1, statut: 'EN_INSCRIPTION',
);

Widget _app(Widget ecran, {FicheClient fiche = _fiche, List<DossierKyc> dossiers = const []}) =>
    NtemoApp(home: ecran, portee: (nav) => SessionClient(fiche: fiche, dossiers: dossiers, child: nav));

void main() {
  testWidgets('accueil : prénom et invitation à vérifier son identité', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation()));
    expect(find.text('Bonjour Nadia'), findsOneWidget);
    expect(find.text('Vérifiez votre identité'), findsOneWidget);
    expect(find.text('Commencer'), findsOneWidget);
  });

  testWidgets('accueil : dossier en examen, puis compte ouvert', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation(), dossiers: [const DossierKyc(id: 'd1', niveauDemande: 2, statut: 'SOUMIS')]));
    expect(find.text('Dossier en cours d’examen'), findsOneWidget);

    const ouvert = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');
    await tester.pumpWidget(_app(const MainNavigation(), fiche: ouvert));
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
}
