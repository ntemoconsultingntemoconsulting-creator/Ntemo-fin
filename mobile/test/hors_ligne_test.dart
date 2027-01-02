import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/core/widgets/hors_ligne_widgets.dart';
import 'package:ntemo_mobile/models/securite.dart';
import 'package:ntemo_mobile/screens/security/clavier_pin.dart';
import 'package:ntemo_mobile/services/client_service.dart';
import 'package:ntemo_mobile/services/hors_ligne.dart';
import 'package:ntemo_mobile/services/securite_locale.dart';
import 'package:ntemo_mobile/services/verrou.dart';

/// Serveur simulé qu'on peut couper.
class _Serveur extends ClientService {
  _Serveur() : super.pourTests();
  bool coupe = false;
  EtatSecurite etat = const EtatSecurite(pinDefini: true, pinLongueur: 4);
  final appels = <String>[];
  bool deconnecte = false;

  void _reseau() {
    if (coupe) throw const ErreurApp(ClientService.messageHorsLigne, raison: ClientService.raisonHorsLigne);
  }

  @override
  Future<EtatSecurite> enregistrerAppareil({required String appareilId, required String nom, required String plateforme}) async {
    appels.add('enregistrer');
    _reseau();
    return etat;
  }

  @override
  Future<void> deverrouiller({required String appareilId, String? pin, String? cleBiometrie}) async {
    appels.add('deverrouiller');
    _reseau();
    if (pin != null && pin != '2580') throw const ErreurApp('Code PIN incorrect.', raison: 'PIN_ERRONE');
  }

  @override
  Future<void> deconnecter() async => deconnecte = true;
}

