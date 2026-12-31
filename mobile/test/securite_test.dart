import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/models/client.dart';
import 'package:ntemo_mobile/models/securite.dart';
import 'package:ntemo_mobile/screens/profil/supprimer_compte_screen.dart';
import 'package:ntemo_mobile/screens/security/clavier_pin.dart';
import 'package:ntemo_mobile/screens/security/ecran_verrou.dart';
import 'package:ntemo_mobile/services/client_service.dart';
import 'package:ntemo_mobile/services/securite_locale.dart';
import 'package:ntemo_mobile/services/session.dart';
import 'package:ntemo_mobile/services/verrou.dart';

const _fiche = FicheClient(uid: 'u1', emfId: 'emf-demo', nom: 'MOBILE', prenoms: 'Nadia Grâce', telephone: '', niveauKyc: 2, statut: 'ACTIF');

/// Serveur simulé : un PIN connu, un compteur d'échecs, comme le vrai.
class _FauxServeur extends ClientService {
  _FauxServeur(this.etat) : super.pourTests();
  EtatSecurite etat;
  String pin = '2580';
  int echecs = 0;
  bool deconnecte = false;
  final appels = <String>[];

  @override
  Future<EtatSecurite> enregistrerAppareil({required String appareilId, required String nom, required String plateforme}) async {
    appels.add('enregistrer');
    return etat;
  }

  @override
  Future<EtatSecurite> definirPin({required String appareilId, required String pin}) async {
    appels.add('definir:$pin');
    this.pin = pin;
    return etat = EtatSecurite(pinDefini: true, pinLongueur: pin.length);
  }

  @override
  Future<void> deverrouiller({required String appareilId, String? pin, String? cleBiometrie}) async {
    appels.add(cleBiometrie != null ? 'biometrie' : 'pin:$pin');
    if (cleBiometrie == 'cle-ok') return;
    if (pin == this.pin) return;
    echecs++;
    if (echecs >= 5) throw const ErreurApp('Code PIN incorrect. Votre compte est bloqué.', raison: 'PIN_BLOQUE');
    throw ErreurApp('Code PIN incorrect. Il vous reste ${5 - echecs} essais.', raison: 'PIN_ERRONE');
  }

  @override
  Future<EtatSecurite> reinitialiserPin({required String appareilId, required String nouveau, required DateTime naissance, String? numeroPiece}) async {
    appels.add('reinitialiser:$nouveau:$numeroPiece');
    pin = nouveau;
    return etat = EtatSecurite(pinDefini: true, pinLongueur: nouveau.length);
  }

  @override
  Future<void> deconnecter() async => deconnecte = true;
}

Future<Verrou> _verrou(EtatSecurite etat, {SecuriteLocaleMemoire? locale, Duration delai = const Duration(minutes: 5)}) async {
  final v = Verrou(locale: locale ?? SecuriteLocaleMemoire(), service: _FauxServeur(etat), delaiInactivite: delai);
  await v.demarrer();
  return v;
}

_FauxServeur _serveur(Verrou v) => v.service as _FauxServeur;

Widget _ecran(Verrou v) => NtemoApp(
      home: const EcranVerrou(),
      portee: (nav) => SessionClient(fiche: _fiche, child: VerrouPortee(verrou: v, child: nav)),
    );

