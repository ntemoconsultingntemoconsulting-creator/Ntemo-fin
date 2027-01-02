import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:ntemo_mobile/screens/identity/camera_identite.dart';

void main() {
  test('recadrerPhoto : garde la zone du cadre (photo 3:4, aperçu 9:16), en JPEG redressé', () {
    // Photo 600×800 ; la zone du cadre est peinte en rouge, le reste en bleu.
    final photo = img.Image(width: 600, height: 800)..clear(img.ColorRgb8(0, 0, 255));
    // Aperçu 9:16 = partie centrale 450×800, décalée de 75 px ; cadre à 10 %–90 % en largeur, 30 %–55 % en hauteur.
    img.fillRect(photo, x1: 75 + 45, y1: 240, x2: 75 + 405, y2: 440, color: img.ColorRgb8(255, 0, 0));
    final sortie = recadrerPhoto((
      octets: img.encodeJpg(photo, quality: 95),
      gauche: .1,
      haut: .3,
      droite: .9,
      bas: .55,
      ratio: 9 / 16,
      marge: 0,
    ));
    expect(sortie, isNotNull);
    final r = img.decodeJpg(sortie!)!;
    expect(r.width, closeTo(360, 2));
    expect(r.height, closeTo(200, 2));
    final centre = r.getPixel(r.width ~/ 2, r.height ~/ 2);
    expect(centre.r, greaterThan(200));
    expect(centre.b, lessThan(60));
  });

  test('recadrerPhoto : octets illisibles → null', () {
    expect(recadrerPhoto((octets: img.encodeJpg(img.Image(width: 10, height: 10)).sublist(0, 20), gauche: 0, haut: 0, droite: 1, bas: 1, ratio: 1, marge: 0)), isNull);
  });
}
