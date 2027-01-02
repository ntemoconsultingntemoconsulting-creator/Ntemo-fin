import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/releve.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/argent/releves_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/releve_pdf.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '+242 06 123 45 67', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');

Widget _app(Widget ecran) => NtemoApp(
      home: ecran,
      portee: (nav) => SessionClient(
        fiche: _fiche,
        dossiers: const [],
        child: ArgentPortee(
          argent: ArgentClient(source: () async => const CompteClient(ouvert: true)),
          child: TontinesPortee(suivi: TontinesSuivi(source: () async => const TontinesClient()), child: nav),
        ),
      ),
    );

/// Réponse de clientReleve, telle que le serveur la renvoie.
final _json = <String, dynamic>{
  'numero': 'RLV-EMFD-001-202612',
  'periode': '2026-12',
  'du': '2026-11-30T23:00:00.000Z',
  'au': '2026-12-31T23:00:00.000Z',
  'mois_en_cours': false,
  'edite_le': '2027-01-02T09:00:00.000Z',
  'etablissement': {'sigle': 'EMFD', 'raison_sociale': 'EMF Démo', 'agrement': null, 'adresse': null, 'ville': 'Brazzaville'},
  'titulaire': {'nom': 'Nadia MOBILE', 'telephone': '+242 06 123 45 67', 'ville': 'Brazzaville', 'quartier': null},
  'compte': {'numero': 'EMFD-001', 'statut': 'OUVERT'},
  'solde_ouverture': 1000,
  'solde_cloture': 10500,
  'total_debits': 3000,
  'total_credits': 12500,
  'lignes': [
    {'date': '2026-12-04T08:05:00.000Z', 'libelle': 'Dépôt mobile money', 'reference': 'a1b2c3d4-0000', 'debit': 0, 'credit': 12500, 'solde': 13500},
    {'date': '2026-12-06T10:00:00.000Z', 'libelle': 'Vers le coffre « Terrain »', 'reference': 'e5f6a7b8-0000', 'debit': 3000, 'credit': 0, 'solde': 10500},
  ],
};

void main() {
  tearDown(() {
    RelevesScreen.disponiblesDeTest = null;
    ReleveScreen.releveDeTest = null;
    ReleveScreen.partageDeTest = null;
  });

  test('relevé : lecture de la réponse du serveur et libellé du mois', () {
    final r = ReleveCompte.depuis(jsonDecode(jsonEncode(_json)) as Map<String, dynamic>);
    expect(r.lignes, hasLength(2));
    expect(r.lignes.first.credit, 12500);
    expect(r.soldeCloture, 10500);
    expect(r.nomFichier, 'Releve-NTEMO-202612.pdf');
    expect(libellePeriode('2026-12'), 'Décembre 2026');
    expect(libellePeriode('2027-02'), 'Février 2027');
    expect(libellePeriode('n-importe'), 'n-importe');
  });

  testWidgets('relevés : non inclus dans l’offre → explication et lien vers les offres', (tester) async {
    RelevesScreen.disponiblesDeTest = () async => const RelevesDisponibles(inclus: false, compteOuvert: true, periodes: ['2027-01']);
    await tester.pumpWidget(_app(const RelevesScreen()));
    await tester.pumpAndSettle();
    expect(find.textContaining('n’est pas inclus dans votre offre'), findsOneWidget);
    expect(find.text('Voir les offres'), findsOneWidget);
    expect(find.text('Janvier 2027'), findsNothing);
  });

  testWidgets('relevés : compte pas encore ouvert', (tester) async {
    RelevesScreen.disponiblesDeTest = () async => const RelevesDisponibles(inclus: true, compteOuvert: false);
    await tester.pumpWidget(_app(const RelevesScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Compte pas encore ouvert'), findsOneWidget);
  });

  testWidgets('relevés : mois par année, le mois en cours provisoire ; un mois → résumé, opérations, PDF', (tester) async {
    RelevesScreen.disponiblesDeTest = () async => const RelevesDisponibles(inclus: true, compteOuvert: true, periodes: ['2027-01', '2026-12', '2026-11']);
    ReleveScreen.releveDeTest = (p) async => ReleveCompte.depuis({..._json, 'periode': p});
    final partage = Completer<(List<int>, String)>();
    ReleveScreen.partageDeTest = (octets, nom) async => partage.complete((octets, nom));
    await tester.binding.setSurfaceSize(const Size(420, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const RelevesScreen()));
    await tester.pumpAndSettle();
    expect(find.text('2027'), findsOneWidget);
    expect(find.text('2026'), findsOneWidget);
    expect(find.text('Mois en cours · relevé provisoire'), findsOneWidget);

    await tester.tap(find.text('Décembre 2026'));
    await tester.pumpAndSettle();
    expect(find.byType(ReleveScreen), findsOneWidget);
    expect(find.text('10\u202f500\u00a0FCFA'), findsOneWidget, reason: 'solde de fin');
    expect(find.text('+ 12\u202f500\u00a0FCFA'), findsWidgets);
    expect(find.text('Vers le coffre « Terrain »'), findsOneWidget);
    expect(find.text('Opérations (2)'), findsOneWidget);

    // Le vrai PDF est produit (polices et logo de l'application), puis confié au partage.
    await tester.tap(find.text('Télécharger le PDF'));
    final (octets, nom) = (await tester.runAsync(() => partage.future.timeout(const Duration(seconds: 20))))!;
    expect(nom, 'Releve-NTEMO-202612.pdf');
    expect(ascii.decode(octets.take(5).toList()), '%PDF-');
    expect(octets.length, greaterThan(5000));
  });

  testWidgets('relevé PDF : un mois sans mouvement et un mois en cours se mettent en page', (tester) async {
    final vide = ReleveCompte.depuis({..._json, 'lignes': [], 'mois_en_cours': true, 'total_debits': 0, 'total_credits': 0, 'solde_cloture': 1000});
    final octets = await tester.runAsync(() => releveEnPdf(vide));
    expect(ascii.decode(octets!.take(5).toList()), '%PDF-');
  });

  testWidgets('relevé : section « Mes coffres », intérêts compris, à l’écran et dans le PDF', (tester) async {
    final avecCoffres = {
      ..._json,
      'coffres': [
        {'nom': 'Terrain', 'cloture': false, 'solde_ouverture': 50000, 'versements': 3000, 'retraits': 0, 'interets': 146, 'solde_cloture': 53146},
        {'nom': 'Fête', 'cloture': true, 'solde_ouverture': 2000, 'versements': 0, 'retraits': 2000, 'interets': 0, 'solde_cloture': 0},
      ],
    };
    final r = ReleveCompte.depuis(jsonDecode(jsonEncode(avecCoffres)) as Map<String, dynamic>);
    expect(r.coffres, hasLength(2));
    expect(r.interetsCoffres, 146);
    expect(ReleveCompte.depuis(_json).coffres, isEmpty, reason: 'relevé gardé avant cette section');

    ReleveScreen.releveDeTest = (p) async => r;
    await tester.binding.setSurfaceSize(const Size(420, 2000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const ReleveScreen(periode: '2026-12')));
    await tester.pumpAndSettle();
    expect(find.text('Mes coffres'), findsOneWidget);
    expect(find.text('Intérêts reçus'), findsOneWidget);
    expect(find.text('+ 146\u00a0FCFA'), findsOneWidget);
    expect(find.text('Clôturé'), findsOneWidget);
    expect(find.text('53\u202f146\u00a0FCFA'), findsOneWidget);

    final octets = await tester.runAsync(() => releveEnPdf(r));
    expect(ascii.decode(octets!.take(5).toList()), '%PDF-');
  });
}
