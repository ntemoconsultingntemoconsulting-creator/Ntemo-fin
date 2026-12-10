import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/core/format.dart';
import 'package:ntemo_mobile/data/models.dart';

void main() {
  group('format', () {
    test('fcfa sépare les milliers', () {
      expect(fcfa(0), '0');
      expect(fcfa(950), '950');
      expect(fcfa(25000), '25 000');
      expect(fcfa(1500000), '1 500 000');
      expect(fcfa(-35000), '-35 000');
    });

    test('parseAmount ignore les espaces et caractères', () {
      expect(parseAmount('25 000'), 25000);
      expect(parseAmount(''), 0);
      expect(parseAmount('abc'), 0);
    });

    test('AmountInputFormatter formate la saisie', () {
      final out = AmountInputFormatter().formatEditUpdate(
        TextEditingValue.empty, const TextEditingValue(text: '150000'));
      expect(out.text, '150 000');
      expect(out.selection.baseOffset, out.text.length);
    });

    test('initials et shortName', () {
      expect(initials('Grâce Nkounkou'), 'GN');
      expect(initials('Paul'), 'P');
      expect(initials('  '), '?');
      expect(shortName('Grâce Nkounkou'), 'Grâce N.');
    });

    test('dates', () {
      final d = DateTime(2026, 11, 14, 9, 5);
      expect(dateShort(d), '14/11/2026');
      expect(monthYear(d), '11/2026');
      expect(longDate(d), 'Samedi 14 novembre');
      expect(hhmm(d), '09:05');
    });
  });

  group('models', () {
    test('Wallet masque le numéro', () {
      expect(const Wallet('MTN MoMo', '061234512').masked, '06 •• •• 45 12');
    });

    test('Vault libre si non bloqué ou date passée', () {
      Vault v({required bool locked, DateTime? unlock}) => Vault(
        id: 'x', name: 'n', colorIndex: 0, saved: 50, target: 200,
        unlockDate: unlock, locked: locked);
      expect(v(locked: false).isFree, isTrue);
      expect(v(locked: true, unlock: DateTime(2000)).isFree, isTrue);
      expect(v(locked: true, unlock: DateTime(2999)).isFree, isFalse);
      expect(v(locked: false).progress, .25);
    });

    test('AppConfig plafonds par niveau', () {
      expect(AppConfig.defaults.limitForLevel(1), 50000);
      expect(AppConfig.defaults.limitForLevel(2), 200000);
      expect(AppConfig.defaults.limitForLevel(9), 1000000);
    });
  });
}
