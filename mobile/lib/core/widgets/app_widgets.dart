import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'mouvement.dart';
import '../app_theme.dart';
import '../app_icones.dart';
import '../preferences_app.dart';

/// Retour à l'écran précédent : un bouton rond blanc, posé sur le fond.
class BoutonRetour extends StatelessWidget {
  const BoutonRetour({super.key});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 16),
    child: Center(
      child: IconButton(
        tooltip: context.tr('Retour', 'Back'),
        onPressed: () => Navigator.of(context).maybePop(),
        style: IconButton.styleFrom(
          backgroundColor: Theme.of(context).colorScheme.surface,
          fixedSize: const Size(44, 44),
          elevation: 2,
          shadowColor: const Color(0x33003DA5),
        ),
        icon: Icon(AppIcones.retour, size: 20, color: Theme.of(context).colorScheme.onSurface),
      ),
    ),
  );
}

class AppPage extends StatelessWidget {
  final String title;
  final Widget child;
  final Widget? bottom;
  /// Boutons à droite du titre (facultatif).
  final List<Widget>? actions;
  const AppPage({super.key, required this.title, required this.child, this.bottom, this.actions});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      leading: Navigator.of(context).canPop() ? const BoutonRetour() : null,
      leadingWidth: 68,
      title: Text(title),
      actions: actions,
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
  final List<Widget>? actions;
  const AppScrollPage({super.key, required this.title, required this.children, this.bottom, this.onRefresh, this.actions});

  @override
  Widget build(BuildContext context) {
    // Les blocs de l'écran arrivent en cascade (fondu et légère montée).
    final liste = ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      children: [
        for (final (i, enfant) in children.indexed) enfant is Apparition || i > 8 ? enfant : Apparition(rang: i, child: enfant),
      ],
    );
    return AppPage(
      title: title,
      bottom: bottom,
      actions: actions,
      child: onRefresh == null ? liste : RefreshIndicator(onRefresh: onRefresh!, child: liste),
    );
  }
}

Widget vGap([double height = 12]) => SizedBox(height: height);

Widget sectionTitle(String title, {String? action, VoidCallback? onAction}) => Padding(
  padding: EdgeInsets.only(bottom: onAction == null ? 12 : 4, top: AppSpace.xl),
  child: Row(children: [
    Expanded(child: Semantics(header: true, child: Text(title, style: AppTexte.titreSection))),
    if (action != null && onAction != null)
      TextButton(onPressed: onAction, child: Text(action, style: const TextStyle(fontWeight: FontWeight.w600)))
    else if (action != null) Text(action, style: const TextStyle(
      color: AppColors.green, fontWeight: FontWeight.w600,
    )),
  ]),
);

/// Surface Material bordée pour les cartes et leurs effets tactiles.
Widget appCard(Widget child, {
  EdgeInsets padding = const EdgeInsets.all(AppSpace.l),
  Color? color,
}) => Builder(builder: (context) {
  final palette = Theme.of(context).colorScheme;
  return Material(
    color: color ?? palette.surfaceContainerLow,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    clipBehavior: Clip.antiAlias,
    child: Container(width: double.infinity, padding: padding, child: child),
  );
});

Widget appLabel(String text) => Padding(
  padding: const EdgeInsets.only(bottom: 6),
  child: Text(text, style: const TextStyle(
    fontSize: 12, fontWeight: FontWeight.w500,
  )),
);

/// Bouton principal : bleu, en pilule (comme sur les écrans de connexion).
Widget appButton(String text, {VoidCallback? onPressed}) => Pression(
  onTap: onPressed,
  child: SizedBox(
  width: double.infinity,
  height: 54,
  child: FilledButton(
    style: FilledButton.styleFrom(
      backgroundColor: AppColors.blue,
      disabledBackgroundColor: AppColors.blue.withValues(alpha: .45),
      disabledForegroundColor: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppSpace.l)),
    ),
    // Petite vibration : le bouton principal « répond » au doigt.
    onPressed: onPressed == null ? null : () {
      HapticFeedback.lightImpact();
      onPressed();
    },
    child: Text(text, style: const TextStyle(
      fontSize: 16, fontWeight: FontWeight.w700,
    )),
  ),
  ),
);

