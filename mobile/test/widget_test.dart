import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/core/widgets/marque.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/core/widgets/anti_robot.dart';
import 'package:ntemo_mobile/models/argent.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/navigation/main_navigation.dart';
import 'package:ntemo_mobile/screens/auth/presentation_screen.dart';
import 'package:ntemo_mobile/screens/identity/identity_screen.dart';
import 'package:ntemo_mobile/screens/security/security_screen.dart';
import 'package:ntemo_mobile/models/securite.dart';
import 'package:ntemo_mobile/screens/vaults/coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/montant_coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/nouveau_coffre_screen.dart';
import 'package:ntemo_mobile/screens/vaults/vaults_screen.dart';
import 'package:ntemo_mobile/screens/argent/historique_screen.dart';
import 'package:ntemo_mobile/screens/profil/abonnement_screen.dart';
import 'package:ntemo_mobile/models/offre.dart';
import 'package:ntemo_mobile/screens/argent/operation_argent_screen.dart';
import 'package:ntemo_mobile/services/argent_client.dart';
import 'package:ntemo_mobile/services/regles.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/tontines_suivi.dart';
import 'package:ntemo_mobile/models/tontine.dart';

const _fiche = FicheClient(
  uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia Grâce',
  telephone: '+242 06 123 45 67', niveauKyc: 1, statut: 'EN_INSCRIPTION',
  dateNaissance: '1994-03-08', ville: 'Brazzaville',
);
// Inscrit avec le formulaire court : ni établissement ni nom, seulement prénom et date de naissance.
const _nouveau = FicheClient(uid: 'u2', emfId: '', nom: '', prenoms: 'Awa', telephone: '+242 06 765 43 21', niveauKyc: 1, statut: 'EN_INSCRIPTION', dateNaissance: '1990-05-12');
const _emfDeTest = [
  EmfPublic(id: 'emf-demo', sigle: 'EMFD', raisonSociale: 'EMF Démo'),
  EmfPublic(id: 'emf-autre', sigle: 'EMFA', raisonSociale: 'EMF Autre'),
  EmfPublic(id: 'emf-essai', sigle: 'EMFE', raisonSociale: 'Caisse d’Essai', ville: 'Pointe-Noire'),
];

