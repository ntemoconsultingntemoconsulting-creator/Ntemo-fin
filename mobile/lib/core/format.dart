import 'package:flutter/services.dart';

/// Formate un montant en FCFA avec des espaces comme séparateurs de milliers.
String fcfa(num value) {
  final negative = value < 0;
  final digits = value.abs().round().toString();
  final buffer = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buffer.write(' ');
    buffer.write(digits[i]);
  }
  return negative ? '-$buffer' : buffer.toString();
}

/// Lit un montant saisi (« 25 000 » → 25000). Retourne 0 si invalide.
int parseAmount(String text) =>
    int.tryParse(text.replaceAll(RegExp(r'\D'), '')) ?? 0;

/// Formate la saisie d'un montant au fil de la frappe : « 25000 » → « 25 000 ».
class AmountInputFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final value = parseAmount(newValue.text);
    final text = value == 0 ? '' : fcfa(value);
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}

String _two(int n) => n.toString().padLeft(2, '0');

const _months = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];
const _weekdays = [
  'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche',
];

/// 14/11/2026
String dateShort(DateTime d) => '${_two(d.day)}/${_two(d.month)}/${d.year}';

/// 14/11
String dayMonth(DateTime d) => '${_two(d.day)}/${_two(d.month)}';

/// 12/2027
String monthYear(DateTime d) => '${_two(d.month)}/${d.year}';

/// Vendredi 14 novembre
String longDate(DateTime d) => '${_weekdays[d.weekday - 1]} ${d.day} ${_months[d.month - 1]}';

/// 09:14
String hhmm(DateTime d) => '${_two(d.hour)}:${_two(d.minute)}';

DateTime startOfDay(DateTime d) => DateTime(d.year, d.month, d.day);

/// « Aujourd’hui », « Hier » ou 14/11.
String relativeDay(DateTime d) {
  final today = startOfDay(DateTime.now());
  final day = startOfDay(d);
  final diff = today.difference(day).inDays;
  if (diff == 0) return 'Aujourd’hui';
  if (diff == 1) return 'Hier';
  return dayMonth(d);
}

/// « aujourd’hui, 09:14 », « hier, 21:47 » ou « 14/11, 08:00 ».
String relativeDateTime(DateTime d) => '${relativeDay(d).toLowerCase()}, ${hhmm(d)}';

/// « Grâce Nkounkou » → « GN ».
String initials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/// « Grâce Nkounkou » → « Grâce N. »
String shortName(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.length < 2) return name.trim();
  return '${parts.first} ${parts[1][0].toUpperCase()}.';
}
