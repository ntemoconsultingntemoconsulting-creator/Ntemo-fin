import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/screens/identity/camera_identite.dart';

void main() {
  group('evaluerVisage (proportions de l’ovale) : la prise automatique n’a lieu que si le visage est bien placé', () {
    test('aucun visage, ou plusieurs', () {
      expect(evaluerVisage(nombre: 0), EtatVisage.aucun);
      expect(evaluerVisage(nombre: 2), EtatVisage.plusieurs);
    });

    test('visage centré, à bonne distance, de face, yeux ouverts', () {
      expect(evaluerVisage(nombre: 1, centreX: .52, centreY: .46, largeur: .72, lacet: 4, roulis: -3, oeilGauche: .9, oeilDroit: .95), EtatVisage.bon);
      // Sans classification (probabilités absentes), le visage reste accepté.
      expect(evaluerVisage(nombre: 1), EtatVisage.bon);
    });

    test('hors de l’ovale', () {
      expect(evaluerVisage(nombre: 1, centreX: .25), EtatVisage.horsCadre);
      expect(evaluerVisage(nombre: 1, centreY: .8), EtatVisage.horsCadre);
    });

    test('trop loin ou trop près', () {
      expect(evaluerVisage(nombre: 1, largeur: .2), EtatVisage.tropLoin);
      expect(evaluerVisage(nombre: 1, largeur: 1.1), EtatVisage.tropPres);
    });

    test('tête tournée ou penchée, yeux fermés', () {
      expect(evaluerVisage(nombre: 1, lacet: 25), EtatVisage.deTravers);
      expect(evaluerVisage(nombre: 1, roulis: -20), EtatVisage.deTravers);
      expect(evaluerVisage(nombre: 1, oeilGauche: .1, oeilDroit: .9), EtatVisage.yeuxFermes);
    });

    test('chaque état a sa consigne', () {
      for (final e in EtatVisage.values) {
        expect(consigneVisage(e), isNotEmpty);
      }
      expect(consigneVisage(EtatVisage.tropLoin), 'Approchez-vous un peu');
    });
  });

  testWidgets('caméra indisponible : message et « Réessayer », la fenêtre se ferme', (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: Builder(
        builder: (context) => TextButton(
          onPressed: () => CameraIdentite.ouvrir(context, sujet: SujetPhoto.selfie, titre: 'Selfie'),
          child: const Text('Ouvrir'),
        ),
      ),
    ));
    await tester.tap(find.text('Ouvrir'));
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump(const Duration(seconds: 11));
    await tester.pumpAndSettle();
    // Pas de caméra dans les tests : l'écran l'explique au lieu de se fermer.
    expect(find.text('Selfie'), findsOneWidget);
    expect(find.text('La caméra n’a pas pu démarrer. Réessayez.'), findsOneWidget);
    expect(find.text('Réessayer'), findsOneWidget);
    await tester.tap(find.byTooltip('Fermer'));
    await tester.pumpAndSettle();
    expect(find.text('Ouvrir'), findsOneWidget);
  });
}
