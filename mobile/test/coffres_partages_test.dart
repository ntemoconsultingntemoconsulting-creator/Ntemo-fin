import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/tontine.dart';
import 'package:ntemo_mobile/screens/vaults/coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/versement_programme_screen.dart';
import 'package:ntemo_mobile/screens/vaults/nouveau_coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/rejoindre_coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/vaults_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/client_service.dart';
import 'package:ntemo_mobile/services/regles.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');

/// Serveur simulé : un coffre partagé trouvé par son code, qu'on rejoint.
class _FauxServeur extends ClientService {
  _FauxServeur() : super.pourTests();
  final appels = <String>[];

  @override
  Future<ApercuCoffrePartage> apercuCoffrePartage(String code) async {
    appels.add('apercu:$code');
    return const ApercuCoffrePartage(id: 'k9', nom: 'Mariage de Léa', categorie: 'FETE', objectif: 800000, proprietaire: 'Awa M.', participants: 2, places: 8);
  }

  @override
  Future<String> rejoindreCoffre(String code) async {
    appels.add('rejoindre:$code');
    return 'k9';
  }

  @override
  Future<String> partagerCoffre(String coffreId, {bool renouveler = false}) async {
    appels.add('partager:$coffreId:$renouveler');
    return 'ABCD2345';
  }
}

const _rejoint = CoffreClient(
  id: 'k9', nom: 'Mariage de Léa', categorie: 'FETE', objectif: 800000, solde: 120000,
  role: 'PARTICIPANT', proprietaire: 'Awa M.', nbParticipants: 3, moiVerse: 15000,
);

CoffreClient _monCoffre({PartageCoffre? partage, double taux = 0, InteretsCoffre? interets}) => CoffreClient(
      id: 'k1', nom: 'Maison', categorie: 'MAISON', objectif: 500000, solde: 60000, bloque: true, libre: false,
      dateCible: DateTime(2027, 9, 30), taux: taux, interets: interets, partage: partage,
    );

Widget _app(Widget ecran, CompteClient Function() compte) {
  final argent = ArgentClient(source: () async => compte())..compte = compte();
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(
      fiche: _fiche,
      dossiers: const [],
      child: ArgentPortee(argent: argent, child: TontinesPortee(suivi: TontinesSuivi(source: () async => const TontinesClient()), child: nav)),
    ),
  );
}

CompteClient _compte({List<CoffreClient> coffres = const [], List<CoffreClient> rejoints = const [], double taux = 0}) => CompteClient(
      ouvert: true,
      numero: 'EMFD-001',
      solde: 40000,
      coffres: coffres.fold(0, (s, k) => s + k.solde),
      listeCoffres: coffres,
      coffresRejoints: rejoints,
      conditionsCoffres: ConditionsCoffres(tauxRemuneration: taux),
    );

Future<void> _grand(WidgetTester tester) async {
  await tester.binding.setSurfaceSize(const Size(420, 2600));
  addTearDown(() => tester.binding.setSurfaceSize(null));
}

