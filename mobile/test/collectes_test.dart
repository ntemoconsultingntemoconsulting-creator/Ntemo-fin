import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/collecte.dart';
import 'package:ntemo_mobile/screens/collectes/collecte_detail_screen.dart';
import 'package:ntemo_mobile/screens/collectes/contribuer_screen.dart';
import 'package:ntemo_mobile/screens/collectes/demande_retrait_screen.dart';
import 'package:ntemo_mobile/screens/collectes/nouvelle_collecte_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/partage_whatsapp.dart';
import 'package:ntemo_mobile/services/regles.dart';
import 'package:ntemo_mobile/services/session.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia', telephone: '', niveauKyc: 2, statut: 'ACTIF', numeroCompte: 'EMFD-001');
const _compte = CompteClient(ouvert: true, numero: 'EMFD-001', solde: 50000);

Future<void> _grand(WidgetTester tester) async {
  await tester.binding.setSurfaceSize(const Size(420, 2400));
  addTearDown(() => tester.binding.setSurfaceSize(null));
}

Widget _app(Widget ecran) {
  final argent = ArgentClient(source: () async => _compte)..compte = _compte;
  return NtemoApp(home: ecran, portee: (nav) => SessionClient(fiche: _fiche, child: ArgentPortee(argent: argent, child: nav)));
}

const _retraitAValider = RetraitCollecte(
  id: 'ret-0123456789abcdef',
  montant: 100000,
  commission: 1000,
  motif: 'Location de la salle',
  beneficiaire: 'Nadia MOBILE',
  statut: 'VALIDE_TRESORIER',
  validations: [ValidationRetraitCollecte(nom: 'Nadia MOBILE', role: 'TRESORIER')],
  aDecider: true,
);

Collecte _collecte({String role = 'TRESORIER', int? total = 250000, List<RetraitCollecte> retraits = const [], bool peutRetirer = true}) => Collecte(
      id: 'col-0123456789abcdef',
      titre: 'Mariage de Grâce',
      categorie: 'MARIAGE',
      statut: 'OUVERTE',
      ouverte: true,
      createurNom: 'Nadia MOBILE',
      tresorier: 'Nadia MOBILE',
      validateur: 'Paul NGOMA',
      role: role,
      objectif: 500000,
      codeInvitation: 'K7MP2QXA',
      tauxCommission: 1,
      total: total,
      progression: total == null ? null : (total * 100 / 500000).round(),
      solde: role == 'CONTRIBUTEUR' ? null : 250000,
      nbContributeurs: 4,
      mesContributions: 20000,
      contributions: const [
        ContributionCollecte(nom: 'Anonyme', montant: 50000, anonyme: true),
        ContributionCollecte(nom: 'Nadia MOBILE', montant: 20000, moi: true),
      ],
      retraits: retraits,
      peutRetirer: peutRetirer,
      peutCloturer: role == 'TRESORIER',
    );

