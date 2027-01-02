import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/aide.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/support/centre_aide_screen.dart';
import 'package:ntemo_mobile/screens/vaults/coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/versement_programme_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/regles.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');

CompteClient _compte(List<CoffreClient> coffres) => CompteClient(
      ouvert: true,
      numero: 'EMFD-001',
      solde: 12500,
      coffres: coffres.fold(0, (s, k) => s + k.solde),
      listeCoffres: coffres,
      conditionsCoffres: const ConditionsCoffres(),
    );

Widget _app(Widget ecran, {List<CoffreClient> coffres = const []}) {
  final c = _compte(coffres);
  final argent = ArgentClient(source: () async => c)..compte = c;
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(
      fiche: _fiche,
      dossiers: const [],
      child: ArgentPortee(argent: argent, child: TontinesPortee(suivi: TontinesSuivi(source: () async => const TontinesClient()), child: nav)),
    ),
  );
}

CoffreClient _coffre([VersementProgramme? v]) => CoffreClient(id: 'k1', nom: 'Rentrée', categorie: 'ETUDES', solde: 4000, versement: v);

void main() {
  test('versement programmé : lu depuis le serveur, rythme et échéances (même calcul que le serveur)', () {
    final v = VersementProgramme.depuis({
      'montant': 5000, 'frequence': 'MENSUEL', 'jour': 5, 'actif': true, 'prochaine_date': '2027-02-05',
      'derniere_date': '2027-01-05', 'dernier_resultat': 'SOLDE_INSUFFISANT', 'echecs_consecutifs': 1, 'suspendu': false,
    });
    expect(v.hebdomadaire, isFalse);
    expect(v.rythme, 'Le 5 de chaque mois');
    expect(v.dernierEchec, isTrue);
    expect(v.prochaineDate, DateTime(2027, 2, 5));
    expect(rythmeVersement(true, 1), 'Chaque lundi');
    expect(rythmeVersement(false, 1), 'Le 1er de chaque mois');
    // 2027-01-04 est un lundi ; l'échéance est toujours strictement après le jour donné.
    expect(prochaineEcheance(true, 1, DateTime(2027, 1, 4)), DateTime.utc(2027, 1, 11));
    expect(prochaineEcheance(true, 5, DateTime(2027, 1, 4)), DateTime.utc(2027, 1, 8));
    expect(prochaineEcheance(false, 15, DateTime(2027, 1, 15)), DateTime.utc(2027, 2, 15));
    expect(prochaineEcheance(false, 5, DateTime(2026, 12, 20)), DateTime.utc(2027, 1, 5));
    final coffre = CoffreClient.depuis({'id': 'k1', 'nom': 'X', 'versement': null});
    expect(coffre.versement, isNull);
  });

  test('centre d’aide : recherche sans accents, articles fréquents présents', () {
    expect(sansAccents('épargne, coffre bloqué'), 'epargne, coffre bloque');
    expect(chercherAide('epargne').isNotEmpty, isTrue);
    expect(chercherAide('PIN oublie').map((r) => r.$2.id), contains('pin-oublie'));
    expect(chercherAide('zzzz'), isEmpty);
    expect(articlesFrequents.length, 4);
    final ids = [for (final t in themesAide) for (final a in t.articles) a.id];
    expect(ids.toSet().length, ids.length, reason: 'identifiants uniques');
  });

  testWidgets('coffre : versement proposé, puis actif, puis suspendu', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k1'), coffres: [_coffre()]));
    await tester.pumpAndSettle();
    expect(find.text('Programmer un versement'), findsOneWidget);

    final actif = VersementProgramme(montant: 5000, hebdomadaire: false, jour: 5, prochaineDate: DateTime(2027, 2, 5));
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k1', key: ValueKey('actif')), coffres: [_coffre(actif)]));
    await tester.pumpAndSettle();
    expect(find.text('${fcfa(5000)} · le 5 de chaque mois'), findsOneWidget);
    expect(find.text('Actif'), findsOneWidget);
    expect(find.text('Prochain versement le ${jourLisible(DateTime(2027, 2, 5))}.'), findsOneWidget);
    expect(find.text('Modifier'), findsOneWidget);
    expect(find.text('Arrêter'), findsOneWidget);

    const suspendu = VersementProgramme(montant: 2000, hebdomadaire: true, jour: 1, actif: false, echecsConsecutifs: 3, suspendu: true, dernierResultat: 'SOLDE_INSUFFISANT');
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k1', key: ValueKey('suspendu')), coffres: [_coffre(suspendu)]));
    await tester.pumpAndSettle();
    expect(find.text('Suspendu'), findsOneWidget);
    expect(find.textContaining('Suspendu après 3 échecs de suite'), findsOneWidget);
    expect(find.text('Réactiver'), findsOneWidget);
  });

  testWidgets('programmer un versement : fréquence, jour, première échéance et montant minimum', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const VersementProgrammeScreen(coffreId: 'k1'), coffres: [_coffre()]));
    await tester.pumpAndSettle();
    expect(find.text('Jour du mois'), findsOneWidget);
    await tester.tap(find.byKey(const Key('jour-mois-12')));
    await tester.pump();
    final premier = prochaineEcheance(false, 12, DateTime.now());
    expect(find.text('Le 12 de chaque mois. Premier versement le ${jourLisible(premier)}.'), findsOneWidget);

    await tester.tap(find.text('Chaque semaine'));
    await tester.pumpAndSettle();
    expect(find.text('Jour de la semaine'), findsOneWidget);
    await tester.tap(find.byKey(const Key('jour-semaine-3')));
    await tester.pump();
    expect(find.textContaining('Chaque mercredi. Premier versement le'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('champ-montant-versement')), '50');
    await tester.tap(find.text('Programmer le versement'));
    await tester.pump();
    expect(find.text('Saisissez un montant d’au moins 100 FCFA.'), findsOneWidget);
  });

  testWidgets('modifier un versement : le formulaire reprend la programmation', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    const v = VersementProgramme(montant: 3000, hebdomadaire: true, jour: 6);
    await tester.pumpWidget(_app(const VersementProgrammeScreen(coffreId: 'k1'), coffres: [_coffre(v)]));
    await tester.pumpAndSettle();
    expect(find.text('Modifier le versement'), findsOneWidget);
    expect(find.text('Enregistrer'), findsOneWidget);
    expect(find.textContaining('Chaque samedi.'), findsOneWidget);
  });

  testWidgets('centre d’aide : thèmes, article pas à pas, recherche', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const CentreAideScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Comment pouvons-nous vous aider ?'), findsOneWidget);
    for (final t in themesAide) {
      expect(find.text(t.titre), findsOneWidget);
    }
    await tester.tap(find.byKey(const Key('theme-COFFRES')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('article-versement-programme')));
    await tester.pumpAndSettle();
    expect(find.text('Programmer un versement vers un coffre'), findsOneWidget);
    expect(find.text('1'), findsOneWidget);
    expect(find.textContaining('après trois échecs de suite'), findsOneWidget);
    expect(find.text('Écrire au support'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(_app(const CentreAideScreen()));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('recherche-aide')), 'bloque');
    await tester.pumpAndSettle();
    expect(find.text('Mon compte est bloqué'), findsOneWidget);
    expect(find.text('Thèmes'), findsNothing);
    await tester.enterText(find.byKey(const Key('recherche-aide')), 'zzzz');
    await tester.pumpAndSettle();
    expect(find.text('Aucun article ne correspond'), findsOneWidget);
  });
}
