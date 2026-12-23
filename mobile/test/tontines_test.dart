import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/home/home_screen.dart';
import 'package:ntemo_mobile/screens/tontines/nouvelle_tontine_screen.dart';
import 'package:ntemo_mobile/screens/tontines/tontine_detail_screen.dart';
import 'package:ntemo_mobile/screens/tontines/tontine_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/regles.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');
const _compte = CompteClient(ouvert: true, numero: 'EMFD-001', solde: 50000);

/// Écran haut : toute la page est construite, sans défilement.
Future<void> _grand(WidgetTester tester) async {
  await tester.binding.setSurfaceSize(const Size(420, 2400));
  addTearDown(() => tester.binding.setSurfaceSize(null));
}

Widget _app(Widget ecran, TontinesClient donnees) {
  final argent = ArgentClient(source: () async => _compte)..compte = _compte;
  final suivi = TontinesSuivi(source: () async => donnees)..donnees = donnees;
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(fiche: _fiche, child: ArgentPortee(argent: argent, child: TontinesPortee(suivi: suivi, child: nav))),
  );
}

MembreTontine _m(String nom, int rang, {bool moi = false, bool garantie = true, String? cotisation}) =>
    MembreTontine(nom: nom, rang: rang, estMoi: moi, estCreateur: rang == 1, garantieVersee: garantie, cotisationTourCourant: cotisation);

Tontine _enPreparation({bool garantiesOk = false}) => Tontine(
      id: 'ton-0123456789abcdef',
      nom: 'Tontine des collègues',
      statut: 'RECRUTEMENT',
      createurNom: 'Nadia MOBILE',
      estCreateur: true,
      estMembre: true,
      cotisation: 10000,
      frequence: 'MENSUELLE',
      nbMembres: 4,
      garantie: 10000,
      tauxCommission: 1,
      penaliteRetard: 500,
      delaiGraceJours: 2,
      cagnotte: 40000,
      netParTour: 39600,
      codeInvitation: 'K7MP2QXA',
      membres: [_m('Nadia MOBILE', 1, moi: true), _m('Paul NGOMA', 2, garantie: garantiesOk), _m('Awa MAMPOUYA', 3)],
      demandes: const [DemandeTontine(uid: 'u9', nom: 'Jean MALONGA', telephone: '06 444 55 66')],
      moi: const MaPlace(rang: 1, garantie: 10000),
    );

Tontine _enCours({String statut = 'A_PAYER', bool payable = true}) => Tontine(
      id: 'ton-fedcba9876543210',
      nom: 'Famille',
      statut: 'EN_COURS',
      createurNom: 'Paul NGOMA',
      estMembre: true,
      cotisation: 5000,
      frequence: 'HEBDOMADAIRE',
      nbMembres: 3,
      dateDebut: DateTime(2026, 12, 1),
      garantie: 5000,
      tauxCommission: 1,
      penaliteRetard: 250,
      delaiGraceJours: 2,
      cagnotte: 15000,
      netParTour: 14850,
      tourCourant: 2,
      membres: [_m('Paul NGOMA', 1, cotisation: 'PAYEE'), _m('Nadia MOBILE', 2, moi: true, cotisation: statut), _m('Awa MAMPOUYA', 3, cotisation: 'EN_RETARD')],
      tours: [
        TourTontine(numero: 1, date: DateTime(2026, 12, 1), beneficiaire: 'Paul NGOMA', statut: 'VERSE', net: 14850),
        TourTontine(numero: 2, date: DateTime(2026, 12, 8), beneficiaire: 'Nadia MOBILE', estMoi: true, statut: 'EN_COLLECTE', collecte: 5000),
        TourTontine(numero: 3, date: DateTime(2026, 12, 15), beneficiaire: 'Awa MAMPOUYA', statut: 'A_VENIR'),
      ],
      moi: MaPlace(
        rang: 2,
        garantie: 5000,
        prochaineCotisation: CotisationDue(tour: 2, date: '2026-12-08', dateLimite: '2026-12-10', statut: statut, payable: payable),
        monTour: TourTontine(numero: 2, date: DateTime(2026, 12, 8), beneficiaire: '', estMoi: true, statut: 'EN_COLLECTE', net: 14850),
      ),
    );