/// Bouton secondaire : contour en pilule, même hauteur que [appButton].
Widget appButtonContour(String text, {VoidCallback? onPressed, IconData? icone}) => Pression(
  onTap: onPressed,
  child: SizedBox(
    width: double.infinity,
    height: 54,
    child: icone == null
        ? OutlinedButton(onPressed: onPressed, child: Text(text, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)))
        : OutlinedButton.icon(
            onPressed: onPressed,
            icon: Icon(icone, size: 20),
            label: Text(text, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          ),
  ),
);

/// Dégradé de la marque (bleu foncé → bleu principal → bleu lumineux), pour les cartes d'en-tête.
const degradeMarque = [AppColors.navy, AppColors.blue, Color(0xFF214C79)];

/// Dégradé d'une couleur (catégorie de coffre…) : plus sombre en haut à gauche, plus clair en bas.
List<Color> degradeDe(Color c) => [Color.lerp(c, Colors.black, .35)!, c, Color.lerp(c, Colors.white, .15)!];

/// Carte d'en-tête dans le dégradé de la marque, avec des cercles décoratifs.
class CarteDegrade extends StatelessWidget {
  final Widget child;
  final List<Color> couleurs;
  const CarteDegrade({
    super.key,
    required this.child,
    this.couleurs = degradeMarque,
  });

  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(28),
      gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: couleurs),
      boxShadow: [BoxShadow(color: couleurs.first.withValues(alpha: .28), blurRadius: 16, offset: const Offset(0, 6))],
    ),
    clipBehavior: Clip.antiAlias,
    child: Stack(
      children: [
        Positioned(right: -60, top: -70, child: _cercle(200, .08)),
        Positioned(left: -30, bottom: -90, child: _cercle(160, .05)),
        Padding(padding: const EdgeInsets.fromLTRB(22, 22, 22, 20), child: child),
      ],
    ),
  );

  static Widget _cercle(double taille, double opacite) => Container(
    width: taille,
    height: taille,
    decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: opacite)),
  );
}

Widget appPill(String text, {
  Color color = AppColors.green,
  Color? background,
}) => Container(
  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
  decoration: BoxDecoration(
    color: background ?? color.withValues(alpha: .10),
    borderRadius: BorderRadius.circular(30),
  ),
  child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(
    color: color, fontSize: 10, fontWeight: FontWeight.w700,
  )),
);

Widget infoRow(String label, String value, {Color? valueColor}) => Builder(
  builder: (context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Expanded(flex: 5, child: Text(label, style: TextStyle(
        color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13,
      ))),
      const SizedBox(width: 12),
      Expanded(flex: 6, child: Text(value, textAlign: TextAlign.right, style: TextStyle(
        color: valueColor, fontSize: 13, fontWeight: FontWeight.w700, fontFeatures: const [FontFeature.tabularFigures()],
      ))),
    ]),
  ),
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

Widget appItemTile(IconData icon, String title, String subtitle, {Widget? trailing}) => Builder(
  builder: (context) => ListTile(
    contentPadding: EdgeInsets.zero,
    leading: CircleAvatar(
      backgroundColor: Theme.of(context).colorScheme.primaryContainer,
      child: Icon(icon, color: Theme.of(context).colorScheme.primary, size: 20),
    ),
    title: Text(title, style: const TextStyle(
      fontSize: 14, fontWeight: FontWeight.w700,
    )),
    subtitle: Text(subtitle, style: TextStyle(
      fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant,
    )),
    trailing: trailing,
  ),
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
      TuileIcone(icone: icon, taille: 64),
      vGap(14),
      Text(title, textAlign: TextAlign.center, style: TextStyle(
        color: Theme.of(context).colorScheme.onSurface, fontWeight: FontWeight.w700, fontSize: 16,
      )),
      vGap(6),
      Text(message, textAlign: TextAlign.center, style: TextStyle(
        color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13, height: 1.4,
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
      hintStyle: const TextStyle(color: Color(0xFF98A2B3)),
      counterText: '',
      filled: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: AppColors.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: AppColors.line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: AppColors.blue, width: 1.6),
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
          const Icon(AppIcones.erreur, color: Color(0xFFB3261E), size: 18),
          const SizedBox(width: 8),
          Expanded(child: Text(message, style: const TextStyle(color: Color(0xFF8C1D18), fontSize: 12))),
        ]),
      );