void main() {
  tearDown(() => HorsLigne.instance.enLigne());

  group('PinLocal', () {
    test('reconnaît le bon code, compte les erreurs et oublie tout au 5e code erroné', () async {
      final locale = SecuriteLocaleMemoire();
      final p = PinLocal(locale: locale, iterations: 50);
      await p.garder('u1', '2580');
      // Jamais le code lui-même dans le coffre du téléphone.
      expect(locale.valeurs.values.any((v) => v.contains('2580')), isFalse);
      expect(await p.longueur('u1'), 4);
      expect(await p.verifier('u1', '2580'), isTrue);
      expect(await p.verifier('u1', '1111'), isFalse);
      expect(await p.essaisRestants('u1'), 4);
      // Un bon code remet le compteur à zéro.
      expect(await p.verifier('u1', '2580'), isTrue);
      expect(await p.essaisRestants('u1'), 5);
      var epuise = false;
      for (var i = 0; i < 5; i++) {
        await p.verifier('u1', '0000', surEpuise: () async => epuise = true);
      }
      expect(epuise, isTrue);
      expect(await p.existe('u1'), isFalse);
      expect(await p.verifier('u1', '2580'), isFalse);
    });

    test('PBKDF2-HMAC-SHA256 : vecteur de référence (RFC 7914)', () {
      final e = empreintePbkdf2('passwd', 'salt'.codeUnits, 1);
      expect(e.map((b) => b.toRadixString(16).padLeft(2, '0')).join(), '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc');
    });
  });

  group('CacheHorsLigne', () {
    test('garde et relit par client, limite les relevés et efface tout à la déconnexion', () async {
      final locale = SecuriteLocaleMemoire();
      final c = CacheHorsLigne(locale: locale);
      final le = DateTime(2027, 1, 2, 8, 15);
      await c.garder('u1', 'compte', {'solde': 15000}, le: le);
      final lu = await c.lire('u1', 'compte');
      expect(lu!.donnees['solde'], 15000);
      expect(lu.le, le);
      expect(await c.lire('u2', 'compte'), isNull);
      for (final m in ['202609', '202610', '202611', '202612']) {
        await c.garder('u1', 'releve_$m', {'m': m});
      }
      expect(await c.lire('u1', 'releve_202609'), isNull);
      expect(await c.lire('u1', 'releve_202612'), isNotNull);
      await PinLocal(locale: locale, iterations: 10).garder('u1', '2580');
      await c.effacer('u1');
      expect(locale.valeurs.keys.where((k) => k.startsWith('ntemo_hl_u1')), isEmpty);
    });

    test('une réponse trop grosse n’est pas gardée', () async {
      final c = CacheHorsLigne(locale: SecuriteLocaleMemoire());
      await c.garder('u1', 'compte', {'x': 'a' * (CacheHorsLigne.tailleMax + 1)});
      expect(await c.lire('u1', 'compte'), isNull);
    });
  });

  group('Verrou hors ligne', () {
    Future<(Verrou, _Serveur, SecuriteLocaleMemoire)> preparer({bool pinGarde = true}) async {
      final locale = SecuriteLocaleMemoire();
      final serveur = _Serveur();
      final v = Verrou(uid: 'u1', locale: locale, service: serveur, pinLocal: PinLocal(locale: locale, iterations: 10));
      await v.demarrer();
      if (pinGarde) expect(await v.saisirPin('2580'), isNull); // en ligne : le code est gardé
      serveur.coupe = true;
      await v.demarrer();
      return (v, serveur, locale);
    }

    test('sans réseau, le code PIN gardé ouvre l’application, sans appel au serveur', () async {
      final (v, serveur, _) = await preparer();
      expect(v.horsLigne, isTrue);
      expect(v.etat, EtatVerrou.saisirPin);
      expect(v.longueurPin, 4);
      expect(HorsLigne.instance.actif, isTrue);
      serveur.appels.clear();
      expect(await v.saisirPin('1111'), contains('Encore 4 essais'));
      expect(await v.saisirPin('2580'), isNull);
      expect(v.ouvert, isTrue);
      expect(serveur.appels, isEmpty);
      v.dispose();
    });

    test('jamais saisi en ligne sur ce téléphone : il faut une connexion', () async {
      final (v, _, _) = await preparer(pinGarde: false);
      expect(v.horsLigne, isFalse);
      expect(v.etat, EtatVerrou.erreur);
      v.dispose();
    });

    test('5 codes erronés hors ligne : données gardées effacées, connexion exigée', () async {
      final (v, _, locale) = await preparer();
      await CacheHorsLigne(locale: locale).garder('u1', 'compte', {'solde': 1});
      for (var i = 0; i < 5; i++) {
        await v.saisirPin('0000');
      }
      expect(v.etat, EtatVerrou.erreur);
      expect(v.erreur, contains('Connectez-vous à Internet'));
      expect(locale.valeurs.keys.where((k) => k.startsWith('ntemo_hl_u1')), isEmpty);
      v.dispose();
    });

    test('au retour du réseau, l’appareil est revérifié (déconnecté à distance → sortie)', () async {
      final (v, serveur, _) = await preparer();
      await v.saisirPin('2580');
      serveur.coupe = false;
      serveur.etat = const EtatSecurite(pinDefini: true, pinLongueur: 4, revoque: true);
      await v.reprendre();
      expect(v.horsLigne, isFalse);
      expect(HorsLigne.instance.actif, isFalse);
      expect(serveur.deconnecte, isTrue);
      v.dispose();
    });
  });

  group('Écrans', () {
    test('date des données lisible', () {
      final n = DateTime(2027, 1, 2, 12);
      expect(dateDonneesHorsLigne(DateTime(2027, 1, 2, 8, 5), maintenant: n), 'aujourd’hui à 08:05');
      expect(dateDonneesHorsLigne(DateTime(2027, 1, 1, 21, 40), maintenant: n), 'hier à 21:40');
      expect(dateDonneesHorsLigne(DateTime(2026, 12, 28, 9, 5), maintenant: n), '28/12 à 09:05');
    });

    testWidgets('le bandeau apparaît sans réseau et disparaît au retour', (tester) async {
      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: BandeauHorsLigne())));
      expect(find.textContaining('Hors ligne'), findsNothing);
      HorsLigne.instance.depuis(DateTime.now().subtract(const Duration(minutes: 3)));
      await tester.pump();
      expect(find.textContaining('Hors ligne · données du aujourd’hui'), findsOneWidget);
      expect(find.textContaining('consultation seulement'), findsOneWidget);
      HorsLigne.instance.enLigne();
      await tester.pump();
      expect(find.textContaining('Hors ligne'), findsNothing);
    });

    testWidgets('sans réseau, une opération d’argent est refusée avec une explication', (tester) async {
      PreuvePin? preuve;
      var fini = false;
      await tester.pumpWidget(MaterialApp(
        home: Builder(
          builder: (c) => TextButton(
            onPressed: () async {
              preuve = await demanderPin(c, titre: 'Retrait de 5 000 FCFA');
              fini = true;
            },
            child: const Text('Retirer'),
          ),
        ),
      ));
      HorsLigne.instance.depuis(DateTime.now());
      await tester.tap(find.text('Retirer'));
      await tester.pumpAndSettle();
      expect(find.text('Pas de connexion Internet'), findsOneWidget);
      expect(find.textContaining('votre argent ne bouge pas'), findsOneWidget);
      await tester.tap(find.text('Compris'));
      await tester.pumpAndSettle();
      expect(fini, isTrue);
      expect(preuve, isNull);
    });
  });
}
