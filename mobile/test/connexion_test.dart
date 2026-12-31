import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/core/widgets/anti_robot.dart';
import 'package:ntemo_mobile/core/widgets/champ_mot_de_passe.dart';
import 'package:ntemo_mobile/core/widgets/formulaire_marque.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/screens/auth/connexion_screen.dart';
import 'package:ntemo_mobile/screens/auth/inscription_screen.dart';
import 'package:ntemo_mobile/services/regles.dart';

// Connexion sans SMS (décision du 09/12/2026) : numéro + mot de passe ou Google, et le test
// « je ne suis pas un robot ». Ici, tout ce qui est refusé AVANT d'appeler le serveur.

Widget _app(Widget ecran) => NtemoApp(home: ecran, portee: (nav) => nav);

/// Champ de saisie d'un ChampMotDePasse, par son libellé.
Finder _mdp(String libelle) =>
    find.descendant(of: find.byWidgetPredicate((w) => w is ChampMotDePasse && w.libelle == libelle), matching: find.byType(TextFormField));

/// Champ de saisie d'un ChampMarque, par son libellé.
Finder _champ(String libelle) =>
    find.descendant(of: find.byWidgetPredicate((w) => w is ChampMarque && w.libelle == libelle), matching: find.byType(TextFormField));

/// Remplace le widget Cloudflare : une case « Je ne suis pas un robot ».
void _robotDeTest() {
  AntiRobot.remplacement = (action, surJeton) => _CaseRobot(action: action, surJeton: surJeton);
}

class _CaseRobot extends StatefulWidget {
  final String action;
  final ValueChanged<String?> surJeton;
  const _CaseRobot({required this.action, required this.surJeton});
  @override
  State<_CaseRobot> createState() => _CaseRobotState();
}

class _CaseRobotState extends State<_CaseRobot> {
  bool _coche = false;
  @override
  Widget build(BuildContext context) => CheckboxListTile(
    value: _coche,
    title: Text('Je ne suis pas un robot (${widget.action})'),
    onChanged: (v) {
      setState(() => _coche = v ?? false);
      widget.surJeton(_coche ? 'jeton-test' : null);
    },
  );
}

const _documents = {
  'CGU': DocumentLegal(id: 'cgu-1', type: 'CGU', version: '1', titre: 'Conditions générales', contenu: 'Texte'),
  'CONFIDENTIALITE': DocumentLegal(id: 'conf-1', type: 'CONFIDENTIALITE', version: '1', titre: 'Confidentialité', contenu: 'Texte'),
};
Future<Map<String, DocumentLegal>> _charger() async => _documents;

Future<void> _grand(WidgetTester tester) async {
  await tester.binding.setSurfaceSize(const Size(420, 3000));
  addTearDown(() => tester.binding.setSurfaceSize(null));
}

