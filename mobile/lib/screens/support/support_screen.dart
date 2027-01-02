import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/reclamation.dart';
import '../../services/reclamations.dart';
import '../../services/regles.dart';
import '../../models/aide.dart';
import 'centre_aide_screen.dart';
import 'nouvelle_reclamation_screen.dart';
import 'reclamation_screen.dart';

/// Aide et support [SUP-01..05] : écrire au support NTÊMO, suivre ses réclamations, et les articles
/// les plus consultés du centre d'aide.
class SupportScreen extends StatefulWidget {
  const SupportScreen({super.key});
  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  late final Stream<List<Reclamation>> _reclamations = DepotReclamations.instance.mesReclamations();
  var _toutVoir = false;

  void _nouvelle() => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NouvelleReclamationScreen()));

  @override
  Widget build(BuildContext context) {
    return AppScrollPage(
      title: context.tr('Aide et support', 'Help and support'),
      children: [
        _Accueil(onNouvelle: _nouvelle),
        StreamBuilder<List<Reclamation>>(
          stream: _reclamations,
          builder: (context, snap) {
            final liste = snap.data ?? const <Reclamation>[];
            if (snap.hasError) {
              return Padding(padding: const EdgeInsets.only(top: AppSpace.l), child: appErreur('Vos réclamations n’ont pas pu être chargées.'));
            }
            if (!snap.hasData) {
              return const Padding(padding: EdgeInsets.only(top: AppSpace.xl), child: LinearProgressIndicator());
            }
            if (liste.isEmpty) return const SizedBox.shrink();
            final enCours = liste.where((r) => !r.terminee).length;
            final visibles = _toutVoir ? liste : liste.take(3).toList();
            return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              sectionTitle(
                enCours > 0 ? 'Mes réclamations · $enCours en cours' : 'Mes réclamations',
                action: liste.length > 3 ? (_toutVoir ? 'Voir moins' : 'Tout voir (${liste.length})') : null,
                onAction: liste.length > 3 ? () => setState(() => _toutVoir = !_toutVoir) : null,
              ),
              _Groupe(lignes: [
                for (final r in visibles)
                  LigneReclamation(
                    reclamation: r,
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReclamationScreen(reclamationId: r.id))),
                  ),
              ]),
            ]);
          },
        ),
        sectionTitle(
          'Centre d’aide',
          action: 'Tout voir',
          onAction: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CentreAideScreen())),
        ),
        GroupeAide(lignes: [
          for (final (t, a) in articlesFrequents)
            LigneArticle(
              article: a,
              theme: t,
              avecTheme: true,
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ArticleAideScreen(article: a, theme: t))),
            ),
        ]),
        vGap(AppSpace.m),
        appButtonContour(
          'Parcourir le centre d’aide',
          icone: AppIcones.recherche,
          onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CentreAideScreen())),
        ),
        vGap(AppSpace.l),
        const NoteInfo(
          icone: AppIcones.cadenas,
          texte: 'Le support NTÊMO ne vous demandera jamais votre code PIN ni votre mot de passe. '
              'Ne les communiquez à personne, même à quelqu’un qui se présente comme un agent.',
        ),
      ],
    );
  }
}

/// En-tête : carte NTÊMO qui invite à écrire au support.
class _Accueil extends StatelessWidget {
  final VoidCallback onNouvelle;
  const _Accueil({required this.onNouvelle});

  @override
  Widget build(BuildContext context) => CarteNtemo(
    couleurs: CarteNtemo.bleu,
    proportions: false,
    entete: const EnteteCarte(icone: AppIcones.conseil, texte: 'Support NTÊMO'),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const Text('Un souci ? Écrivez-nous.', style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800, height: 1.15)),
      vGap(AppSpace.xs),
      const Text(
        'Décrivez le problème : le support vous répond ici, dans l’application. '
        'Objectif de traitement : $delaiCibleHeures heures.',
        style: TextStyle(color: blanc85, fontSize: 13, height: 1.4),
      ),
      vGap(AppSpace.l),
      Pression(
        onTap: onNouvelle,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: Colors.white,
            foregroundColor: AppColors.blue,
            minimumSize: const Size.fromHeight(48),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: onNouvelle,
          icon: const Icon(AppIcones.ajouter, size: 18),
          label: const Text('Nouvelle réclamation', style: TextStyle(fontWeight: FontWeight.w700)),
        ),
      ),
    ]),
  );
}

/// Une réclamation dans une liste : sujet, numéro, état et date.
class LigneReclamation extends StatelessWidget {
  final Reclamation reclamation;
  final VoidCallback onTap;
  const LigneReclamation({super.key, required this.reclamation, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final r = reclamation;
    final palette = Theme.of(context).colorScheme;
    final (_, _, icone, couleur) = categorieReclamation(r.categorie);
    final (statut, teinte) = r.apparenceStatut;
    final quand = r.majLe ?? r.creeLe;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: 12),
        child: Row(children: [
          TuileIcone(icone: icone, couleur: couleur, taille: 40),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.objet, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: palette.onSurface)),
              const SizedBox(height: 2),
              Text(
                '${r.numero}${quand == null ? '' : ' · ${jourLisible(quand)}'}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant),
              ),
              const SizedBox(height: 6),
              appPill(statut, color: teinte),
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
class _Groupe extends StatelessWidget {
  final List<Widget> lignes;
  const _Groupe({required this.lignes});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Material(
      color: palette.surfaceContainerLow,
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: Column(children: [
        for (final (i, l) in lignes.indexed) ...[
          if (i > 0) Divider(height: 1, indent: AppSpace.l, endIndent: AppSpace.l, color: palette.outlineVariant),
          l,
        ],
      ]),
    );
  }
}
