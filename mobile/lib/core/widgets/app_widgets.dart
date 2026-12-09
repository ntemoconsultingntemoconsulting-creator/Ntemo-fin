import 'package:flutter/material.dart';
import '../app_theme.dart';

class AppPage extends StatelessWidget {
  final String title;
  final Widget child;
  final Widget? bottom;
  const AppPage({super.key, required this.title, required this.child, this.bottom});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(title, style: const TextStyle(
        fontWeight: FontWeight.w700, color: AppColors.navy,
      )),
    ),
    body: SafeArea(child: child),
    bottomNavigationBar: bottom == null
        ? null
        : SafeArea(child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: bottom!,
          )),
  );
}

class AppScrollPage extends StatelessWidget {
  final String title;
  final List<Widget> children;
  final Widget? bottom;
  /// Tirer vers le bas pour actualiser (facultatif).
  final Future<void> Function()? onRefresh;
  const AppScrollPage({super.key, required this.title, required this.children, this.bottom, this.onRefresh});

  @override
  Widget build(BuildContext context) {
    final liste = ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      children: children,
    );
    return AppPage(
      title: title,
      bottom: bottom,
      child: onRefresh == null ? liste : RefreshIndicator(onRefresh: onRefresh!, child: liste),
    );
  }
}

Widget vGap([double height = 12]) => SizedBox(height: height);

Widget sectionTitle(String title, {String? action, VoidCallback? onAction}) => Padding(
  padding: EdgeInsets.only(bottom: onAction == null ? 10 : 2, top: 8),
  child: Row(children: [
    Expanded(child: Text(title, style: const TextStyle(
      fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.navy,
    ))),
    if (action != null && onAction != null)
      TextButton(onPressed: onAction, child: Text(action, style: const TextStyle(fontWeight: FontWeight.w600)))
    else if (action != null) Text(action, style: const TextStyle(
      color: AppColors.green, fontWeight: FontWeight.w600,
    )),
  ]),
);

Widget appCard(Widget child, {
  EdgeInsets padding = const EdgeInsets.all(14),
  Color color = Colors.white,
}) => Container(
  width: double.infinity,
  padding: padding,
  decoration: BoxDecoration(
    color: color,
    borderRadius: BorderRadius.circular(16),
    border: Border.all(color: AppColors.line),
  ),
  child: child,
);

Widget appLabel(String text) => Padding(
  padding: const EdgeInsets.only(bottom: 6),
  child: Text(text, style: const TextStyle(
    fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w500,
  )),
);

Widget appButton(String text, {VoidCallback? onPressed}) => SizedBox(
  width: double.infinity,
  height: 50,
  child: FilledButton(
    style: FilledButton.styleFrom(
      backgroundColor: AppColors.green,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    onPressed: onPressed,
    child: Text(text, style: const TextStyle(
      fontSize: 15, fontWeight: FontWeight.w700,
    )),
  ),
);

Widget appPill(String text, {
  Color color = AppColors.green,
  Color? background,
}) => Container(
  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
  decoration: BoxDecoration(
    color: background ?? color.withValues(alpha: .10),
    borderRadius: BorderRadius.circular(30),
  ),
  child: Text(text, style: TextStyle(
    color: color, fontSize: 10, fontWeight: FontWeight.w700,
  )),
);

Widget infoRow(String label, String value, {Color valueColor = AppColors.ink}) =>
  Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(children: [
      Expanded(child: Text(label, style: const TextStyle(
        color: AppColors.muted, fontSize: 12,
      ))),
      Text(value, style: TextStyle(
        color: valueColor, fontSize: 12, fontWeight: FontWeight.w700,
      )),
    ]),
  );

Widget appField(String title, {
  String hint = '',
  TextInputType type = TextInputType.text,
  bool obscure = false,
}) => Column(
  crossAxisAlignment: CrossAxisAlignment.start,
  children: [
    appLabel(title),
    TextField(
      keyboardType: type,
      obscureText: obscure,
      decoration: InputDecoration(
        hintText: hint,
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.line),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.line),
        ),
      ),
    ),
  ],
);

Widget appItemTile(IconData icon, String title, String subtitle, {Widget? trailing}) =>
  ListTile(
    contentPadding: EdgeInsets.zero,
    leading: CircleAvatar(
      backgroundColor: const Color(0xFFEAF5EF),
      child: Icon(icon, color: AppColors.green, size: 20),
    ),
    title: Text(title, style: const TextStyle(
      fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink,
    )),
    subtitle: Text(subtitle, style: const TextStyle(
      fontSize: 11, color: AppColors.muted,
    )),
    trailing: trailing,
  );

class EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;
  const EmptyState({super.key, required this.icon, required this.title, required this.message});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 22, horizontal: 12),
    child: Column(children: [
      CircleAvatar(
        radius: 27,
        backgroundColor: const Color(0xFFEAF0F8),
        child: Icon(icon, color: AppColors.blue, size: 25),
      ),
      vGap(10),
      Text(title, textAlign: TextAlign.center, style: const TextStyle(
        color: AppColors.navy, fontWeight: FontWeight.w700,
      )),
      vGap(5),
      Text(message, textAlign: TextAlign.center, style: const TextStyle(
        color: AppColors.muted, fontSize: 11,
      )),
    ]),
  );
}

/// Champ de saisie relié à un contrôleur, avec validation, pour les vrais formulaires.
Widget appTextField(
  String title, {
  required TextEditingController controller,
  String hint = '',
  TextInputType type = TextInputType.text,
  TextCapitalization capitalization = TextCapitalization.none,
  String? Function(String?)? validator,
  int? maxLength,
  bool enabled = true,
  Key? key,
  Iterable<String>? autofillHints,
}) =>
    Padding(
      padding: const EdgeInsets.only(bottom: 12),
      // Libellé et champ fusionnés : le lecteur d'écran annonce le champ par son nom.
      child: MergeSemantics(child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          appLabel(title),
          TextFormField(
            key: key,
            controller: controller,
            keyboardType: type,
            textCapitalization: capitalization,
            validator: validator,
            maxLength: maxLength,
            enabled: enabled,
            autofillHints: autofillHints,
            decoration: appInputDecoration(hint),
          ),
        ],
      )),
    );

InputDecoration appInputDecoration(String hint) => InputDecoration(
      hintText: hint,
      counterText: '',
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.line),
      ),
    );

/// Bandeau d'erreur rouge, lisible, sous un formulaire.
Widget appErreur(String? message) => message == null
    ? const SizedBox.shrink()
    : Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: const Color(0xFFFDECEC),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Icon(Icons.error_outline, color: Color(0xFFB3261E), size: 18),
          const SizedBox(width: 8),
          Expanded(child: Text(message, style: const TextStyle(color: Color(0xFF8C1D18), fontSize: 12))),
        ]),
      );