/// Champ de date : même allure que les champs de saisie (blanc, bordure fine, icône de calendrier).
/// Le lecteur d'écran annonce la valeur affichée (« Choisir » ou la date), puis le libellé.
class ChampDate extends StatelessWidget {
  final String libelle;
  final DateTime? valeur;
  final VoidCallback? onTap;
  final String vide;
  const ChampDate({super.key, required this.libelle, required this.valeur, required this.onTap, this.vide = 'Choisir'});

  static String _lisible(DateTime d) => '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';

  @override
  Widget build(BuildContext context) {
    final texte = valeur == null ? vide : _lisible(valeur!);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ExcludeSemantics(child: appLabel(libelle)),
        Semantics(
          button: true,
          label: '$texte, $libelle',
          excludeSemantics: true,
          onTap: onTap,
          child: Material(
            color: Theme.of(context).colorScheme.surface,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: Theme.of(context).colorScheme.outlineVariant)),
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        texte,
                        style: TextStyle(
                          fontSize: 15,
                          color: valeur == null ? const Color(0xFF98A2B3) : Theme.of(context).colorScheme.onSurface,
                          fontWeight: valeur == null ? FontWeight.w400 : FontWeight.w600,
                        ),
                      ),
                    ),
                    Icon(AppIcones.calendrier, size: 18, color: Theme.of(context).colorScheme.primary),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Pastille de choix (montant rapide, filtre) : arrondie, pleine et bleue quand elle est choisie.
class PuceChoix extends StatelessWidget {
  final String texte;
  final bool choisi;
  final VoidCallback onTap;
  /// Libellé lu par le lecteur d'écran, s'il diffère du texte.
  final String? semantique;
  /// Chiffres à chasse fixe (montants).
  final bool chiffres;
  const PuceChoix({super.key, required this.texte, required this.choisi, required this.onTap, this.semantique, this.chiffres = false});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: choisi,
    label: semantique ?? texte,
    excludeSemantics: true,
    onTap: onTap,
    child: AnimatedContainer(
      duration: const Duration(milliseconds: 180),
      decoration: ShapeDecoration(
        color: choisi ? AppColors.blue : Theme.of(context).colorScheme.surface,
        shape: StadiumBorder(side: BorderSide(color: choisi ? AppColors.blue : Theme.of(context).colorScheme.outlineVariant, width: 1.5)),
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Text(
              texte,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: choisi ? Colors.white : Theme.of(context).colorScheme.onSurface,
                fontFeatures: chiffres ? const [FontFeature.tabularFigures()] : null,
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/// Icône sur une tuile arrondie teintée (pastille des listes, des états vides…).
class TuileIcone extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  final Color? fond;
  final double taille;
  const TuileIcone({super.key, required this.icone, this.couleur = AppColors.blue, this.fond, this.taille = 44});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final active = switch (couleur) {
      AppColors.blue => palette.primary,
      AppColors.green => palette.secondary,
      AppColors.rouge => palette.error,
      _ => couleur,
    };
    return Container(
    width: taille,
    height: taille,
    decoration: BoxDecoration(color: fond ?? active.withValues(alpha: .1), shape: BoxShape.circle),
    child: Icon(icone, color: active, size: taille * .5),
    );
  }
}

/// Barre de progression arrondie, qui se remplit à l'affichage.
class BarreProgression extends StatelessWidget {
  final double valeur;
  final Color couleur;
  final Color fond;
  final double hauteur;
  const BarreProgression({super.key, required this.valeur, required this.couleur, this.fond = AppColors.line, this.hauteur = 8});

  @override
  Widget build(BuildContext context) {
    final v = valeur.clamp(0.0, 1.0);
    final reduit = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return ExcludeSemantics(
      child: ClipRRect(
        borderRadius: BorderRadius.circular(hauteur),
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: reduit ? v : 0, end: v),
          duration: const Duration(milliseconds: 900),
          curve: const Cubic(0.2, 0.8, 0.2, 1),
          builder: (_, x, _) => LinearProgressIndicator(value: x, minHeight: hauteur, backgroundColor: fond, color: couleur),
        ),
      ),
    );
  }
}