Widget _app(Widget ecran, {FicheClient fiche = _fiche, List<DossierKyc> dossiers = const [], CompteClient? compte}) {
  final argent = ArgentClient(source: () async => compte ?? const CompteClient(ouvert: false));
  if (compte != null) argent.compte = compte;
  return NtemoApp(
    home: ecran,
    portee: (nav) => SessionClient(
      fiche: fiche,
      dossiers: dossiers,
      child: ArgentPortee(argent: argent, child: TontinesPortee(suivi: TontinesSuivi(source: () async => const TontinesClient()), child: nav)),
    ),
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

final _maison = CoffreClient(id: 'k1', nom: 'Maison', categorie: 'MAISON', objectif: 10000, dateCible: DateTime(2027, 6, 30), bloque: true, libre: false, solde: 2500);
final _voyage = CoffreClient(id: 'k2', nom: 'Voyage', categorie: 'VOYAGE', solde: 500);
CompteClient _avecCoffres(List<CoffreClient> coffres, {int? limite = 3}) => CompteClient(
      ouvert: true,
      numero: 'EMFD-001',
      solde: 12500,
      coffres: coffres.fold(0, (s, k) => s + k.solde),
      listeCoffres: coffres,
      conditionsCoffres: ConditionsCoffres(delaiJours: 7, fraisPct: 2.5, limite: limite),
    );

void main() {
  testWidgets('visiteur : Passer mène à la création du compte, puis connexion, mot de passe oublié et retours', (tester) async {
    AntiRobot.remplacement = (_, surJeton) => const SizedBox();
    addTearDown(() => AntiRobot.remplacement = null);
    await tester.pumpWidget(_app(const AccueilVisiteur()));
    expect(find.text('Épargnez selon vos objectifs'), findsOneWidget);
    expect(find.text('J’ai déjà un compte'), findsNothing);
    expect(find.text('Commencer'), findsNothing);
    await tester.tap(find.text('Passer'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Créez votre', findRichText: true), findsOneWidget);
    final connexion = find.text('Déjà un compte ? Se connecter');
    await tester.scrollUntilVisible(connexion, 160, scrollable: find.byType(Scrollable).first);
    await tester.tap(connexion);
    await tester.pumpAndSettle();
    expect(find.text('Se connecter'), findsWidgets);
    await tester.scrollUntilVisible(find.text('Continuer avec Google'), 150, scrollable: find.byType(Scrollable).first);
    expect(find.text('Continuer avec Google'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Pas encore de compte ? Créer mon compte'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('Pas encore de compte ? Créer mon compte'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Mot de passe oublié ?'), -200, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Mot de passe oublié ?'));
    await tester.pumpAndSettle();
    expect(find.text('Mot de passe oublié'), findsOneWidget);
    await tester.tap(find.byTooltip('Retour'));
    await tester.pumpAndSettle();
    expect(find.text('Mot de passe oublié ?'), findsOneWidget);
    await tester.tap(find.byTooltip('Retour'));
    // Les illustrations bougent sans fin : on avance le temps au lieu d'attendre la fin des animations.
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Passer'), findsOneWidget);
  });

  testWidgets('pages d’accueil : flèche, glissement, puis « Commencer » sur la dernière page', (tester) async {
    AntiRobot.remplacement = (_, surJeton) => const SizedBox();
    addTearDown(() => AntiRobot.remplacement = null);
    await tester.pumpWidget(_app(const AccueilVisiteur()));
    Future<void> attendre() async {
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 300));
      }
    }
    expect(find.bySemanticsLabel('Page 1 sur 3'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Page suivante'));
    await attendre();
    expect(find.text('Tontines et collectes en toute transparence'), findsOneWidget);
    expect(find.bySemanticsLabel('Page 2 sur 3'), findsOneWidget);
    await tester.fling(find.text('Tontines et collectes en toute transparence'), const Offset(-400, 0), 1500);
    await attendre();
    expect(find.text('Dépôts et retraits sécurisés'), findsOneWidget);
    expect(find.textContaining('établissement de microfinance agréé'), findsOneWidget);
    // Dernière page : plus de « Passer » ni de flèche, le grand bouton « Commencer ».
    expect(find.text('Passer'), findsNothing);
    expect(find.bySemanticsLabel('Page suivante'), findsNothing);
    await tester.tap(find.text('Commencer'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Créez votre', findRichText: true), findsOneWidget);
  });

  for (final (largeur, hauteur) in const [(320.0, 568.0), (360.0, 780.0), (412.0, 915.0)]) {
    testWidgets('pages d’accueil sans débordement sur un écran de $largeur × $hauteur', (tester) async {
      tester.view.physicalSize = Size(largeur * 3, hauteur * 3);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(_app(const AccueilVisiteur()));
      for (var i = 0; i < 3; i++) {
        for (var k = 0; k < 4; k++) {
          await tester.pump(const Duration(milliseconds: 300));
        }
        expect(tester.takeException(), isNull);
        if (i < 2) await tester.tap(find.bySemanticsLabel('Page suivante'));
      }
      for (var k = 0; k < 4; k++) {
        await tester.pump(const Duration(milliseconds: 300));
      }
      expect(find.text('Commencer'), findsOneWidget);
    });
  }

  testWidgets('lancement : l’écran reste affiché 5 secondes, puis laisse la place', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Lancement(child: Text('Suite'))));
    // Tant que le logo n'est pas chargé, l'écran reste blanc : jamais de logo qui apparaît en retard.
    expect(find.text('Chargement…'), findsNothing);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 500)));
    await tester.pump();
    expect(find.text('Chargement…'), findsOneWidget);
    expect(find.byType(Image), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 4900));
    expect(find.text('Suite'), findsNothing);
    expect(find.text('Chargement…'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 200));
    await tester.pumpAndSettle();
    expect(find.text('Suite'), findsOneWidget);
    expect(find.text('Chargement…'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('chargement : logo, nom et barre, sans débordement', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: ChargementMarque()));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('Chargement…'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('accueil : prénom et invitation à vérifier son identité', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation()));
    expect(find.text('Bonjour'), findsOneWidget);
    expect(find.text('Nadia'), findsOneWidget);
    expect(find.text('Ouvrez votre compte d’épargne'), findsOneWidget);
    expect(find.text('Ouvrir'), findsOneWidget);
    expect(find.text('Solde total épargné'), findsNothing);
    expect(find.text('Déposer'), findsNothing);
  });

  testWidgets('accueil : dossier en examen, puis compte ouvert', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation(), dossiers: [const DossierKyc(id: 'd1', niveauDemande: 2, statut: 'SOUMIS')]));
    expect(find.text('Dossier en cours d’examen'), findsOneWidget);

    await tester.pumpWidget(_app(const MainNavigation(), fiche: _ouvert, compte: _compte));
    expect(find.text('Ouvrez votre compte d’épargne'), findsNothing);
    expect(find.textContaining('EMFD-001'), findsOneWidget);
  });

  testWidgets('accueil → identité : l’écran ouvert par-dessus lit la session', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation()));
    await tester.tap(find.text('Ouvrir'));
    await tester.pumpAndSettle();
    expect(find.text('Vérifier mon identité (niveau 2)'), findsOneWidget);
  });

  testWidgets('identité (niveau 2) : d’abord établissement et identité, puis pièce et photos', (tester) async {
    IdentityScreen.emfDeTest = () async => _emfDeTest;
    addTearDown(() => IdentityScreen.emfDeTest = null);
    await tester.binding.setSurfaceSize(const Size(420, 3000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const IdentityScreen(), fiche: _nouveau));
    await tester.pumpAndSettle();
    expect(find.text('Étape 1 sur 2 · Vos informations'), findsOneWidget);
    expect(find.text('Votre établissement'), findsOneWidget);
    for (final champ in ['Nom', 'Prénoms', 'Date de naissance', 'Ville', 'Quartier (facultatif)', 'Profession (facultatif)']) {
      expect(find.text(champ), findsOneWidget, reason: champ);
    }
    expect(find.text('Recto de la pièce'), findsNothing);

    // Prénom et date de naissance repris de l'inscription ; nom et établissement exigés.
    expect(find.text('Awa'), findsOneWidget);
    expect(find.text('12/05/1990'), findsOneWidget);
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    expect(find.text('Champ obligatoire'), findsOneWidget, reason: 'nom');
    await tester.enterText(find.byType(TextFormField).first, 'koumba'); // Nom
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    expect(find.text('Choisissez votre établissement.'), findsOneWidget);

    // Une carte par établissement ouvert ; un toucher la choisit.
    expect(find.byType(CarteEtablissement), findsNWidgets(3));
    expect(find.text('Caisse d’Essai · Pointe-Noire'), findsOneWidget);
    await tester.tap(find.text('EMFD'));
    await tester.pumpAndSettle();
    expect(tester.widget<CarteEtablissement>(find.byType(CarteEtablissement).first).choisi, isTrue);
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    expect(find.text('Étape 2 sur 2 · Votre pièce et vos photos'), findsOneWidget);
    expect(find.textContaining('Awa KOUMBA'), findsOneWidget);
    for (final photo in ['Recto de la pièce', 'Verso de la pièce', 'Selfie']) {
      expect(find.text(photo), findsOneWidget);
    }
    expect(find.text('Justificatif de domicile'), findsNothing);

    // « Modifier » revient aux informations, sans rien perdre.
    await tester.tap(find.text('Modifier'));
    await tester.pumpAndSettle();
    expect(find.text('koumba'), findsOneWidget);
  });

  testWidgets('identité : aucun établissement ouvert, « Continuer » bloqué et « Réessayer » recharge', (tester) async {
    var ouverts = <EmfPublic>[];
    IdentityScreen.emfDeTest = () async => ouverts;
    addTearDown(() => IdentityScreen.emfDeTest = null);
    await tester.binding.setSurfaceSize(const Size(420, 3000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const IdentityScreen(), fiche: _nouveau));
    await tester.pumpAndSettle();
    expect(find.text('Ouverture des comptes très bientôt'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Continuer')).onPressed, isNull);

    // L'établissement vient d'être activé : « Réessayer » l'affiche, déjà choisi.
    ouverts = [_emfDeTest.first];
    await tester.tap(find.text('Réessayer'));
    await tester.pumpAndSettle();
    expect(find.text('Ouverture des comptes très bientôt'), findsNothing);
    expect(tester.widget<CarteEtablissement>(find.byType(CarteEtablissement)).choisi, isTrue);
    expect(find.textContaining('seul établissement ouvert'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Continuer')).onPressed, isNotNull);
  });

  testWidgets('identité : liste des établissements illisible, message et « Réessayer »', (tester) async {
    IdentityScreen.emfDeTest = () async => throw Exception('hors ligne');
    addTearDown(() => IdentityScreen.emfDeTest = null);
    await tester.binding.setSurfaceSize(const Size(420, 3000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const IdentityScreen(), fiche: _nouveau));
    await tester.pumpAndSettle();
    expect(find.text('Liste indisponible'), findsOneWidget);
    expect(find.text('Réessayer'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Continuer')).onPressed, isNull);
  });

  testWidgets('identité : formulaire avec les photos de la CNI', (tester) async {
    IdentityScreen.emfDeTest = () async => [_emfDeTest.first];
    addTearDown(() => IdentityScreen.emfDeTest = null);
    await tester.pumpWidget(_app(const IdentityScreen()));
    await tester.pumpAndSettle();
    // Fiche déjà complète et un seul établissement : l'étape 1 est pré-remplie.
    await tester.ensureVisible(find.text('Continuer'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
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

  testWidgets('identité : suivi du dossier en trois temps et photos comptées', (tester) async {
    await tester.pumpWidget(_app(const IdentityScreen(), dossiers: [const DossierKyc(id: 'd1', niveauDemande: 2, statut: 'SOUMIS')]));
    expect(find.text('Mon identité'), findsOneWidget);
    expect(find.text('NIVEAU 1'), findsOneWidget);
    for (final e in ['Envoyé', 'En examen', 'Décision']) {
      expect(find.text(e), findsOneWidget, reason: e);
    }

    IdentityScreen.emfDeTest = () async => [_emfDeTest.first];
    addTearDown(() => IdentityScreen.emfDeTest = null);
    await tester.pumpWidget(_app(const IdentityScreen(), fiche: _nouveau));
    await tester.pumpAndSettle();
    expect(find.text('Avant de commencer'), findsOneWidget);
    expect(find.text('Votre identité'), findsOneWidget);
  });

  testWidgets('sécurité : protections comptées, appareils et alertes', (tester) async {
    SecurityScreen.securiteDeTest = () async => SecuriteCompte(
          etat: const EtatSecurite(pinDefini: true, pinLongueur: 4),
          appareils: [
            AppareilClient(id: 'a1', nom: 'Tecno Spark', plateforme: 'android', actuel: true, dernierLe: DateTime(2026, 12, 30, 9)),
            AppareilClient(id: 'a2', nom: 'Navigateur Chrome', plateforme: 'web', dernierLe: DateTime(2026, 12, 20, 18, 5)),
          ],
          connexions: [
            ConnexionClient(type: 'NOUVEL_APPAREIL', appareil: 'Navigateur Chrome', date: DateTime(2026, 12, 20, 18, 5)),
            ConnexionClient(type: 'OUVERTURE_PIN', appareil: 'Tecno Spark', date: DateTime(2026, 12, 30, 9)),
          ],
        );
    addTearDown(() => SecurityScreen.securiteDeTest = null);
    await tester.binding.setSurfaceSize(const Size(420, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const SecurityScreen(), fiche: _ouvert));
    await tester.pumpAndSettle();
    expect(find.text('Protection à renforcer'), findsOneWidget);
    expect(find.text('2 protections sur 3'), findsOneWidget);
    expect(find.textContaining('1 alerte récente'), findsOneWidget);
    expect(find.text('Tecno Spark (cet appareil)'), findsOneWidget);
    expect(find.text('Déconnecter'), findsOneWidget, reason: 'seul l’autre appareil se déconnecte');
    expect(find.text('Nouvel appareil'), findsOneWidget);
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

  testWidgets('accueil : montants masqués à la demande ; Déposer et Retirer sur la carte du solde', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation(), fiche: _ouvert, compte: _compte));
    expect(find.text('Déposer'), findsOneWidget);
    expect(find.text('Retirer'), findsOneWidget);
    await tester.tap(find.byTooltip('Masquer les montants'));
    await tester.pump();
    expect(find.text('15\u202f500\u00a0FCFA'), findsNothing);
    expect(find.text('••••• FCFA'), findsNWidgets(3));
    await tester.tap(find.byTooltip('Afficher les montants'));
    await tester.pump();
    expect(find.text('15\u202f500\u00a0FCFA'), findsOneWidget);
  });

  testWidgets('navigation : quatre onglets et « + » ; Profil (par l’avatar) regroupe identité, historique, sécurité, textes et déconnexion', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2200));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const MainNavigation(), fiche: _ouvert, compte: _compte));
    for (final onglet in ['Accueil', 'Coffres', 'Tontines', 'Collectes']) {
      expect(find.widgetWithText(BarreOnglets, onglet), findsOneWidget, reason: onglet);
    }
    expect(find.widgetWithText(BarreOnglets, 'Profil'), findsNothing);
    expect(find.byTooltip('Plus d’options'), findsNothing);
    // Le « + » ouvre les actions rapides.
    await tester.tap(find.bySemanticsLabel('Actions rapides'));
    await tester.pumpAndSettle();
    for (final action in ['Déposer', 'Retirer', 'Nouveau coffre', 'Rejoindre une tontine', 'Créer une collecte']) {
      expect(find.descendant(of: find.byType(BottomSheet), matching: find.text(action)), findsOneWidget, reason: action);
    }
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Ouvrir le profil'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Retour'), findsOneWidget);
    expect(find.text('Nadia MOBILE'), findsOneWidget);
    expect(find.text('Identité vérifiée'), findsOneWidget);
    expect(find.text('Compte d’épargne'), findsOneWidget);
    expect(find.text('EMFD-001'), findsOneWidget);
    expect(find.byTooltip('Copier le numéro de compte'), findsOneWidget);
    for (final x in [
      'Vérification d’identité',
      'Historique des opérations',
      'Sécurité du compte',
      'S’abonner',
      'Conditions générales d’utilisation',
      'Politique de confidentialité',
      'Se déconnecter',
    ]) {
      expect(find.text(x), findsOneWidget, reason: x);
    }
    expect(find.text('Espace agent'), findsNothing);
    await tester.tap(find.text('Historique des opérations'));
    await tester.pumpAndSettle();
    expect(find.text('Mes opérations'), findsWidgets);
  });

  testWidgets('accueil : menu en sections dépliantes, et avatar vers le profil', (tester) async {
    await tester.pumpWidget(_app(const MainNavigation(), fiche: _ouvert, compte: _compte));

    await tester.tap(find.byTooltip('Menu client'));
    await tester.pumpAndSettle();
    final tiroir = find.byType(Drawer);
    final liste = find.descendant(of: tiroir, matching: find.byType(Scrollable));
    Finder dans(String texte) => find.descendant(of: tiroir, matching: find.text(texte));
    expect(dans('Voir mon profil'), findsOneWidget);
    for (final module in ['Accueil', 'Mon argent', 'Coffres', 'Tontines', 'Collectes', 'Mon compte']) {
      expect(dans(module), findsOneWidget);
    }
    // Repliée, une section ne montre pas ses options ; dépliée, si.
    expect(dans('Déposer'), findsNothing);
    await tester.tap(dans('Mon argent'));
    await tester.pumpAndSettle();
    for (final option in ['Déposer', 'Retirer', 'Épargner', 'Historique des opérations']) {
      expect(dans(option), findsOneWidget);
    }
    // Une seule section ouverte à la fois.
    await tester.tap(dans('Coffres'));
    await tester.pumpAndSettle();
    expect(dans('Mes coffres'), findsOneWidget);
    expect(dans('Déposer'), findsNothing);

    final preferences = dans('Préférences');
    await tester.scrollUntilVisible(preferences, 200, scrollable: liste);
    await tester.tap(preferences);
    await tester.pumpAndSettle();
    final langue = dans('Changer de langue');
    await tester.scrollUntilVisible(langue, 200, scrollable: liste);
    await tester.pumpAndSettle();
    expect(dans('Mode clair ou sombre'), findsOneWidget);
    await tester.tap(langue);
    await tester.pumpAndSettle();
    expect(find.text('Langue de l’application'), findsOneWidget);
    expect(find.text('English'), findsOneWidget);
    expect(find.text('Sombre'), findsNothing);

    await tester.tap(find.byTooltip('Retour'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Ouvrir le profil'));
    await tester.pumpAndSettle();
    expect(find.text('Nadia MOBILE'), findsOneWidget);
  });

  testWidgets('menu client : les options des sections ouvrent les modules et les opérations', (tester) async {
    const compteFerme = CompteClient(ouvert: false);
    await tester.pumpWidget(_app(const MainNavigation(), compte: compteFerme));

    Future<void> ouvrirOption(String section, String option) async {
      await tester.tap(find.byTooltip('Menu client'));
      await tester.pumpAndSettle();
      final menu = find.byType(Drawer);
      final liste = find.descendant(of: menu, matching: find.byType(Scrollable));
      final titre = find.descendant(of: menu, matching: find.text(section));
      await tester.scrollUntilVisible(titre, 180, scrollable: liste);
      await tester.tap(titre);
      await tester.pumpAndSettle();
      final entree = find.descendant(of: menu, matching: find.text(option));
      await tester.scrollUntilVisible(entree, 180, scrollable: liste);
      await tester.tap(entree);
      await tester.pumpAndSettle();
      expect(menu, findsNothing);
    }

    for (final (section, option, titre) in [
      ('Coffres', 'Mes coffres', 'Mes coffres'),
      ('Tontines', 'Mes tontines', 'Mes tontines'),
      ('Collectes', 'Mes collectes', 'Mes collectes'),
    ]) {
      await ouvrirOption(section, option);
      expect(find.text(titre), findsOneWidget);
      await tester.tap(find.descendant(of: find.byType(BarreOnglets), matching: find.text('Accueil')));
      await tester.pumpAndSettle();
    }

    for (final (option, typeEcran) in [
      ('Déposer', OperationArgentScreen),
      ('Retirer', OperationArgentScreen),
      ('Épargner', EpargnerScreen),
      ('Historique des opérations', HistoriqueScreen),
    ]) {
      await ouvrirOption('Mon argent', option);
      expect(find.byType(typeEcran), findsOneWidget);
      await tester.tap(find.byTooltip('Retour'));
      await tester.pumpAndSettle();
      expect(find.byTooltip('Menu client'), findsOneWidget);
    }
  });

  testWidgets('historique : retrait échoué barré, motif et restitution expliqués', (tester) async {
    await tester.pumpWidget(_app(const HistoriqueScreen(), fiche: _ouvert, compte: _compte));
    expect(find.text('Numéro inactif'), findsOneWidget);
    expect(find.text('Le montant vous a été restitué.'), findsOneWidget);
    expect(find.text('+ 12\u202f500\u00a0FCFA'), findsOneWidget);
  });

  testWidgets('historique : groupé par jour, filtre limité aux familles présentes', (tester) async {
    await tester.pumpWidget(_app(const HistoriqueScreen(), fiche: _ouvert, compte: _compte));
    await tester.pumpAndSettle();
    // Titre calculé : le test reste juste l'année suivante (« 5 décembre 2026 »).
    expect(find.text(jourRelatif(DateTime(2026, 12, 5)).toUpperCase()), findsOneWidget);
    expect(find.text(jourRelatif(DateTime(2026, 12, 4)).toUpperCase()), findsOneWidget);
    expect(find.text('Toutes'), findsOneWidget);
    expect(find.text('Tontines'), findsNothing, reason: 'aucune opération de tontine');
    await tester.tap(find.text('Dépôts'));
    await tester.pumpAndSettle();
    expect(find.text('Dépôt mobile money'), findsOneWidget);
    expect(find.text('Retrait mobile money'), findsNothing);
    expect(find.text('09:05 · MTN Mobile Money'), findsOneWidget, reason: 'l’heure seule, la date est dans le titre du jour');
  });

  testWidgets('dépôt : fermé en ligne tant que les opérateurs ne sont pas branchés', (tester) async {
    final ferme = CompteClient(ouvert: true, solde: 0, operateur: 'MTN', mobileMoney: 'FERME');
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: true), fiche: _ouvert, compte: ferme));
    expect(find.text('Bientôt disponible'), findsOneWidget);
    expect(find.text('MTN Mobile Money'), findsOneWidget);
    expect(find.text('Comment ça marchera'), findsOneWidget);
    expect(find.textContaining('déposez en espèces à votre agence'), findsOneWidget);
  });

  testWidgets('retrait fermé : numéro Airtel, code PIN annoncé ; numéro hors MTN et Airtel expliqué', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    const airtel = CompteClient(ouvert: true, solde: 0, operateur: 'AIRTEL', mobileMoney: 'FERME');
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: false), fiche: _ouvert, compte: airtel));
    await tester.pumpAndSettle();
    expect(find.text('Airtel Money'), findsOneWidget);
    expect(find.textContaining('Les retraits vers Airtel Money ouvrent bientôt'), findsOneWidget);
    expect(find.text('Vous confirmez avec votre code PIN NTÊMO.'), findsOneWidget);
    const autre = CompteClient(ouvert: true, solde: 0, mobileMoney: 'FERME');
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: true, key: ValueKey('autre')), fiche: _ouvert, compte: autre));
    await tester.pumpAndSettle();
    expect(find.text('Mobile money indisponible'), findsOneWidget);
    expect(find.textContaining('MTN (06) et Airtel (04 et 05)'), findsOneWidget);
  });

  testWidgets('dépôt : compte pas encore ouvert → vérifier son identité', (tester) async {
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: true)));
    expect(find.text('Compte pas encore ouvert'), findsOneWidget);
    expect(find.text('Vérifier mon identité'), findsOneWidget);
  });

  testWidgets('dépôt : montant groupé par milliers, montants rapides, opérateur du numéro confirmé', (tester) async {
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: true), fiche: _ouvert, compte: _compte));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('champ-montant')), '125000');
    await tester.pump();
    expect(find.text('125\u202f000'), findsOneWidget);
    expect(montantSaisi('125\u202f000'), 125000);
    await tester.tap(find.text('20\u202f000'));
    await tester.pump();
    expect(tester.widget<TextField>(find.byKey(const Key('champ-montant'))).controller!.text, '20\u202f000');
    expect(find.text('MTN Mobile Money'), findsOneWidget);
    expect(find.text('Airtel Money'), findsNothing, reason: 'pas d’autre opérateur que celui du numéro confirmé');
  });

  testWidgets('retrait : montant au-delà du solde refusé avant tout appel', (tester) async {
    await tester.pumpWidget(_app(const OperationArgentScreen(depot: false), fiche: _ouvert, compte: _compte));
    await tester.enterText(find.byKey(const Key('champ-montant')), '20000');
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.textContaining('Solde insuffisant'), findsOneWidget);
  });

  testWidgets('coffres : liste, total, progression et limite de l’offre', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const VaultsScreen(), fiche: _ouvert, compte: _avecCoffres([_maison, _voyage])));
    expect(find.text('Maison'), findsOneWidget);
    expect(find.text('NTÊMO Fin', findRichText: true), findsNWidgets(2), reason: 'chaque coffre est une carte NTÊMO Fin');
    // Sur la carte, et dans les repères du coffre choisi.
    expect(find.text('Bloqué jusqu’au'), findsWidgets);
    expect(find.text('30/06/2027'), findsWidgets);
    expect(find.textContaining('2 coffres sur 3'), findsOneWidget);
    expect(find.text('Nouveau coffre'), findsOneWidget);

    await tester.pumpWidget(_app(const VaultsScreen(), fiche: _ouvert, compte: _avecCoffres([_maison, _voyage], limite: 2)));
    await tester.pumpAndSettle();
    expect(find.text('Nouveau coffre'), findsNothing);
    expect(find.textContaining('Clôturez un coffre vide'), findsOneWidget);
  });

  testWidgets('coffres : la carte est un bouton annoncé au lecteur d’écran, qui ouvre le coffre', (tester) async {
    final semantique = tester.ensureSemantics();
    await tester.pumpWidget(_app(const VaultsScreen(), fiche: _ouvert, compte: _avecCoffres([_maison])));
    await tester.pumpAndSettle(); // apparition en fondu terminée
    final carte = find.bySemanticsLabel(RegExp(r'^Coffre Maison, .*objectif .*atteint à 25 %, Bloqué jusqu’au 30/06/2027'));
    expect(carte, findsOneWidget);
    expect(tester.getSemantics(carte).flagsCollection.isButton, isTrue);
    tester.semantics.tap(find.semantics.byLabel(RegExp(r'^Coffre Maison')));
    await tester.pumpAndSettle();
    expect(find.text('Versement programmé'), findsOneWidget); // la page du coffre est ouverte
    semantique.dispose();
  });

  testWidgets('coffre bloqué : un retrait est un déblocage anticipé, frais et délai annoncés', (tester) async {
    await tester.pumpWidget(_app(const MontantCoffreScreen(coffreId: 'k1', ajout: false), fiche: _ouvert, compte: _avecCoffres([_maison])));
    expect(find.textContaining('bloqué jusqu’au 30/06/2027'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('champ-montant-coffre')), '3000');
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.textContaining('Le coffre contient'), findsOneWidget, reason: 'pas plus que le coffre');
    await tester.enterText(find.byKey(const Key('champ-montant-coffre')), '2000');
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.text('Demander le déblocage'), findsOneWidget);
    expect(find.text(fcfa(50)), findsOneWidget, reason: '2,5 % de 2 000');
    expect(find.text(fcfa(1950)), findsOneWidget);
  });

  testWidgets('coffre libre : retrait immédiat, gratuit ; ajout limité à l’épargne disponible', (tester) async {
    await tester.pumpWidget(_app(const MontantCoffreScreen(coffreId: 'k2', ajout: false), fiche: _ouvert, compte: _avecCoffres([_voyage])));
    await tester.tap(find.text('Tout'));
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.text('Confirmer'), findsOneWidget);
    expect(find.text('Tout de suite'), findsOneWidget);

    await tester.pumpWidget(_app(const MontantCoffreScreen(key: ValueKey('ajout'), coffreId: 'k2', ajout: true), fiche: _ouvert, compte: _avecCoffres([_voyage])));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('champ-montant-coffre')), '20000');
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.textContaining('Votre épargne disponible est de'), findsOneWidget);
  });

  testWidgets('épargner : choisir le coffre, montants rapides plafonnés au disponible, sans coffre → en créer un', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const EpargnerScreen(), fiche: _ouvert, compte: _avecCoffres([_maison, _voyage])));
    await tester.pumpAndSettle();
    expect(find.text('Vers quel coffre ?'), findsOneWidget);
    expect(find.text('Pris sur votre épargne disponible'), findsOneWidget);
    expect(find.text('20\u202f000'), findsNothing, reason: 'au-delà des 12 500 FCFA disponibles');
    await tester.tap(find.text('5\u202f000'));
    await tester.tap(find.text('Continuer'));
    await tester.pump();
    expect(find.text('Choisissez le coffre.'), findsOneWidget);
    await tester.tap(find.text('Voyage'));
    await tester.pump();
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    expect(find.text('Vers « Voyage »'), findsOneWidget);
    expect(find.text('Mis de côté'), findsOneWidget);

    await tester.pumpWidget(_app(const EpargnerScreen(key: ValueKey('vide')), fiche: _ouvert, compte: _avecCoffres([])));
    await tester.pumpAndSettle();
    expect(find.text('Créez d’abord un coffre'), findsOneWidget);
    expect(find.text('Créer un coffre'), findsOneWidget);
  });

  testWidgets('coffre : déblocage en cours affiché, retrait impossible en attendant', (tester) async {
    final enCours = CoffreClient(
      id: 'k1', nom: 'Maison', categorie: 'MAISON', dateCible: DateTime(2027, 6, 30), bloque: true, libre: false, solde: 2500,
      demande: DemandeDeblocage(montant: 2000, frais: 50, net: 1950, disponibleLe: DateTime(2027, 1, 17, 10)),
    );
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k1'), fiche: _ouvert, compte: _avecCoffres([enCours])));
    expect(find.text('Déblocage anticipé en cours'), findsOneWidget);
    expect(find.textContaining('17/01/2027'), findsWidgets);
    expect(tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'Retirer')).onPressed, isNull);
    expect(find.text('Annuler le déblocage'), findsOneWidget);
  });

  testWidgets('coffre avec objectif et date : progression et épargne mensuelle conseillée', (tester) async {
    final n = DateTime.now();
    final etudes = CoffreClient(
      id: 'k3', nom: 'Études', categorie: 'ETUDES', objectif: 120000, dateCible: DateTime(n.year + 2, n.month, n.day), bloque: false, libre: true, solde: 30000,
    );
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k3'), fiche: _ouvert, compte: _avecCoffres([etudes])));
    expect(find.text('25 %'), findsOneWidget);
    // 90 000 FCFA restants sur 24 mois : 3 750 → 3 800 FCFA par mois.
    expect(find.textContaining('${fcfa(3800)} par mois', findRichText: true), findsOneWidget);
    // Sans date, pas de conseil.
    await tester.pumpWidget(_app(const CoffreScreen(coffreId: 'k2'), fiche: _ouvert, compte: _avecCoffres([_voyage])));
    expect(find.textContaining('par mois', findRichText: true), findsNothing);
  });

  testWidgets('nouveau coffre : un coffre bloqué exige une date', (tester) async {
    // Formulaire long : surface de téléphone haute, tout est à l'écran.
    await tester.binding.setSurfaceSize(const Size(420, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const NouveauCoffreScreen(), fiche: _ouvert, compte: _avecCoffres([])));
    await tester.enterText(find.byKey(const Key('champ-nom-coffre')), 'Terrain');
    await tester.tap(find.text('Bloquer jusqu’à la date'));
    await tester.pump();
    expect(find.textContaining('différé de 7 jours et coûte 2,5'), findsOneWidget);
    await tester.tap(find.text('Créer le coffre'));
    await tester.pump();
    expect(find.textContaining('Choisissez la date'), findsOneWidget);
  });

  testWidgets('nouveau coffre : aperçu en direct, nom proposé par la catégorie, raccourcis de date', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(const NouveauCoffreScreen(), fiche: _ouvert, compte: _avecCoffres([])));
    await tester.pumpAndSettle();
    expect(find.text('Mon coffre'), findsOneWidget, reason: 'aperçu avant saisie');
    await tester.tap(find.text('Voyage'));
    await tester.pump();
    expect(find.text('Voyage'), findsWidgets);
    expect(find.widgetWithText(TextFormField, 'Voyage'), findsOneWidget, reason: 'nom proposé');
    await tester.enterText(find.byKey(const Key('champ-nom-coffre')), 'Dakar 2027');
    await tester.pump();
    expect(find.text('Dakar 2027'), findsNWidgets(2), reason: 'champ et aperçu');
    await tester.tap(find.text('Maison'));
    await tester.pump();
    expect(find.widgetWithText(TextFormField, 'Dakar 2027'), findsOneWidget, reason: 'un nom saisi est gardé');
    await tester.tap(find.text('1 an'));
    await tester.pump();
    final n = DateTime.now();
    expect(find.text(jourLisible(DateTime(n.year + 1, n.month, n.day))), findsWidgets);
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

  testWidgets('abonnement : offre actuelle, prix TVA comprise, s’abonner annoncé comme bientôt disponible', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    const offres = [
      OffreAbonnement(code: 'GRATUIT', nom: 'Gratuit', description: 'Pour commencer.', prixMensuelHt: 0, droits: {'COFFRES_MAX': 3, 'CREER_TONTINE_MAX': 0}),
      OffreAbonnement(code: 'PREMIUM', nom: 'Premium', description: 'Sans limite.', prixMensuelHt: 2000, ordre: 2, droits: {'COFFRES_MAX': null, 'CREER_TONTINE_MAX': null}),
    ];
    await tester.pumpWidget(_app(AbonnementScreen(charger: () async => (offres, .189)), fiche: _ouvert, compte: _compte));
    await tester.pumpAndSettle();
    expect(find.text('Offre actuelle'), findsOneWidget);
    expect(find.text('Votre offre actuelle'), findsOneWidget);
    expect(find.text(fcfa(2378)), findsOneWidget, reason: '2 000 HT + 18,9 % de TVA');
    expect(find.text('Illimité'), findsNWidgets(2));
    expect(find.textContaining('TVA de 18,9'), findsOneWidget);
    await tester.tap(find.text('S’abonner à Premium'));
    await tester.pumpAndSettle();
    expect(find.text('Offre Premium : bientôt disponible'), findsOneWidget);
  });
}