void main() {
  test('commission d’un retrait : arrondie au franc, comme le serveur', () {
    expect(commissionRetrait(100000, 1), 1000);
    expect(commissionRetrait(12345, 1), 123);
    expect(commissionRetrait(150, 1.5), 2);
  });

  test('lecture de la réponse du serveur', () {
    final c = Collecte.depuis({
      'id': 'col-1',
      'titre': 'Deuil',
      'categorie': 'DEUIL',
      'statut': 'OUVERTE',
      'ouverte': true,
      'role': 'VALIDATEUR',
      'code_invitation': 'ABCDEFGH',
      'total': null,
      'retraits': [
        {'id': 'ret-1', 'montant': 5000, 'commission': 50, 'statut': 'VALIDE_TRESORIER', 'a_decider': true, 'validations': [{'nom': 'A', 'role': 'TRESORIER'}]},
      ],
    });
    expect(c.estValidateur, isTrue);
    expect(c.total, isNull);
    expect(c.aDecider.single.validations.single.role, 'TRESORIER');
    expect(c.retraitEnCours?.id, 'ret-1');
  });

  testWidgets('trésorier : total, objectif, code à partager, disponible et demande de retrait', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(CollecteDetailScreen(collecte: _collecte(), nouvelle: true)));
    await tester.pumpAndSettle();
    expect(find.text('Collecte créée. Partagez son code avec vos proches.'), findsOneWidget);
    expect(find.textContaining('collectés sur 500'), findsOneWidget);
    expect(find.text('K7MP2QXA'), findsOneWidget);
    expect(find.text('Disponible'), findsOneWidget);
    expect(find.text('Demander un retrait'), findsOneWidget);
    expect(find.text('Clore la collecte'), findsOneWidget);
    expect(find.text('Anonyme'), findsOneWidget);
    expect(find.text('Contribuer'), findsOneWidget);
  });

  testWidgets('validateur : le retrait à valider, avec Approuver et Refuser', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(CollecteDetailScreen(collecte: _collecte(role: 'VALIDATEUR', retraits: const [_retraitAValider], peutRetirer: false), actualiser: false)));
    await tester.pumpAndSettle();
    expect(find.text('Retrait à valider'), findsOneWidget);
    // Dans la carte à valider et dans la liste des retraits.
    expect(find.text('Location de la salle'), findsNWidgets(2));
    expect(find.text('Approuver'), findsOneWidget);
    expect(find.text('Refuser'), findsOneWidget);
    expect(find.text('Demander un retrait'), findsNothing);
    expect(find.text('Clore la collecte'), findsNothing);
  });

  testWidgets('contributeur, total masqué : seulement ce qu’il a donné, ni solde ni retrait', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(CollecteDetailScreen(collecte: _collecte(role: 'CONTRIBUTEUR', total: null, peutRetirer: false), actualiser: false)));
    await tester.pumpAndSettle();
    expect(find.textContaining('le total n’est pas affiché'), findsOneWidget);
    expect(find.text('Disponible'), findsNothing);
    expect(find.text('Demander un retrait'), findsNothing);
    expect(find.text('Vous avez donné'), findsOneWidget);
  });

  testWidgets('demande de retrait : maximum calculé avec la commission, montant trop élevé refusé avant tout appel', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(DemandeRetraitScreen(collecte: _collecte())));
    await tester.pumpAndSettle();
    // 250 000 disponibles, 1 % de commission : 247 524 nets au plus (247 524 + 2 475 = 249 999).
    expect(find.text(fcfa(247524)), findsOneWidget);
    await tester.enterText(find.byType(TextField).first, '248000');
    await tester.pump();
    expect(find.textContaining('dont ${fcfa(2480)} de commission'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, 'Salle');
    await tester.tap(find.text('Envoyer au validateur'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Au plus ${fcfa(247524)}'), findsOneWidget);
  });

  testWidgets('contribution : montant au-delà de l’épargne refusé avant le code PIN', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(ContribuerScreen(collecte: _collecte(role: 'CONTRIBUTEUR'))));
    await tester.pumpAndSettle();
    expect(find.text('Pour la collecte'), findsOneWidget);
    expect(find.text('Mariage de Grâce'), findsOneWidget);
    expect(find.textContaining('Disponible sur votre épargne : ${fcfa(50000)}'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '60000');
    await tester.tap(find.widgetWithText(FilledButton, 'Contribuer').hitTestable().last);
    await tester.pumpAndSettle();
    expect(find.textContaining('Solde insuffisant'), findsOneWidget);
    expect(find.textContaining('Saisissez votre code PIN'), findsNothing);
  });

  testWidgets('création : arbre d’accessibilité valide, numéro du validateur vérifié avant tout appel', (tester) async {
    // Lecteur d'écran actif : un champ avec préfixe dans un MergeSemantics faisait échouer
    // une assertion de Flutter (vue dans le parcours e2e).
    final semantique = tester.ensureSemantics();
    await _grand(tester);
    await tester.pumpWidget(_app(const NouvelleCollecteScreen()));
    await tester.pumpAndSettle();
    // Le champ lui-même porte le libellé (le texte au-dessus n'est pas relu une seconde fois).
    expect(find.bySemanticsLabel(RegExp(r'^Numéro du validateur')), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).first, 'Mariage de Grâce');
    final validateur = find.byWidgetPredicate((w) => w is TextField && w.decoration?.prefixText == '+242 ');
    await tester.enterText(validateur, '07 123');
    await tester.tap(find.text('Créer la collecte'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Numéro MTN ou Airtel à 9 chiffres'), findsOneWidget);
    expect(tester.takeException(), isNull);
    semantique.dispose();
  });

  testWidgets('WhatsApp : invitation à la collecte, message copié quand le partage est impossible', (tester) async {
    await _grand(tester);
    final envois = <String>[];
    PartageWhatsApp.deTest = (texte, telephone) async {
      envois.add(texte);
      return IssuePartage.copie;
    };
    addTearDown(() => PartageWhatsApp.deTest = null);
    await tester.pumpWidget(_app(CollecteDetailScreen(collecte: _collecte(), actualiser: false)));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Inviter sur WhatsApp'));
    await tester.tap(find.text('Inviter sur WhatsApp'));
    await tester.pumpAndSettle();
    expect(envois.single, contains('« Mariage de Grâce »'));
    expect(envois.single, contains(fcfa(500000)));
    expect(envois.single, contains('K7MP2QXA'));
    expect(find.text('Message copié : collez-le dans WhatsApp ou dans un SMS.'), findsOneWidget);
  });
}