/// Carte touchable (bleu très clair) : s'enfonce légèrement au toucher, annoncée comme un bouton avec
/// une phrase complète (les éléments internes sont remplacés par cette annonce).
class CarteTouchable extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  final String annonce;
  final EdgeInsetsGeometry padding;
  const CarteTouchable({super.key, required this.child, required this.annonce, this.onTap, this.padding = const EdgeInsets.all(16)});

  @override
  State<CarteTouchable> createState() => _CarteTouchableState();
}

class _CarteTouchableState extends State<CarteTouchable> {
  bool _appui = false;

  @override
  Widget build(BuildContext context) {
    final reduit = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return Semantics(
      button: widget.onTap != null,
      label: widget.annonce,
      onTap: widget.onTap,
      excludeSemantics: true,
      child: Listener(
        onPointerDown: (_) => setState(() => _appui = widget.onTap != null),
        onPointerUp: (_) => setState(() => _appui = false),
        onPointerCancel: (_) => setState(() => _appui = false),
        child: AnimatedScale(
          scale: _appui && !reduit ? .98 : 1,
          duration: const Duration(milliseconds: 160),
          child: Material(
            color: Theme.of(context).colorScheme.surfaceContainerLow,
            borderRadius: BorderRadius.circular(22),
            clipBehavior: Clip.antiAlias,
            child: InkWell(onTap: widget.onTap, child: Padding(padding: widget.padding, child: widget.child)),
          ),
        ),
      ),
    );
  }
}

/// Carte « ajouter » (nouveau coffre, nouvelle tontine…) : contour bleu clair, signe plus.
class CarteAjout extends StatelessWidget {
  final String texte;
  final VoidCallback onTap;
  const CarteAjout({super.key, required this.texte, required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: texte,
    excludeSemantics: true,
    onTap: onTap,
    child: Material(
      color: Theme.of(context).colorScheme.primaryContainer.withValues(alpha: .5),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22), side: const BorderSide(color: Color(0xFFC9D8F5), width: 1.5)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 18),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(AppIcones.ajouter, color: Theme.of(context).colorScheme.primary, size: 20),
              const SizedBox(width: 8),
              Flexible(child: Text(texte, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.primary))),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Page d'un onglet (Coffres, Tontines, Collectes, Profil) : grand titre, bouton d'action rond
/// facultatif, contenu qui défile, tirer pour actualiser.
class PageOnglet extends StatelessWidget {
  final String titre;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  /// Bouton rond à droite du titre (ex. : créer).
  final IconData? actionIcone;
  final String? actionLibelle;
  final VoidCallback? onAction;
  /// Halo bleu léger en haut de la page (Profil).
  final bool halo;
  /// Bouton rond de retour, à gauche du titre (onglet : retour à l'accueil). Absent, il apparaît
  /// seul si l'écran a été ouvert par-dessus un autre.
  final VoidCallback? retour;
  /// Petite ligne sous le titre (« 2 coffres sur 3 permis par votre offre »).
  final String? sousTitre;
  const PageOnglet({super.key, required this.titre, required this.children, this.onRefresh, this.actionIcone, this.actionLibelle, this.onAction, this.halo = false, this.retour, this.sousTitre});