void main() {
  late _FauxServeur serveur;
  setUp(() {
    serveur = _FauxServeur();
    RejoindreCoffreScreen.serviceDeTest = serveur;
    CoffreScreen.serviceDeTest = serveur;
  });
  tearDown(() {
    RejoindreCoffreScreen.serviceDeTest = null;
    CoffreScreen.serviceDeTest = null;
  });

  test('coffre partagé et rémunéré : lu depuis le serveur ; taux et intérêts comme le serveur', () {
    final c = CompteClient.depuis({
      'ouvert': true,
      'liste_coffres': [
        {
          'id': 'k1', 'nom': 'Maison', 'role': 'PROPRIETAIRE', 'taux': 3.5, 'bloque': true, 'libre': false,
          'interets': {'taux': 3.5, 'verses': 420, 'en_cours': 35, 'prochain_versement': '2027-02-01'},
          'partage': {'code': 'ABCD2345', 'moi_verse': 5000, 'participants': [{'uid': 'u2', 'nom': 'Awa M.', 'verse': 15000, 'depuis': '2027-01-02T10:00:00Z'}]},
        },
      ],
      'coffres_rejoints': [
        {'id': 'k9', 'nom': 'Mariage', 'role': 'PARTICIPANT', 'proprietaire': 'Awa M.', 'participants': 3, 'moi_verse': 2000},
      ],
      'conditions_coffres': {'taux_remuneration': 3.5, 'participants_max': 10},
    });
    final k = c.coffre('k1')!;
    expect(k.remunere, isTrue);
    expect(k.estPartage, isTrue);
    expect(k.interets!.prochainVersement, DateTime(2027, 2, 1));
    expect(k.partage!.participants.single.verse, 15000);
    expect(k.partage!.totalParticipants, 15000);
    final r = c.coffre('k9')!;
    expect(r.estParticipant, isTrue);
    expect(r.moiVerse, 2000);
    expect(c.peutCreerCoffre, isTrue, reason: 'les coffres rejoints ne comptent pas dans la limite');
    expect(c.conditionsCoffres!.tauxRemuneration, 3.5);

    expect(tauxLisible(3.5), '3,5 %');
    expect(tauxLisible(4), '4 %');
    expect(tauxLisible(3.25), '3,25 %');
    expect(interetsSurUnAn(100000, 3.5), 3500);
    expect(interetsSurUnAn(100000, 0), 0);
    expect(deNom('Awa M.'), 'd’Awa M.');
    expect(deNom('Élodie'), 'd’Élodie');
    expect(deNom('Jean K.'), 'de Jean K.');
  });

  testWidgets('mon coffre bloqué : rémunération, partage proposé puis code et participants', (tester) async {
    await _grand(tester);
    var coffre = _monCoffre(taux: 3.5, interets: InteretsCoffre(taux: 3.5, verses: 420, enCours: 35, prochainVersement: DateTime(2027, 2, 1)));
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k1'), () => _compte(coffres: [coffre])));
    await tester.pumpAndSettle();
    expect(find.text('3,5 % par an'), findsWidgets);
    expect(find.text('Intérêts déjà versés'), findsOneWidget);
    expect(find.text(fcfa(420)), findsOneWidget);
    expect(find.text('01/02/2027'), findsOneWidget);

    await tester.ensureVisible(find.text('Partager ce coffre'));
    await tester.tap(find.text('Partager ce coffre'));
    await tester.pumpAndSettle();
    expect(find.textContaining('L’argent versé appartient au propriétaire'), findsOneWidget);
    // Le serveur renvoie le code ; au rafraîchissement, le coffre est partagé avec Awa.
    coffre = _monCoffre(
      taux: 3.5,
      partage: PartageCoffre(code: 'ABCD2345', moiVerse: 45000, participants: [ParticipantCoffre(uid: 'u2', nom: 'Awa M.', verse: 15000)]),
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Partager'));
    await tester.pumpAndSettle();
    expect(serveur.appels, ['partager:k1:false']);
    expect(find.byKey(const Key('code-partage-coffre')), findsOneWidget);
    expect(find.text('ABCD2345'), findsOneWidget);
    expect(find.text('1 participant sur 10'), findsOneWidget);
    expect(find.text('Vous'), findsOneWidget);
    expect(find.text('Awa M.'), findsOneWidget);
    expect(find.text(fcfa(15000)), findsOneWidget);
    expect(find.byTooltip('Retirer Awa M.'), findsOneWidget);
    expect(find.text('Arrêter le partage'), findsOneWidget);
  });

  testWidgets('coffre d’un proche : verser ou quitter, jamais retirer', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k9'), () => _compte(rejoints: [_rejoint])));
    await tester.pumpAndSettle();
    expect(find.text('Coffre d’Awa M.'), findsWidgets);
    expect(find.text('Vous et 2 autres personnes invitées.'), findsOneWidget);
    expect(find.text(fcfa(15000)), findsOneWidget);
    expect(find.text('Verser dans ce coffre'), findsOneWidget);
    expect(find.text('Quitter ce coffre'), findsOneWidget);
    expect(find.text('Retirer'), findsNothing);
    expect(find.text('Coffre partagé'), findsNothing);
    // Le participant peut programmer ses propres versements vers le coffre de son proche.
    expect(find.text('Versement programmé'), findsOneWidget);
    expect(find.text('Programmer un versement'), findsOneWidget);
  });

  testWidgets('coffre d’un proche : mon versement programmé, et l’écran qui le règle', (tester) async {
    await _grand(tester);
    final avecVersement = CoffreClient(
      id: 'k9', nom: 'Mariage de Léa', categorie: 'FETE', objectif: 800000, solde: 120000,
      role: 'PARTICIPANT', proprietaire: 'Awa M.', nbParticipants: 3, moiVerse: 15000,
      versement: VersementProgramme(montant: 5000, hebdomadaire: false, jour: 5, prochaineDate: DateTime(2027, 2, 5)),
    );
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k9'), () => _compte(rejoints: [avecVersement])));
    await tester.pumpAndSettle();
    expect(find.textContaining('Prochain versement le'), findsOneWidget);
    expect(find.text('Modifier'), findsOneWidget);
    expect(find.text('Retirer'), findsNothing);

    await tester.tap(find.text('Modifier'));
    await tester.pumpAndSettle();
    expect(find.byType(VersementProgrammeScreen), findsOneWidget);
    expect(find.textContaining('d’Awa M., sans frais. Cet argent appartient ensuite au propriétaire du coffre.'), findsOneWidget);
    expect(find.textContaining('La veille, vous êtes prévenu si votre épargne ne suffit pas.'), findsOneWidget);
  });

  testWidgets('liste des coffres : partagés avec moi, et rejoindre avec un code', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(const VaultsScreen(), () => _compte(coffres: [_monCoffre()], rejoints: [_rejoint])));
    await tester.pumpAndSettle();
    expect(find.text('Partagés avec moi'), findsOneWidget);
    expect(find.text('Mariage de Léa'), findsOneWidget);
    expect(find.text('Vous avez versé ${fcfa(15000)}.'), findsOneWidget);
    expect(find.text('Rejoindre un coffre partagé'), findsOneWidget);
  });

  testWidgets('sans coffre à soi : les coffres partagés restent visibles', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(const VaultsScreen(), () => _compte(rejoints: [_rejoint])));
    await tester.pumpAndSettle();
    expect(find.text('Partagés avec moi'), findsOneWidget);
    expect(find.text('Créer mon premier coffre'), findsOneWidget);
  });

  testWidgets('rejoindre un coffre : code, aperçu et règles, puis la page du coffre', (tester) async {
    await _grand(tester);
    var rejoint = false;
    await tester.pumpWidget(_app(const RejoindreCoffreScreen(), () => _compte(rejoints: [if (rejoint) _rejoint])));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('champ-code-coffre')), 'abcd 2345');
    await tester.tap(find.text('Voir le coffre'));
    await tester.pumpAndSettle();
    expect(serveur.appels, ['apercu:ABCD2345']);
    expect(find.text('Mariage de Léa'), findsOneWidget);
    expect(find.text('Coffre d’Awa M.'), findsOneWidget);
    expect(find.textContaining('lui seul peut le retirer'), findsOneWidget);
    rejoint = true;
    await tester.tap(find.text('Rejoindre ce coffre'));
    await tester.pumpAndSettle();
    expect(serveur.appels.last, 'rejoindre:ABCD2345');
    expect(find.textContaining('Vous participez au coffre d’Awa M.'), findsOneWidget);
    expect(find.text('Verser dans ce coffre'), findsOneWidget);
  });

  testWidgets('nouveau coffre bloqué : le taux de l’établissement est annoncé', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(const NouveauCoffreScreen(), () => _compte(taux: 3.5)));
    await tester.pumpAndSettle();
    expect(find.textContaining('Rapporte 3,5 % par an'), findsOneWidget);
    await tester.ensureVisible(find.text('Bloquer jusqu’à la date'));
    await tester.tap(find.text('Bloquer jusqu’à la date'));
    await tester.pumpAndSettle();
    expect(find.textContaining('environ ${fcfa(3500)} sur un an pour ${fcfa(100000)}'), findsOneWidget);
  });
}
