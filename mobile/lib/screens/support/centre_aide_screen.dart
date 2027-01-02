import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/aide.dart';
import 'nouvelle_reclamation_screen.dart';
import 'support_screen.dart';

/// Centre d'aide [SUP-01] : les réponses par thème, une recherche dans tous les articles et, si rien
/// ne répond, un accès direct au support.
class CentreAideScreen extends StatefulWidget {
  const CentreAideScreen({super.key});
  @override
  State<CentreAideScreen> createState() => _CentreAideScreenState();
}

class _CentreAideScreenState extends State<CentreAideScreen> {
  final _recherche = TextEditingController();

  @override
  void dispose() {
    _recherche.dispose();
    super.dispose();
  }

  void _ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final terme = _recherche.text.trim();
    final resultats = terme.isEmpty ? null : chercherAide(terme);
    return AppScrollPage(
      title: context.tr('Centre d’aide', 'Help centre'),
      children: [
        CarteNtemo(
          couleurs: CarteNtemo.bleu,
          proportions: false,
          entete: const EnteteCarte(icone: AppIcones.conseil, texte: 'Centre d’aide'),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Comment pouvons-nous vous aider ?', style: TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w800, height: 1.15)),
            vGap(AppSpace.xs),
            const Text('Des réponses pas à pas, tirées des règles de l’application.', style: TextStyle(color: blanc85, fontSize: 13, height: 1.4)),
            vGap(AppSpace.l),
            TextField(
              key: const Key('recherche-aide'),
              controller: _recherche,
              onChanged: (_) => setState(() {}),
              textInputAction: TextInputAction.search,
              style: const TextStyle(color: AppColors.ink),
              decoration: appInputDecoration('Rechercher un sujet').copyWith(
                filled: true,
                fillColor: Colors.white,
                prefixIcon: const Icon(AppIcones.recherche, size: 20, color: AppColors.blue),
                suffixIcon: terme.isEmpty
                    ? null
                    : IconButton(tooltip: 'Effacer', icon: const Icon(AppIcones.fermer, size: 18), onPressed: () => setState(_recherche.clear)),
              ),
            ),
          ]),
        ),
        if (resultats != null) ...[
          sectionTitle(resultats.isEmpty ? 'Aucun résultat' : '${resultats.length} article${resultats.length > 1 ? 's' : ''}'),
          if (resultats.isEmpty)
            appCard(const EmptyState(
              icon: AppIcones.recherche,
              title: 'Aucun article ne correspond',
              message: 'Essayez un autre mot, ou écrivez au support : il vous répondra dans l’application.',
            ))
          else
            GroupeAide(lignes: [
              for (final (t, a) in resultats) LigneArticle(article: a, theme: t, avecTheme: true, onTap: () => _ouvrir(ArticleAideScreen(article: a, theme: t))),
            ]),
        ] else ...[
          sectionTitle('Thèmes'),
          LayoutBuilder(builder: (context, c) {
            final colonnes = c.maxWidth < 330 ? 1 : 2;
            const ecart = 10.0;
            final largeur = (c.maxWidth - ecart * (colonnes - 1)) / colonnes;
            return Wrap(spacing: ecart, runSpacing: ecart, children: [
              for (final t in themesAide)
                SizedBox(width: largeur, child: _TuileTheme(theme: t, onTap: () => _ouvrir(ThemeAideScreen(theme: t)))),
            ]);
          }),
        ],
        vGap(AppSpace.l),
        _Contact(onSupport: () => _ouvrir(const SupportScreen())),
        vGap(AppSpace.l),
        const NoteInfo(
          icone: AppIcones.cadenas,
          texte: 'Le support NTÊMO ne vous demandera jamais votre code PIN ni votre mot de passe.',
        ),
      ],
    );
  }
}

class _TuileTheme extends StatelessWidget {
  final ThemeAide theme;
  final VoidCallback onTap;
  const _TuileTheme({required this.theme, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final n = theme.articles.length;
    return Semantics(
      button: true,
      label: '${theme.titre}, $n articles',
      excludeSemantics: true,
      child: Material(
        color: palette.surfaceContainerLow,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          key: Key('theme-${theme.code}'),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpace.l),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              TuileIcone(icone: theme.icone, couleur: theme.couleur, taille: 40),
              vGap(AppSpace.m),
              Text(theme.titre, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: palette.onSurface)),
              vGap(2),
              Text('$n article${n > 1 ? 's' : ''}', style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
            ]),
          ),
        ),
      ),
    );
  }
}

/// « Vous ne trouvez pas ? » : vers le support.
class _Contact extends StatelessWidget {
  final VoidCallback onSupport;
  const _Contact({required this.onSupport});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(color: palette.primaryContainer, borderRadius: BorderRadius.circular(20)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Vous ne trouvez pas la réponse ?', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: palette.onSurface)),
        vGap(4),
        Text('Écrivez au support NTÊMO : il vous répond dans l’application et vous prévient à chaque réponse.',
            style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant, height: 1.4)),
        vGap(AppSpace.m),
        appButtonContour('Écrire au support', icone: AppIcones.conseil, onPressed: onSupport),
      ]),
    );
  }
}