  @override
  Widget build(BuildContext context) {
    final retour = this.retour ?? (ModalRoute.of(context)?.isFirst == false ? () => Navigator.of(context).maybePop() : null);
    final liste = ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(AppSpace.page, AppSpace.l, AppSpace.page, AppSpace.xxl),
      children: [
        Row(
          children: [
            if (retour != null) ...[
              IconButton(
                tooltip: context.tr('Retour', 'Back'),
                onPressed: retour,
                style: IconButton.styleFrom(
                  backgroundColor: Theme.of(context).colorScheme.surfaceContainerLow,
                  fixedSize: const Size(44, 44),
                ),
                icon: Icon(AppIcones.retour, size: 20, color: Theme.of(context).colorScheme.onSurface),
              ),
              const SizedBox(width: AppSpace.m),
            ],
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                // Le titre tient sur une ligne : il rétrécit plutôt que de se couper (petit écran, grand texte).
                FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(titre, maxLines: 1, style: AppTexte.titreEcran)),
                if (sousTitre != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(sousTitre!, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: FontWeight.w500)),
                  ),
              ]),
            ),
            if (actionIcone != null && onAction != null)
              IconButton(
                tooltip: actionLibelle,
                onPressed: onAction,
                style: IconButton.styleFrom(
                  backgroundColor: AppColors.blue,
                  foregroundColor: Colors.white,
                  fixedSize: const Size(46, 46),
                  elevation: 3,
                  shadowColor: const Color(0x4D1554C0),
                ),
                icon: Icon(actionIcone, size: 22),
              ),
          ],
        ),
        vGap(AppSpace.l),
        ...children,
      ],
    );
    // Sous la barre d'état du téléphone (heure, batterie) : le retour et le titre restent visibles.
    final corps = SafeArea(bottom: false, child: onRefresh == null ? liste : RefreshIndicator(onRefresh: onRefresh!, child: liste));
    if (!halo) return Scaffold(body: corps);
    final palette = Theme.of(context).colorScheme;
    final sombre = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      body: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topRight,
            end: const Alignment(-.4, .2),
            colors: [palette.primary.withValues(alpha: sombre ? .18 : .12), palette.surface.withValues(alpha: 0)],
          ),
        ),
        child: corps,
      ),
    );
  }
}

/// Action rapide d'une liste (rejoindre, créer…) : tuile d'icône et libellé, dans une carte
/// (pleine pour l'action principale).
class CarteAction extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final bool principal;
  final VoidCallback onTap;
  const CarteAction({super.key, required this.icone, required this.libelle, required this.onTap, this.principal = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final encre = principal ? Colors.white : palette.onSurface;
    return Semantics(
      button: true,
      label: libelle,
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: principal ? AppColors.navy : palette.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: principal ? BorderSide.none : BorderSide(color: palette.outlineVariant),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    TuileIcone(
                      icone: icone,
                      taille: 34,
                      couleur: principal ? Colors.white : palette.primary,
                      fond: principal ? Colors.white.withValues(alpha: .16) : palette.primaryContainer,
                    ),
                    const Spacer(),
                    Icon(AppIcones.suivant, size: 15, color: encre),
                  ],
                ),
                vGap(AppSpace.m),
                Text(
                  libelle,
                  style: TextStyle(fontSize: 14, height: 1.3, fontWeight: FontWeight.w700, color: encre),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Ligne d'un menu (Profil, Sécurité…) : tuile d'icône, titre, précision facultative et flèche
/// (ou un élément à droite, ex. un interrupteur). Annoncée comme un bouton avec une phrase complète.
class LigneMenu extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String? detail;
  /// Précision à faire remarquer (action attendue) : en orange.
  final bool alerte;
  final Color couleur;
  final VoidCallback? onTap;
  final Widget? droite;
  /// Icône seule, sans tuile de couleur (lignes du Profil).
  final bool simple;
  const LigneMenu({
    super.key,
    required this.icone,
    required this.titre,
    this.detail,
    this.alerte = false,
    this.couleur = AppColors.blue,
    this.onTap,
    this.droite,
    this.simple = false,
  });

  @override
  Widget build(BuildContext context) {
    final contenu = Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: 13),
      child: Row(
        children: [
          if (simple)
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(color: Theme.of(context).colorScheme.surface, shape: BoxShape.circle),
              child: Icon(icone, size: 21, color: Theme.of(context).colorScheme.primary),
            )
          else
            TuileIcone(icone: icone, couleur: couleur, taille: 38),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titre, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface)),
                if (detail != null) ...[
                  const SizedBox(height: 2),
                  Text(detail!, style: TextStyle(fontSize: 12.5, color: alerte ? const Color(0xFFB26A00) : Theme.of(context).colorScheme.onSurfaceVariant)),
                ],
              ],
            ),
          ),
          droite ?? (onTap != null ? Icon(AppIcones.suivant, color: Theme.of(context).colorScheme.onSurfaceVariant, size: 18) : const SizedBox.shrink()),
        ],
      ),
    );
    if (onTap == null) return contenu;
    return Semantics(
      button: true,
      label: detail == null ? titre : '$titre. $detail',
      excludeSemantics: true,
      onTap: onTap,
      child: InkWell(onTap: onTap, child: contenu),
    );
  }
}