void main() {
  testWidgets('liste : vide, création impossible avec l’offre, rejoindre toujours possible', (tester) async {
    await tester.pumpWidget(_app(const TontineScreen(), const TontinesClient(creerMax: 0)));
    expect(find.text('Aucune tontine pour l’instant'), findsOneWidget);
    expect(find.text('Rejoindre avec un code'), findsOneWidget);
    expect(find.text('Créer une tontine'), findsNothing);
    expect(find.textContaining('ne permet pas encore de créer'), findsOneWidget);
  });

  testWidgets('liste : tontine en cours avec cotisation en retard, carte annoncée comme bouton', (tester) async {
    final semantique = tester.ensureSemantics();
    await tester.pumpWidget(_app(const TontineScreen(), TontinesClient(peutCreer: true, tontines: [_enCours(statut: 'EN_RETARD')])));
    expect(find.text('Créer une tontine'), findsOneWidget);
    final carte = find.bySemanticsLabel(RegExp(r'^Famille\. Tour 2 sur 3\. Cotisation du tour 2 en retard'));
    expect(carte, findsOneWidget);
    expect(tester.getSemantics(carte).flagsCollection.isButton, isTrue);
    semantique.dispose();
  });

  testWidgets('liste : l’en-tête résume la cotisation la plus urgente, en rouge si elle est en retard', (tester) async {
    await tester.pumpWidget(_app(const TontineScreen(), TontinesClient(tontines: [_enCours()])));
    expect(find.text('Prochaine cotisation'), findsOneWidget);
    expect(find.text('Famille · tour 2 · le 08/12/2026'), findsOneWidget);
    expect(find.text('En retard'), findsNothing);
    await tester.pumpWidget(_app(const TontineScreen(), TontinesClient(tontines: [_enCours(statut: 'EN_RETARD')])));
    expect(find.text('En retard'), findsOneWidget);
    expect(find.text('Famille · tour 2 · depuis le 10/12/2026'), findsOneWidget);
    // Sans cotisation due : le nombre de groupes.
    await tester.pumpWidget(_app(const TontineScreen(), TontinesClient(tontines: [_enPreparation()])));
    expect(find.text('1 groupe'), findsOneWidget);
  });

  testWidgets('préparation : code, demandes à valider, démarrage bloqué tant qu’une garantie manque', (tester) async {
    await _grand(tester);
    final t = _enPreparation();
    await tester.pumpWidget(_app(TontineDetailScreen(tontineId: t.id), TontinesClient(tontines: [t])));
    expect(find.text('K7MP2QXA'), findsOneWidget);
    expect(find.text('Jean MALONGA'), findsOneWidget);
    expect(find.text('Accepter'), findsOneWidget);
    expect(find.textContaining('la garantie de chaque membre'), findsOneWidget);
    final demarrer = tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Démarrer la tontine'));
    expect(demarrer.onPressed, isNull);
    expect(find.text('Annuler la tontine'), findsOneWidget);

    final prete = _enPreparation(garantiesOk: true);
    await tester.pumpWidget(_app(TontineDetailScreen(key: const ValueKey('prete'), tontineId: prete.id), TontinesClient(tontines: [prete])));
    await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Démarrer la tontine')).onPressed, isNotNull);
  });

  testWidgets('en cours : ma cotisation à payer, mon tour, calendrier et statut des membres', (tester) async {
    await _grand(tester);
    final t = _enCours();
    await tester.pumpWidget(_app(TontineDetailScreen(tontineId: t.id), TontinesClient(tontines: [t])));
    expect(find.text('Payer ma cotisation (${fcfa(5000)})'), findsOneWidget);
    expect(find.text('Tour 2 · ${jourLisible(DateTime(2026, 12, 8))}'), findsNWidgets(2), reason: 'prochaine cotisation et mon tour');
    expect(find.text('Versé'), findsOneWidget);
    expect(find.text('En retard'), findsOneWidget);
    expect(find.text('A cotisé'), findsOneWidget);

    final tot = _enCours(statut: 'A_VENIR', payable: false);
    await tester.pumpWidget(_app(TontineDetailScreen(key: const ValueKey('tot'), tontineId: tot.id), TontinesClient(tontines: [tot])));
    await tester.pumpAndSettle();
    expect(find.textContaining('Payer ma cotisation'), findsNothing);
    expect(find.textContaining('7 jours avant'), findsOneWidget);
  });

  testWidgets('nouvelle tontine : cotisation contrôlée, cagnotte calculée', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(const NouvelleTontineScreen(), const TontinesClient(peutCreer: true)));
    await tester.enterText(find.byKey(const Key('champ-nom-tontine')), 'Collègues');
    await tester.enterText(find.byKey(const Key('champ-cotisation')), '100');
    await tester.tap(find.text('Créer la tontine'));
    await tester.pump();
    expect(find.text('Entre 500 et 1 000 000 FCFA.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('champ-cotisation')), '10000');
    await tester.pump();
    expect(find.text(fcfa(50000)), findsOneWidget, reason: '5 membres par défaut');
    await tester.tap(find.byTooltip('Un membre de plus'));
    await tester.pump();
    expect(find.text(fcfa(60000)), findsOneWidget);
  });

  testWidgets('accueil : la prochaine cotisation de tontine est affichée', (tester) async {
    await tester.pumpWidget(_app(const HomeScreen(), TontinesClient(tontines: [_enCours(statut: 'EN_RETARD')])));
    await tester.scrollUntilVisible(find.textContaining('Famille'), 200);
    expect(find.text('${fcfa(5000)} · Famille'), findsOneWidget);
    expect(find.textContaining('en retard'), findsOneWidget);
  });
}