/// Les articles d'un thème.
class ThemeAideScreen extends StatelessWidget {
  final ThemeAide theme;
  const ThemeAideScreen({super.key, required this.theme});

  @override
  Widget build(BuildContext context) => AppScrollPage(
        title: theme.titre,
        children: [
          Row(children: [
            TuileIcone(icone: theme.icone, couleur: theme.couleur, taille: 48),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Text(
                '${theme.articles.length} article${theme.articles.length > 1 ? 's' : ''} pour vous guider.',
                style: TextStyle(fontSize: 13.5, color: Theme.of(context).colorScheme.onSurfaceVariant),
              ),
            ),
          ]),
          vGap(AppSpace.l),
          GroupeAide(lignes: [
            for (final a in theme.articles)
              LigneArticle(
                article: a,
                theme: theme,
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ArticleAideScreen(article: a, theme: theme))),
              ),
          ]),
        ],
      );
}

/// Un article : étapes numérotées, « Bon à savoir », puis écrire au support sur ce sujet.
class ArticleAideScreen extends StatelessWidget {
  final ArticleAide article;
  final ThemeAide theme;
  const ArticleAideScreen({super.key, required this.article, required this.theme});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final a = article;
    return AppScrollPage(
      title: theme.titre,
      children: [
        Text(a.titre, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: palette.onSurface, height: 1.2)),
        vGap(AppSpace.xs),
        Text(a.resume, style: TextStyle(fontSize: 14, color: palette.onSurfaceVariant, height: 1.4)),
        vGap(AppSpace.l),
        if (a.etapes.isNotEmpty)
          Container(
            padding: const EdgeInsets.all(AppSpace.l),
            decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
            child: Column(children: [
              for (final (i, e) in a.etapes.indexed) _Etape(numero: i + 1, texte: e, couleur: theme.couleur, derniere: i == a.etapes.length - 1),
            ]),
          ),
        if (a.bonASavoir != null) ...[
          vGap(AppSpace.m),
          EncadreInfo(icone: AppIcones.conseil, texte: a.bonASavoir!),
        ],
        vGap(AppSpace.xl),
        Text('Toujours bloqué ?', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: palette.onSurface)),
        vGap(AppSpace.s),
        appButtonContour(
          'Écrire au support',
          icone: AppIcones.conseil,
          onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => NouvelleReclamationScreen(categorie: a.categorie))),
        ),
      ],
    );
  }
}

class _Etape extends StatelessWidget {
  final int numero;
  final String texte;
  final Color couleur;
  final bool derniere;
  const _Etape({required this.numero, required this.texte, required this.couleur, required this.derniere});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Padding(
      padding: EdgeInsets.only(bottom: derniere ? 0 : AppSpace.m),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 28,
          height: 28,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: couleur.withValues(alpha: .12), shape: BoxShape.circle),
          child: Text('$numero', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: couleur)),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(texte, style: TextStyle(fontSize: 14, color: palette.onSurface, height: 1.45)),
          ),
        ),
      ]),
    );
  }
}

/// Un article dans une liste.
class LigneArticle extends StatelessWidget {
  final ArticleAide article;
  final ThemeAide theme;
  /// Dans les résultats de recherche : le thème est rappelé.
  final bool avecTheme;
  final VoidCallback onTap;
  const LigneArticle({super.key, required this.article, required this.theme, required this.onTap, this.avecTheme = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return InkWell(
      key: Key('article-${article.id}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: 12),
        child: Row(children: [
          if (avecTheme) ...[TuileIcone(icone: theme.icone, couleur: theme.couleur, taille: 36), const SizedBox(width: AppSpace.m)],
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(article.titre, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: palette.onSurface)),
              const SizedBox(height: 2),
              Text(
                avecTheme ? '${theme.titre} · ${article.resume}' : article.resume,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant, height: 1.35),
              ),
            ]),
          ),
          const SizedBox(width: AppSpace.s),
          Icon(AppIcones.suivant, size: 18, color: palette.onSurfaceVariant),
        ]),
      ),
    );
  }
}

/// Lignes dans une même carte claire, séparées par un trait fin.
class GroupeAide extends StatelessWidget {
  final List<Widget> lignes;
  const GroupeAide({super.key, required this.lignes});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Apparition(
      child: Material(
        color: palette.surfaceContainerLow,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: Column(children: [
          for (final (i, l) in lignes.indexed) ...[
            if (i > 0) Divider(height: 1, indent: AppSpace.l, endIndent: AppSpace.l, color: palette.outlineVariant),
            l,
          ],
        ]),
      ),
    );
  }
}