void main() {
  setUp(_robotDeTest);
  tearDown(() => AntiRobot.remplacement = null);

  group('règles de saisie', () {
    test('numéro mobile MTN ou Airtel seulement', () {
      expect(normaliserMobile('06 123 45 67'), '+242061234567');
      expect(normaliserMobile('+242 05 555 12 34'), '+242055551234');
      expect(normaliserMobile('22 123 45 67'), isNull, reason: 'fixe : pas de mobile money');
      expect(normaliserMobile('07 123 45 67'), isNull);
    });

    test('mot de passe : 8 caractères, une lettre et un chiffre', () {
      expect(erreurMotDePasse('Mangue2026'), isNull);
      expect(erreurMotDePasse('court1'), contains('8 caractères'));
      expect(erreurMotDePasse('sanschiffre'), contains('chiffre'));
      expect(erreurMotDePasse('12345678'), contains('lettre'));
    });
  });

  testWidgets('connexion : numéro invalide, puis robot non vérifié, refusés avant tout appel', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(const ConnexionScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Continuer avec Google'), findsOneWidget);
    expect(find.textContaining('Je ne suis pas un robot (connexion)'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('champ-telephone')), '07 123');
    await tester.tap(find.widgetWithText(FilledButton, 'Se connecter'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Numéro invalide'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('champ-telephone')), '06 123 45 67');
    await tester.enterText(_mdp('Mot de passe'), 'Mangue2026');
    await tester.tap(find.widgetWithText(FilledButton, 'Se connecter'));
    await tester.pumpAndSettle();
    expect(find.textContaining('pas un robot'), findsWidgets);
    expect(find.textContaining('Confirmez d’abord'), findsOneWidget);
  });

  testWidgets('inscription guidée : progression, retour et validation avant la création du compte', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(InscriptionScreen(charger: _charger, onRetour: () {})));
    await tester.pumpAndSettle();
    expect(find.text('Continuer avec Google'), findsOneWidget);
    expect(find.textContaining('Étape 1 sur 3', findRichText: true), findsOneWidget);
    expect(find.byType(ChampMotDePasse), findsNothing);
    expect(find.textContaining('Je ne suis pas un robot (inscription)'), findsNothing);
    expect(find.text('Nom'), findsNothing);

    final continuer = find.widgetWithText(FilledButton, 'Continuer');
    await tester.tap(continuer);
    await tester.pumpAndSettle();
    expect(find.text('Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).'), findsOneWidget);
    expect(find.text('Champ obligatoire'), findsOneWidget);

    await tester.enterText(_champ('Numéro de téléphone'), '06 123 45 67');
    await tester.enterText(_champ('Prénom'), 'Awa');
    await tester.tap(continuer);
    await tester.pumpAndSettle();
    expect(find.text('Indiquez votre date de naissance.'), findsOneWidget);

    await tester.tap(find.text('Choisir la date'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '12/05/1990');
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    await tester.tap(continuer);
    await tester.pumpAndSettle();
    expect(find.textContaining('Étape 2 sur 3', findRichText: true), findsOneWidget);

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Awa'), findsOneWidget);
    expect(tester.widget<TextFormField>(_champ('Numéro de téléphone')).controller!.text, '06 123 45 67');
    await tester.tap(continuer);
    await tester.pumpAndSettle();
    await tester.enterText(_mdp('Mot de passe'), 'court');
    await tester.enterText(_mdp('Confirmez le mot de passe'), 'autre');
    await tester.tap(continuer);
    await tester.pumpAndSettle();
    expect(find.text('Au moins 8 caractères.'), findsOneWidget);
    expect(find.text('Les deux mots de passe sont différents.'), findsOneWidget);
    await tester.enterText(_mdp('Mot de passe'), 'Mangue2026');
    await tester.enterText(_mdp('Confirmez le mot de passe'), 'Mangue2026');
    await tester.tap(continuer);
    await tester.pumpAndSettle();
    expect(find.textContaining('Étape 3 sur 3', findRichText: true), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Créer mon compte'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Lisez et acceptez'), findsOneWidget);

    await tester.tap(find.descendant(of: find.byKey(const Key('accepter-CGU')), matching: find.byType(Checkbox)));
    await tester.tap(find.descendant(of: find.byKey(const Key('accepter-CONFIDENTIALITE')), matching: find.byType(Checkbox)));
    await tester.tap(find.widgetWithText(FilledButton, 'Créer mon compte'));
    await tester.pumpAndSettle();
    expect(find.text('Confirmez que vous n’êtes pas un robot.'), findsOneWidget);

    // Robot vérifié : le client relit son numéro ; « Modifier » ne crée rien.
    await tester.tap(find.textContaining('Je ne suis pas un robot (inscription)'));
    await tester.tap(find.widgetWithText(FilledButton, 'Créer mon compte'));
    await tester.pumpAndSettle();
    expect(find.text('Vérifiez votre numéro'), findsOneWidget);
    expect(find.descendant(of: find.byType(AlertDialog), matching: find.text('+242 06 123 45 67')), findsOneWidget);
    await tester.tap(find.text('Modifier'));
    await tester.pumpAndSettle();
    expect(find.text('Vérifiez votre numéro'), findsNothing);
    expect(find.widgetWithText(FilledButton, 'Créer mon compte'), findsOneWidget);
  });

  testWidgets('inscription : code de parrainage facultatif, affiché à la demande', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(InscriptionScreen(charger: _charger)));
    await tester.pumpAndSettle();
    expect(find.text('Code de parrainage'), findsNothing);
    await tester.tap(find.text('J’ai un code de parrainage'));
    await tester.pumpAndSettle();
    expect(find.text('Code de parrainage'), findsOneWidget);
  });

  testWidgets('inscription après Google : pas de mot de passe, le numéro est demandé', (tester) async {
    await _grand(tester);
    await tester.pumpWidget(_app(InscriptionScreen(emailGoogle: 'awa@example.com', charger: _charger)));
    await tester.pumpAndSettle();
    expect(find.textContaining('Étape 1 sur 2', findRichText: true), findsOneWidget);
    expect(find.text('Connecté avec Google : awa@example.com'), findsOneWidget);
    expect(find.text('Numéro de téléphone'), findsOneWidget);
    expect(find.text('Annuler'), findsOneWidget);
    expect(find.byType(ChampMotDePasse), findsNothing);
    expect(find.text('Continuer avec Google'), findsNothing);
  });

  testWidgets('sans conditions publiées : inscriptions fermées, pas de formulaire ; « Vérifier à nouveau » recharge', (tester) async {
    await _grand(tester);
    var appels = 0;
    var publies = false;
    Future<Map<String, DocumentLegal>> charger() async {
      appels++;
      return publies ? _charger() : const {};
    }

    await tester.pumpWidget(_app(InscriptionScreen(charger: charger, onConnexion: () {})));
    await tester.pumpAndSettle();
    expect(find.text('Les inscriptions ouvrent très bientôt'), findsOneWidget);
    expect(find.textContaining('Connectez-vous dès maintenant'), findsOneWidget);
    expect(find.textContaining('Se connecter', findRichText: true), findsOneWidget);
    expect(find.text('Créer mon compte'), findsNothing);

    // Les conditions viennent d'être publiées : le client vérifie sans quitter l'écran.
    publies = true;
    await tester.tap(find.text('Vérifier à nouveau'));
    await tester.pumpAndSettle();
    expect(appels, 2);
    expect(find.text('Les inscriptions ouvrent très bientôt'), findsNothing);
    expect(find.text('Continuer'), findsOneWidget);
  });
}