/// Groupe de lignes de menu dans une carte, séparées par un trait fin.
class GroupeMenu extends StatelessWidget {
  final List<Widget> lignes;
  const GroupeMenu({super.key, required this.lignes});

  @override
  Widget build(BuildContext context) => appCard(
    Column(
      children: [
        for (final (i, l) in lignes.indexed) ...[
          if (i > 0) Divider(height: 1, indent: 66, endIndent: AppSpace.l, color: Theme.of(context).colorScheme.outlineVariant),
          l,
        ],
      ],
    ),
    padding: const EdgeInsets.symmetric(vertical: AppSpace.xs),
  );
}

/// Message de réussite après une action (annoncé par le lecteur d'écran) : fond vert clair.
class BandeauSucces extends StatelessWidget {
  final String texte;
  const BandeauSucces({super.key, required this.texte});

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      padding: const EdgeInsets.all(AppSpace.m),
      decoration: BoxDecoration(color: Theme.of(context).colorScheme.secondaryContainer, borderRadius: BorderRadius.circular(18)),
      child: Row(
        children: [
          TuileIcone(icone: AppIcones.succes, couleur: AppColors.green, fond: Theme.of(context).colorScheme.surface, taille: 34),
          const SizedBox(width: AppSpace.m),
          Expanded(child: Text(texte, style: TextStyle(color: Theme.of(context).colorScheme.secondary, fontWeight: FontWeight.w700, fontSize: 13.5))),
        ],
      ),
    ),
  );
}

/// Pastille de choix avec une icône (catégorie d'un coffre, d'une collecte…) : contour fin,
/// pleine de sa couleur une fois choisie. Annoncée par son seul libellé.
class PuceIcone extends StatelessWidget {
  final String texte;
  final IconData icone;
  final Color couleur;
  final bool choisi;
  final VoidCallback onTap;
  const PuceIcone({super.key, required this.texte, required this.icone, required this.couleur, required this.choisi, required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: choisi,
    label: texte,
    excludeSemantics: true,
    onTap: onTap,
    child: AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      decoration: BoxDecoration(
        color: choisi ? couleur : Theme.of(context).colorScheme.surface,
        borderRadius: BorderRadius.circular(30),
        border: Border.all(color: choisi ? couleur : Theme.of(context).colorScheme.outlineVariant),
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 9, 16, 9),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(icone, size: 18, color: choisi ? Colors.white : couleur),
                const SizedBox(width: 6),
                Text(texte, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: choisi ? Colors.white : Theme.of(context).colorScheme.onSurface)),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

/// Partie d'un formulaire dans une carte : tuile d'icône et titre, aide facultative, puis le contenu.
class CarteSection extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String? aide;
  final List<Widget> champs;
  const CarteSection({super.key, required this.icone, required this.titre, this.aide, required this.champs});

  @override
  Widget build(BuildContext context) => appCard(
    Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            TuileIcone(icone: icone, taille: 36),
            const SizedBox(width: AppSpace.m),
            Expanded(child: Text(titre, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface))),
          ],
        ),
        if (aide != null) ...[
          vGap(AppSpace.s),
          Text(aide!, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 12.5, height: 1.4)),
        ],
        vGap(AppSpace.l),
        ...champs,
      ],
    ),
  );
}

