import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/services/controle_piece.dart';

// Textes inventés, à la manière de ce que lit la reconnaissance de caractères.
const recto = '''RÉPUBLIQUE DU CONGO
CARTE NATIONALE D'IDENTITÉ
Nom : MAKOSSO
Prénoms : Awa Grâce
Né(e) le : 12/03/1990
N° 123 456 789''';

const verso = '''Date de délivrance 04.05.2022
IDCOG1234567890<<<<<<<<<<<<<<<
9003124F3205041COG<<<<<<<<<<<6
MAKOSSO<<AWA<GRACE<<<<<<<<<<<<''';

const paysage = '''Bienvenue
Plage de Pointe-Noire
Soleil''';

void main() {
  group('analyserPiece : une vraie pièce est reconnue, une autre image ne l’est pas', () {
    test('recto : photo du titulaire et texte de pièce', () {
      final r = analyserPiece(texte: recto, visages: 1, recto: true, numero: '123-456-789', nom: 'Makosso');
      expect(r.reconnue, isTrue);
      expect(r.numeroLu, isTrue);
      expect(r.nomLu, isTrue);
      expect(r.versJson()['reconnue'], true);
    });

    test('recto sans visage (formulaire imprimé), paysage, feuille vide : refusés', () {
      expect(analyserPiece(texte: recto, visages: 0, recto: true).reconnue, isFalse);
      expect(analyserPiece(texte: paysage, visages: 1, recto: true).reconnue, isFalse);
      expect(analyserPiece(texte: '', visages: 0, recto: true).reconnue, isFalse);
    });

    test('verso : la bande MRZ suffit ; numéro d’une autre pièce non retrouvé', () {
      expect(contientMrz(verso), isTrue);
      expect(analyserPiece(texte: verso, visages: 0, recto: false).reconnue, isTrue);
      expect(analyserPiece(texte: paysage, visages: 0, recto: false).reconnue, isFalse);
      expect(numeroPresent(recto, '987654'), isFalse);
      expect(numeroPresent('N° I23 456 789', '123456789'), isTrue, reason: 'I lu pour 1');
      expect(nomPresent(recto, 'Ngoma'), isFalse);
      expect(nomPresent(recto, 'Grace Ngoma'), isTrue, reason: 'accents ignorés, un mot suffit');
    });
  });

  group('cadragePiece : la pièce doit rester dans le cadre et le remplir', () {
    const cadre = Rect.fromLTWH(100, 300, 880, 555);
    test('états', () {
      expect(cadragePiece(null, cadre), EtatCadrage.aucune);
      expect(cadragePiece(const Rect.fromLTWH(140, 340, 780, 470), cadre), EtatCadrage.bon);
      expect(cadragePiece(const Rect.fromLTWH(350, 450, 300, 200), cadre), EtatCadrage.tropLoin);
      expect(cadragePiece(const Rect.fromLTWH(600, 340, 700, 470), cadre), EtatCadrage.horsCadre);
      expect(consignePiece(EtatCadrage.bon, reconnue: false, recto: true), contains('non reconnue'));
    });
  });

  test('SuiviClignement : yeux ouverts, fermés, rouverts ; une photo fixe ne passe pas', () {
    final s = SuiviClignement();
    for (var i = 0; i < 10; i++) {
      s.observer(.95, .9);
    }
    expect(s.fait, isFalse, reason: 'yeux toujours ouverts : photo possible');
    s.observer(.1, .15);
    expect(s.etape, 2);
    s.observer(.9, .92);
    expect(s.fait, isTrue);
    s.reinitialiser();
    s.observer(null, null);
    expect(s.etape, 0);
  });

  test('ConsigneStable : la consigne ne change qu’après quelques images identiques', () {
    final c = ConsigneStable<String>('a');
    expect(c.observer('b'), 'a');
    expect(c.observer('a'), 'a');
    expect(c.observer('b'), 'a');
    expect(c.observer('b'), 'a');
    expect(c.observer('b'), 'b');
  });

  test('CorrespondanceApercu : le cadre de l’écran tombe au bon endroit de l’image', () {
    // Écran 400×800, image 720×1280 (plus large en proportion) : couverture par la hauteur.
    const m = CorrespondanceApercu(largeurEcran: 400, hauteurEcran: 800, largeurImage: 720, hauteurImage: 1280);
    expect(m.echelle, closeTo(.625, 1e-9));
    final r = m.versImage(const Rect.fromLTWH(0, 0, 400, 800));
    expect(r.left, closeTo(40, 1e-9));
    expect(r.right, closeTo(680, 1e-9));
    expect(r.height, closeTo(1280, 1e-9));
    // Caméra avant : l'aperçu est un miroir.
    const miroir = CorrespondanceApercu(largeurEcran: 400, hauteurEcran: 800, largeurImage: 720, hauteurImage: 1280, miroir: true);
    final g = miroir.versImage(const Rect.fromLTWH(0, 0, 100, 100));
    expect(g.left, closeTo(720 - 40 - 160, 1e-9));
  });

  test('zoneDansPhoto : photo 3:4 quand l’aperçu est en 9:16', () {
    final z = zoneDansPhoto(
      zone: const Rect.fromLTWH(90, 400, 540, 340),
      largeurApercu: 720,
      hauteurApercu: 1280,
      largeurPhoto: 3000,
      hauteurPhoto: 4000,
      marge: 0,
    );
    // L'aperçu est la partie centrale de la photo : 2250×4000, décalée de 375 px.
    expect(z.left, closeTo(375 + 90 * 3.125, 1e-6));
    expect(z.width, closeTo(540 * 3.125, 1e-6));
    expect(z.top, closeTo(400 * 3.125, 1e-6));
  });
}