Future<void> _taper(WidgetTester tester, String code) async {
  for (final c in code.split('')) {
    // Sur un petit écran, le pavé défile : on amène la touche à l'écran, comme le ferait le client.
    await tester.ensureVisible(find.bySemanticsLabel(c));
    await tester.tap(find.bySemanticsLabel(c));
    await tester.pump();
  }
  // Pas pumpAndSettle : une fois ouvert, l'écran montre un indicateur qui tourne sans fin.
  for (var i = 0; i < 5; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  test('règle du code PIN : 4 ou 6 chiffres, ni répétés ni en suite', () {
    expect(erreurPin('2580'), isNull);
    expect(erreurPin('813406'), isNull);
    expect(erreurPin('123'), isNotNull);
    expect(erreurPin('12345'), isNotNull);
    expect(erreurPin('1111'), contains('répétés'));
    expect(erreurPin('1234'), contains('suites'));
    expect(erreurPin('987654'), contains('suites'));
    expect(erreurPin('12a4'), isNotNull);
  });

  group('verrou : quel écran à l’ouverture', () {
    test('premier passage : choisir le code', () async {
      final v = await _verrou(const EtatSecurite(pinDefini: false));
      expect(v.etat, EtatVerrou.creerPin);
      expect(v.appareilId, matches(RegExp(r'^[A-Za-z0-9]{32}$')));
    });

    test('code déjà choisi : le saisir', () async {
      final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4));
      expect(v.etat, EtatVerrou.saisirPin);
      expect(v.longueurPin, 4);
    });

    test('compte bloqué : code SMS d’abord, puis identité', () async {
      expect((await _verrou(const EtatSecurite(pinDefini: true, bloque: true))).etat, EtatVerrou.reconnexion);
      expect((await _verrou(const EtatSecurite(pinDefini: true, bloque: true, connexionRecente: true))).etat, EtatVerrou.reinitialiser);
    });

    test('PIN oublié : le drapeau survit à la reconnexion par SMS', () async {
      final locale = SecuriteLocaleMemoire();
      final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4), locale: locale);
      await v.pinOublie();
      expect(_serveur(v).deconnecte, isTrue);
      // Après le nouveau code SMS :
      final apres = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4, connexionRecente: true), locale: locale);
      expect(apres.etat, EtatVerrou.reinitialiser);
      await apres.reinitialiser(nouveau: '4826', naissance: DateTime(1990, 5, 12));
      expect(apres.ouvert, isTrue);
      expect(await locale.pinOublie(), isFalse);
    });

    test('appareil déconnecté à distance : retour à la connexion', () async {
      final v = await _verrou(const EtatSecurite(pinDefini: true, revoque: true));
      expect(_serveur(v).deconnecte, isTrue);
      expect(v.ouvert, isFalse);
    });

    test('l’identifiant de l’appareil est gardé d’une ouverture à l’autre', () async {
      final locale = SecuriteLocaleMemoire();
      final a = await _verrou(const EtatSecurite(pinDefini: false), locale: locale);
      final b = await _verrou(const EtatSecurite(pinDefini: false), locale: SecuriteLocaleMemoire()..valeurs.addAll(locale.valeurs));
      expect(b.appareilId, a.appareilId);
    });
  });

  test('inactivité : l’application se verrouille', () async {
    final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4), delai: Duration.zero);
    expect(await v.saisirPin('2580'), isNull);
    expect(v.ouvert, isTrue);
    v.verifierInactivite();
    expect(v.etat, EtatVerrou.saisirPin);
  });

  group('verrou : pas de code PIN au milieu d’une action du client', () {
    var maintenant = DateTime(2026, 12, 31, 10);
    setUp(() {
      maintenant = DateTime(2026, 12, 31, 10);
      Verrou.horloge = () => maintenant;
    });
    tearDown(() {
      Verrou.horloge = DateTime.now;
      Verrou.saisieEnCours = Verrou.champDeTexteActif;
    });

    Future<Verrou> ouvert() async {
      final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4));
      expect(await v.saisirPin('2580'), isNull);
      return v;
    }

    test('galerie de photos : le temps passé à choisir ne verrouille pas', () async {
      final v = await ouvert();
      await v.pendantSortie(() async {
        maintenant = maintenant.add(const Duration(minutes: 8));
        v.verifierInactivite(); // retour au premier plan pendant la sortie
        expect(v.ouvert, isTrue);
      });
      expect(v.ouvert, isTrue);
      // Le retour compte comme une activité : le délai repart de zéro.
      maintenant = maintenant.add(const Duration(minutes: 4));
      v.verifierInactivite();
      expect(v.ouvert, isTrue);
      v.verrouiller();
    });

    test('sortie trop longue (téléphone laissé de côté) : code PIN au retour', () async {
      final v = await ouvert();
      await v.pendantSortie(() async => maintenant = maintenant.add(Verrou.sortieMaximale + const Duration(seconds: 1)));
      expect(v.etat, EtatVerrou.saisirPin);
    });

    test('sortie qui échoue : le verrou reprend quand même son cours', () async {
      final v = await ouvert();
      await expectLater(v.pendantSortie<void>(() async => throw StateError('galerie indisponible')), throwsStateError);
      maintenant = maintenant.add(const Duration(minutes: 6));
      v.verifierInactivite();
      expect(v.etat, EtatVerrou.saisirPin);
    });

    test('saisie au clavier : 15 minutes au lieu de 5 avant le code PIN', () async {
      final v = await ouvert();
      Verrou.saisieEnCours = () => true;
      maintenant = maintenant.add(const Duration(minutes: 6));
      v.verifierInactivite();
      expect(v.ouvert, isTrue);
      maintenant = maintenant.add(const Duration(minutes: 9));
      v.verifierInactivite();
      expect(v.etat, EtatVerrou.saisirPin);
    });

    test('sans saisie ni sortie : 5 minutes, comme avant', () async {
      final v = await ouvert();
      maintenant = maintenant.add(const Duration(minutes: 5));
      v.verifierInactivite();
      expect(v.etat, EtatVerrou.saisirPin);
    });
  });

  test('5 codes erronés : écran de blocage', () async {
    final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4));
    for (var i = 1; i <= 4; i++) {
      expect(await v.saisirPin('0000'), contains('${5 - i} essai'));
      expect(v.etat, EtatVerrou.saisirPin);
    }
    expect(await v.saisirPin('0000'), contains('bloqué'));
    expect(v.etat, EtatVerrou.reconnexion);
    expect(v.securite!.bloque, isTrue);
  });

  test('empreinte : la clé gardée par l’appareil ouvre l’application', () async {
    final locale = SecuriteLocaleMemoire(biometrie: true);
    await locale.garderCleBiometrie('cle-ok');
    final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4, biometrie: true), locale: locale);
    expect(v.biometriePrete, isTrue);
    expect(await v.ouvrirParBiometrie(), isNull);
    expect(v.ouvert, isTrue);
    expect(_serveur(v).appels, contains('biometrie'));
  });

  test('empreinte annulée : le PIN reste demandé', () async {
    final locale = SecuriteLocaleMemoire(biometrie: true, reponseBiometrie: false);
    await locale.garderCleBiometrie('cle-ok');
    final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4, biometrie: true), locale: locale);
    expect(await v.ouvrirParBiometrie(), '');
    expect(v.etat, EtatVerrou.saisirPin);
  });

  testWidgets('création du code : saisie, confirmation différente refusée, puis acceptée', (tester) async {
    final v = await _verrou(const EtatSecurite(pinDefini: false));
    await tester.pumpWidget(_ecran(v));
    await tester.pumpAndSettle();
    expect(find.text('Choisissez votre code PIN'), findsOneWidget);

    await _taper(tester, '1234');
    expect(find.textContaining('évitez les suites'), findsOneWidget);

    await _taper(tester, '2580');
    expect(find.text('Confirmez votre code PIN'), findsOneWidget);
    await _taper(tester, '2581');
    expect(find.textContaining('ne correspondent pas'), findsOneWidget);

    await _taper(tester, '2580');
    await _taper(tester, '2580');
    expect(_serveur(v).appels, contains('definir:2580'));
    expect(v.ouvert, isTrue);
    v.verrouiller(); // arrête le minuteur d'inactivité
  });

  testWidgets('ouverture : bonjour, code erroné annoncé, bon code accepté', (tester) async {
    final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4));
    await tester.pumpWidget(_ecran(v));
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Bonjour Nadia'), findsOneWidget);
    expect(find.byTooltip('Utiliser l’empreinte'), findsNothing);
    // Chaque touche est un bouton utilisable au lecteur d'écran (TalkBack, VoiceOver).
    expect(tester.getSemantics(find.bySemanticsLabel('5')), matchesSemantics(label: '5', isButton: true, hasTapAction: true));
    expect(tester.getSemantics(find.bySemanticsLabel('Effacer')), matchesSemantics(label: 'Effacer', isButton: true, hasTapAction: true));

    await _taper(tester, '1111');
    expect(find.textContaining('Code PIN incorrect. Il vous reste 4 essais.'), findsOneWidget);
    await _taper(tester, '2580');
    expect(v.ouvert, isTrue);
    v.verrouiller(); // arrête le minuteur d'inactivité
  });

  testWidgets('réinitialisation : identité (avec la pièce au niveau 2) puis nouveau code', (tester) async {
    final v = await _verrou(const EtatSecurite(pinDefini: true, bloque: true, connexionRecente: true));
    await tester.pumpWidget(_ecran(v));
    await tester.pumpAndSettle();
    expect(find.text('Confirmez votre identité'), findsOneWidget);

    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    expect(find.text('Indiquez votre date de naissance.'), findsOneWidget);

    await tester.tap(find.text('Choisir la date'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '12/05/1990');
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'ab 123 456');
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();

    expect(find.text('Choisissez un nouveau code PIN'), findsOneWidget);
    await _taper(tester, '4826');
    await _taper(tester, '4826');
    expect(_serveur(v).appels.last, 'reinitialiser:4826:ab 123 456');
    expect(v.ouvert, isTrue);
    v.verrouiller(); // arrête le minuteur d'inactivité
  });

  testWidgets('après le déverrouillage, les écrans s’ouvrent toujours (couche réelle de la session)', (tester) async {
    final v = await _verrou(const EtatSecurite(pinDefini: true, pinLongueur: 4));
    await tester.pumpWidget(StatefulBuilder(
      builder: (context, _) => ListenableBuilder(
        listenable: v,
        builder: (context, _) => NtemoApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: TextButton(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('Écran ouvert')))),
                child: const Text('Ouvrir'),
              ),
            ),
          ),
          portee: (nav) => SessionClient(
            fiche: _fiche,
            child: VerrouPortee(verrou: v, child: CoucheVerrou(verrou: v, verrouille: !v.ouvert, child: nav)),
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Saisissez votre code PIN'), findsOneWidget);
    await _taper(tester, '2580');
    await tester.pumpAndSettle();
    expect(find.text('Saisissez votre code PIN'), findsNothing);
    await tester.tap(find.text('Ouvrir'));
    await tester.pumpAndSettle();
    expect(find.text('Écran ouvert'), findsOneWidget);
    expect(tester.takeException(), isNull);
    v.verrouiller(); // arrête le minuteur d'inactivité
  });

  testWidgets('opération : le PIN est demandé puis remis avec l’appareil', (tester) async {
    SecuriteLocale.instance = SecuriteLocaleMemoire();
    PreuvePin? preuve;
    var fini = false;
    await tester.pumpWidget(MaterialApp(
      home: Builder(
        builder: (context) => TextButton(
          onPressed: () async {
            preuve = await demanderPin(context, titre: 'Retrait de 5 000 FCFA');
            fini = true;
          },
          child: const Text('Retirer'),
        ),
      ),
    ));
    await tester.tap(find.text('Retirer'));
    await tester.pumpAndSettle();
    expect(find.text('Retrait de 5 000 FCFA'), findsOneWidget);
    // Longueur inconnue (pas de verrou) : 4 ou 6 chiffres, puis « Valider ».
    await _taper(tester, '2580');
    await tester.tap(find.text('Valider'));
    await tester.pumpAndSettle();
    expect(fini, isTrue);
    expect(preuve!.pin, '2580');
    expect(preuve!.donnees['appareil_id'], await SecuriteLocale.instance.appareilId());
  });

  testWidgets('supprimer mon compte : mot de confirmation, code PIN, puis obstacles expliqués', (tester) async {
    SecuriteLocale.instance = SecuriteLocaleMemoire();
    await tester.binding.setSurfaceSize(const Size(420, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final appels = <(String, String)>[];
    await tester.pumpWidget(MaterialApp(
      home: SupprimerCompteScreen(supprimer: (preuve, mot) async {
        appels.add((preuve.pin, mot));
        throw const ErreurApp('Votre compte d’épargne contient encore de l’argent : retirez-le d’abord.', raison: 'OBSTACLES', obstacles: [
          'Votre compte d’épargne contient encore de l’argent : retirez-le d’abord.',
          'Vous participez à la tontine « Famille » : quittez-la, ou attendez qu’elle soit terminée.',
        ]);
      }),
    ));
    final bouton = find.widgetWithText(FilledButton, 'Supprimer définitivement');
    expect(tester.widget<FilledButton>(bouton).onPressed, isNull);
    await tester.enterText(find.byType(TextFormField), 'supprimer');
    await tester.pump();
    expect(tester.widget<FilledButton>(bouton).onPressed, isNotNull);
    await tester.tap(bouton);
    await tester.pumpAndSettle();
    await _taper(tester, '2580');
    await tester.tap(find.text('Valider'));
    await tester.pumpAndSettle();
    expect(appels, [('2580', 'supprimer')]);
    expect(find.text('Votre compte ne peut pas encore être supprimé :'), findsOneWidget);
    expect(find.textContaining('tontine « Famille »'), findsOneWidget);
    expect(find.textContaining('retirez-le d’abord'), findsOneWidget);
  });
}