/// Étape d'un formulaire de création : numéro dans une pastille, titre, aide, puis ses champs,
/// dans un bloc clair.
class SectionNumerotee extends StatelessWidget {
  final int numero;
  final String titre;
  final String? aide;
  final Color couleur;
  final List<Widget> children;
  const SectionNumerotee({super.key, required this.numero, required this.titre, this.aide, this.couleur = AppColors.blue, required this.children});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(AppSpace.l, AppSpace.l, AppSpace.l, AppSpace.l),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(22)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          AnimatedContainer(
            duration: Mouvement.moyen,
            width: 28,
            height: 28,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: couleur, shape: BoxShape.circle),
            child: ExcludeSemantics(child: Text('$numero', style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800))),
          ),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Semantics(
              header: true,
              child: Text(titre, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: palette.onSurface)),
            ),
          ),
        ]),
        if (aide != null) ...[
          vGap(AppSpace.xs),
          Padding(
            padding: const EdgeInsets.only(left: 40),
            child: Text(aide!, style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant, height: 1.4)),
          ),
        ],
        vGap(AppSpace.l),
        ...children,
      ]),
    );
  }
}

/// Grille de choix (catégories) : une tuile par choix, icône dans une pastille et libellé ;
/// la tuile choisie prend sa couleur.
class GrilleChoix extends StatelessWidget {
  /// (code, libellé, icône, couleur).
  final List<(String, String, IconData, Color)> choix;
  final String choisi;
  final ValueChanged<String> onChoix;
  final int colonnes;
  const GrilleChoix({super.key, required this.choix, required this.choisi, required this.onChoix, this.colonnes = 4});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return LayoutBuilder(builder: (context, contraintes) {
      const ecart = 8.0;
      final largeur = (contraintes.maxWidth - ecart * (colonnes - 1)) / colonnes;
      return Wrap(spacing: ecart, runSpacing: ecart, children: [
        for (final (code, libelle, icone, couleur) in choix)
          SizedBox(
            width: largeur,
            child: Semantics(
              inMutuallyExclusiveGroup: true,
              checked: code == choisi,
              button: true,
              label: libelle,
              excludeSemantics: true,
              onTap: () => onChoix(code),
              child: Pression(
                onTap: () => onChoix(code),
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => onChoix(code),
                  child: AnimatedContainer(
                    duration: Mouvement.court,
                    padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 2),
                    constraints: const BoxConstraints(minHeight: 92),
                    decoration: BoxDecoration(
                      color: code == choisi ? couleur.withValues(alpha: .1) : palette.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: code == choisi ? couleur : Colors.transparent, width: 1.6),
                    ),
                    child: Column(children: [
                      AnimatedContainer(
                        duration: Mouvement.court,
                        width: 38,
                        height: 38,
                        decoration: BoxDecoration(color: code == choisi ? couleur : couleur.withValues(alpha: .12), shape: BoxShape.circle),
                        child: Icon(icone, size: 19, color: code == choisi ? Colors.white : couleur),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        libelle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 11,
                          height: 1.15,
                          fontWeight: code == choisi ? FontWeight.w800 : FontWeight.w600,
                          color: code == choisi ? palette.onSurface : palette.onSurfaceVariant,
                        ),
                      ),
                    ]),
                  ),
                ),
              ),
            ),
          ),
      ]);
    });
  }
}

/// Raccourcis de date ou de montant : petites puces à toucher.
class PucesRaccourcis<T> extends StatelessWidget {
  final List<(String, T)> raccourcis;
  final T? choisi;
  final ValueChanged<T> onChoix;
  final Color couleur;
  const PucesRaccourcis({super.key, required this.raccourcis, required this.choisi, required this.onChoix, this.couleur = AppColors.blue});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Wrap(spacing: 6, runSpacing: 6, children: [
      for (final (libelle, valeur) in raccourcis)
        Semantics(
          button: true,
          selected: valeur == choisi,
          child: Material(
            color: valeur == choisi ? couleur : palette.surface,
            borderRadius: BorderRadius.circular(20),
            child: InkWell(
              borderRadius: BorderRadius.circular(20),
              onTap: () => onChoix(valeur),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                child: Text(libelle,
                    style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: valeur == choisi ? Colors.white : palette.onSurface)),
              ),
            ),
          ),
        ),
    ]);
  }
}

