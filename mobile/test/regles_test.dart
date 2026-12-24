import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/services/regles.dart';

void main() {
  test('numéros congolais saisis librement → E.164', () {
    expect(normaliserTelephone('06 123 45 67'), '+242061234567');
    expect(normaliserTelephone('061234567'), '+242061234567');
    expect(normaliserTelephone('+242 05 123-45-67'), '+242051234567');
    expect(normaliserTelephone('00242 04 123 45 67'), '+242041234567');
    expect(normaliserTelephone('222 81 23 45'), '+242222812345');
    expect(normaliserTelephone('6 123 45 67'), isNull, reason: 'il manque le 0');
    expect(normaliserTelephone('07 123 45 67'), isNull, reason: 'préfixe inconnu');
    expect(normaliserTelephone('+33 6 12 34 56 78'), isNull, reason: 'numéro étranger');
    expect(normaliserTelephone(''), isNull);
  });

  test('affichage du numéro', () {
    expect(telephoneLisible('+242061234567'), '+242 06 123 45 67');
    expect(telephoneLisible('+33612345678'), '+33612345678');
  });

  test('âge en années révolues (majorité à 18 ans)', () {
    expect(age(DateTime(2008, 12, 5), DateTime(2026, 12, 5)), 18);
    expect(age(DateTime(2008, 12, 6), DateTime(2026, 12, 5)), 17);
    expect(age(DateTime(2008, 2, 29), DateTime(2026, 2, 28)), 17);
  });

  test('dates au format du serveur', () {
    expect(jourIso(DateTime(2033, 5, 1)), '2033-05-01');
    expect(jourLisible(DateTime(2033, 5, 1)), '01/05/2033');
  });

  test('photos requises : même règle que le serveur', () {
    expect(photosRequises('CNI', 2), ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE']);
    expect(photosRequises('PASSEPORT', 2), ['PIECE_RECTO', 'SELFIE']);
    expect(photosRequises('CNI', 3), ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE', 'JUSTIF_DOMICILE']);
  });

  test('types d’image acceptés par les règles Storage', () {
    expect(typeImage('/tmp/a.JPG'), 'image/jpeg');
    expect(typeImage('/tmp/a.heic'), 'image/heic');
    expect(typeImage('/tmp/a.svg'), isNull);
    expect(typeImage('/tmp/a.gif'), isNull);
  });

  test('montants en FCFA', () {
    expect(fcfa(12500), '12\u202f500\u00a0FCFA');
    expect(fcfa(500), '500\u00a0FCFA');
    expect(fcfa(1000000), '1\u202f000\u202f000\u00a0FCFA');
    expect(fcfa(-5100), '-5\u202f100\u00a0FCFA');
    expect(montantSaisi('12 500'), 12500);
    expect(montantSaisi('abc'), isNull);
    expect(montantSaisi(''), isNull);
  });

  test('pourcentage affiché à la française', () {
    expect(pourcentage(2.5), '2,5\u00a0%');
    expect(pourcentage(3), '3\u00a0%');
  });

  test('épargne mensuelle conseillée pour un coffre', () {
    final maintenant = DateTime(2026, 12, 23, 18);
    // 12 mois : 500 000 / 12 = 41 667 → 41 700 (un jour de plus ne compte pas un mois de plus).
    expect(epargneMensuelleConseillee(500000, DateTime(2027, 12, 23), maintenant), 41700);
    expect(epargneMensuelleConseillee(500000, DateTime(2027, 12, 24), maintenant), 41700);
    // 11 mois et quelques jours : 11 mois entiers.
    expect(epargneMensuelleConseillee(110000, DateTime(2027, 12, 10), maintenant), 10000);
    // Moins d'un mois : tout le reste en une fois.
    expect(epargneMensuelleConseillee(20000, DateTime(2027, 1, 5), maintenant), 20000);
    expect(epargneMensuelleConseillee(0, DateTime(2027, 12, 23), maintenant), isNull, reason: 'objectif atteint');
    expect(epargneMensuelleConseillee(10000, DateTime(2026, 12, 23), maintenant), isNull, reason: 'date du jour');
    expect(epargneMensuelleConseillee(10000, DateTime(2026, 1, 1), maintenant), isNull, reason: 'date dépassée');
  });

  test('jour relatif des listes groupées', () {
    final n = DateTime(2026, 12, 24, 10);
    expect(jourRelatif(DateTime(2026, 12, 24, 0, 5), maintenant: n), 'Aujourd’hui');
    expect(jourRelatif(DateTime(2026, 12, 23, 23, 59), maintenant: n), 'Hier');
    expect(jourRelatif(DateTime(2026, 12, 2), maintenant: n), '2 décembre');
    expect(jourRelatif(DateTime(2025, 3, 3), maintenant: n), '3 mars 2025');
    expect(heureCourte(DateTime(2026, 1, 1, 9, 5)), '09:05');
  });
}
