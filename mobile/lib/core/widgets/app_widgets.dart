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
  const AppScrollPage({super.key, required this.title, required this.children, this.bottom});

  @override
  Widget build(BuildContext context) => AppPage(
    title: title,
    bottom: bottom,
    child: ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      children: children,
    ),
  );
}

Widget vGap([double height = 12]) => SizedBox(height: height);

Widget sectionTitle(String title, {String? action}) => Padding(
  padding: const EdgeInsets.only(bottom: 10, top: 8),
  child: Row(children: [
    Expanded(child: Text(title, style: const TextStyle(
      fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.navy,
    ))),
    if (action != null) Text(action, style: const TextStyle(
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