/// Saisie d'un code d'invitation à 8 caractères : grand champ centré, bouton « Coller »,
/// et huit repères qui se remplissent ; le cadre prend la couleur quand le code est complet.
class ChampCode extends StatelessWidget {
  final TextEditingController controller;
  final String libelle;
  final Key? cle;
  final Color couleur;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  const ChampCode({
    super.key,
    required this.controller,
    required this.libelle,
    this.cle,
    this.couleur = AppColors.blue,
    this.onChanged,
    this.onSubmitted,
  });

  static String nettoyer(String s) => s.replaceAll(RegExp(r'[\s-]'), '').toUpperCase();

  Future<void> _coller() async {
    final d = await Clipboard.getData(Clipboard.kTextPlain);
    final texte = nettoyer(d?.text ?? '').replaceAll(RegExp(r'[^A-Z0-9]'), '');
    if (texte.isEmpty) return;
    final code = texte.length > 8 ? texte.substring(0, 8) : texte;
    controller.value = TextEditingValue(text: code, selection: TextSelection.collapsed(offset: code.length));
    onChanged?.call(code);
  }

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final n = nettoyer(controller.text).length.clamp(0, 8);
        final complet = n == 8;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          appLabel(libelle),
          AnimatedContainer(
            duration: Mouvement.court,
            padding: const EdgeInsets.fromLTRB(12, 4, 6, 4),
            decoration: BoxDecoration(
              color: palette.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: complet ? couleur : palette.outlineVariant, width: complet ? 2 : 1.2),
            ),
            child: Row(children: [
              Icon(AppIcones.cle, size: 20, color: complet ? couleur : palette.onSurfaceVariant),
              Expanded(
                child: TextField(
                  key: cle,
                  controller: controller,
                  textAlign: TextAlign.center,
                  textCapitalization: TextCapitalization.characters,
                  autocorrect: false,
                  enableSuggestions: false,
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9 -]')),
                    LengthLimitingTextInputFormatter(10),
                    TextInputFormatter.withFunction((_, v) => v.copyWith(text: v.text.toUpperCase())),
                  ],
                  decoration: InputDecoration(
                    hintText: 'K7MP2QXA',
                    hintStyle: TextStyle(color: palette.onSurfaceVariant.withValues(alpha: .35), letterSpacing: 5),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    filled: false,
                    contentPadding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                  style: TextStyle(fontSize: 24, letterSpacing: 5, fontWeight: FontWeight.w800, color: palette.onSurface),
                  onChanged: onChanged,
                  onSubmitted: onSubmitted,
                ),
              ),
              TextButton(onPressed: _coller, child: const Text('Coller')),
            ]),
          ),
          vGap(AppSpace.s),
          Semantics(
            container: true,
            label: '$n caractère${n > 1 ? 's' : ''} sur 8',
            excludeSemantics: true,
            child: Row(children: [
              for (var i = 0; i < 8; i++) ...[
                if (i > 0) const SizedBox(width: 4),
                Expanded(
                  child: AnimatedContainer(
                    duration: Mouvement.court,
                    height: 4,
                    decoration: BoxDecoration(
                      color: i < n ? couleur : palette.surfaceContainerHigh,
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
              ],
            ]),
          ),
        ]);
      },
    );
  }
}

/// En-tête d'une page « avec un code » : grande pastille, titre et explication.
class EnteteCode extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String texte;
  final Color couleur;
  const EnteteCode({super.key, required this.icone, required this.titre, required this.texte, this.couleur = AppColors.blue});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Column(children: [
      Container(
        width: 84,
        height: 84,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: couleur.withValues(alpha: .08), shape: BoxShape.circle),
        child: Container(
          width: 60,
          height: 60,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(couleur, Colors.white, .25)!, couleur]),
          ),
          child: Icon(icone, color: Colors.white, size: 28),
        ),
      ),
      vGap(AppSpace.m),
      Semantics(
        header: true,
        child: Text(titre, textAlign: TextAlign.center, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: palette.onSurface, letterSpacing: -.3)),
      ),
      vGap(AppSpace.xs),
      Text(texte, textAlign: TextAlign.center, style: TextStyle(fontSize: 13.5, color: palette.onSurfaceVariant, height: 1.4)),
    ]);
  }
}
