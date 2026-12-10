import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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

// ---------------------------------------------------------------------------
// Éléments communs aux écrans dynamiques
// ---------------------------------------------------------------------------

void showSnack(BuildContext context, String text, {Color? color}) =>
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(text), backgroundColor: color));

/// En-tête blanc : retour (si possible) + titre + actions.
class ScreenHeader extends StatelessWidget {
  final String title;
  final List<Widget> actions;
  const ScreenHeader({super.key, required this.title, this.actions = const []});

  @override
  Widget build(BuildContext context) {
    final canPop = Navigator.of(context).canPop();
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.line)),
      ),
      child: Row(children: [
        if (canPop) ...[
          IconButton(
            onPressed: () => Navigator.of(context).pop(),
            icon: const Icon(Icons.chevron_left_rounded, color: AppColors.navy, size: 30),
          ),
          const SizedBox(width: 8),
        ] else
          const SizedBox(width: 8),
        Expanded(
          child: SizedBox(
            height: 48,
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text(title, overflow: TextOverflow.ellipsis, style: const TextStyle(
                fontSize: 24, fontWeight: FontWeight.w800, color: AppColors.navy,
              )),
            ),
          ),
        ),
        ...actions,
      ]),
    );
  }
}

class LoadingView extends StatelessWidget {
  const LoadingView({super.key});
  @override
  Widget build(BuildContext context) => const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: CircularProgressIndicator(color: AppColors.green),
        ),
      );
}

class ErrorView extends StatelessWidget {
  final Object? error;
  const ErrorView({super.key, this.error});
  @override
  Widget build(BuildContext context) => Center(
        child: EmptyState(
          icon: Icons.cloud_off_rounded,
          title: 'Impossible de charger les données',
          message: error == null
              ? 'Vérifiez votre connexion puis réessayez.'
              : 'Vérifiez votre connexion puis réessayez.\n($error)',
        ),
      );
}

/// StreamBuilder avec états de chargement et d'erreur par défaut.
/// Le flux doit être créé une seule fois (dans initState), pas dans build().
class StreamView<T> extends StatelessWidget {
  final Stream<T> stream;
  final Widget Function(BuildContext context, T data) builder;
  final Widget loading;
  const StreamView({
    super.key,
    required this.stream,
    required this.builder,
    this.loading = const LoadingView(),
  });

  @override
  Widget build(BuildContext context) => StreamBuilder<T>(
        stream: stream,
        builder: (context, snap) {
          if (snap.hasError) return ErrorView(error: snap.error);
          if (!snap.hasData) return loading;
          return builder(context, snap.data as T);
        },
      );
}

/// Bouton principal vert pleine largeur, avec indicateur de chargement.
class PrimaryButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  final double height;
  const PrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.height = 66,
  });

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        height: height,
        child: FilledButton(
          onPressed: busy ? null : onPressed,
          style: FilledButton.styleFrom(
            backgroundColor: AppColors.green,
            disabledBackgroundColor: AppColors.green.withValues(alpha: .6),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          ),
          child: busy
              ? const SizedBox(
                  width: 26, height: 26,
                  child: CircularProgressIndicator(color: Colors.white, strokeWidth: 3),
                )
              : Text(label, textAlign: TextAlign.center, style: const TextStyle(
                  fontSize: 18, fontWeight: FontWeight.w700,
                )),
        ),
      );
}

/// Champ de formulaire au style des maquettes.
class FormInput extends StatelessWidget {
  final TextEditingController controller;
  final String hint;
  final TextInputType type;
  final bool readOnly;
  final bool obscure;
  final VoidCallback? onTap;
  final List<TextInputFormatter>? formatters;
  final int? maxLength;
  final ValueChanged<String>? onChanged;
  const FormInput(this.controller, this.hint, {
    super.key,
    this.type = TextInputType.text,
    this.readOnly = false,
    this.obscure = false,
    this.onTap,
    this.formatters,
    this.maxLength,
    this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: const BorderSide(color: Color(0xFFD5DCE8)),
    );
    return TextField(
      controller: controller,
      keyboardType: type,
      readOnly: readOnly,
      obscureText: obscure,
      onTap: onTap,
      onChanged: onChanged,
      inputFormatters: formatters,
      maxLength: maxLength,
      style: const TextStyle(fontSize: 17, color: AppColors.ink),
      decoration: InputDecoration(
        hintText: hint,
        counterText: '',
        hintStyle: const TextStyle(fontSize: 17, color: AppColors.muted),
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
        border: border,
        enabledBorder: border,
        focusedBorder: border.copyWith(
          borderSide: const BorderSide(color: AppColors.green, width: 1.5),
        ),
      ),
    );
  }
}

Widget formLabel(String text) => Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Text(text, style: const TextStyle(fontSize: 15, color: AppColors.muted)),
    );

/// Sélecteur à deux options ou plus (ex. opérateur Mobile Money).
class ChoiceRow extends StatelessWidget {
  final List<String> options;
  final String value;
  final ValueChanged<String> onChanged;
  final String Function(String)? labelOf;
  const ChoiceRow({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
    this.labelOf,
  });

  @override
  Widget build(BuildContext context) => Row(children: [
        for (var i = 0; i < options.length; i++) ...[
          if (i > 0) const SizedBox(width: 12),
          Expanded(
            child: GestureDetector(
              onTap: () => onChanged(options[i]),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 6),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: value == options[i] ? AppColors.greenSoft : Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: value == options[i] ? AppColors.green : const Color(0xFFD5DCE8),
                    width: 1.5,
                  ),
                ),
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(labelOf?.call(options[i]) ?? options[i], style: TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w700,
                    color: value == options[i] ? AppColors.green : AppColors.navy,
                  )),
                ),
              ),
            ),
          ),
        ],
      ]);
}

const mobileOperators = ['MTN MoMo', 'Airtel Money'];

/// Palette des coffres (cyclique).
const vaultPalette = [
  (icon: Icons.savings_outlined, color: AppColors.green, soft: AppColors.greenSoft),
  (icon: Icons.school_outlined, color: AppColors.blue, soft: AppColors.blueSoft),
  (icon: Icons.gpp_maybe_outlined, color: AppColors.orange, soft: AppColors.orangeSoft),
  (icon: Icons.home_outlined, color: AppColors.teal, soft: Color(0xFFE0F3F2)),
];

/// Demande un code (tontine, collecte) dans une boîte de dialogue.
Future<String?> askCode(BuildContext context, String title, String hint) {
  final ctrl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: TextField(
        controller: ctrl,
        autofocus: true,
        decoration: InputDecoration(hintText: hint),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: AppColors.green),
          onPressed: () => Navigator.pop(ctx, ctrl.text),
          child: const Text('Valider'),
        ),
      ],
    ),
  ).whenComplete(ctrl.dispose);
}
