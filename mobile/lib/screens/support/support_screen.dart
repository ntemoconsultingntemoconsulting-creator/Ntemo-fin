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
import 'nouvelle_reclamation_screen.dart';
import 'reclamation_screen.dart';

/// Aide et support [SUP-01..05] : écrire au support NTÊMO, suivre ses réclamations et lire les
/// réponses aux questions fréquentes.
class SupportScreen extends StatefulWidget {
  const SupportScreen({super.key});
  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  late final Stream<List<Reclamation>> _reclamations = DepotReclamations.instance.mesReclamations();
  var _toutVoir = false;
  final _recherche = TextEditingController();

  @override
  void dispose() {
    _recherche.dispose();
    super.dispose();
  }

  void _nouvelle() => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NouvelleReclamationScreen()));

  @override
  Widget build(BuildContext context) {
    final terme = _recherche.text.trim().toLowerCase();
    final faq = [
      for (final q in questionsFrequentes)
        if (terme.isEmpty || q.$1.toLowerCase().contains(terme) || q.$2.toLowerCase().contains(terme)) q,
    ];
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
        sectionTitle('Questions fréquentes'),
        TextField(
          controller: _recherche,
          onChanged: (_) => setState(() {}),
          textInputAction: TextInputAction.search,
          decoration: appInputDecoration('Rechercher une question').copyWith(
            prefixIcon: const Icon(AppIcones.recherche, size: 20),
            suffixIcon: terme.isEmpty
                ? null
                : IconButton(
                    tooltip: 'Effacer',
                    icon: const Icon(AppIcones.fermer, size: 18),
                    onPressed: () => setState(_recherche.clear),
                  ),
          ),
        ),
        vGap(AppSpace.m),
        if (faq.isEmpty)
          appCard(EmptyState(
            icon: AppIcones.conseil,
            title: 'Aucune question trouvée',
            message: 'Écrivez-nous : le support vous répondra dans l’application.',
          ))
        else
          _Groupe(lignes: [for (final q in faq) _Question(question: q.$1, reponse: q.$2)]),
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

/// Question fréquente dépliable.
class _Question extends StatefulWidget {
  final String question;
  final String reponse;
  const _Question({required this.question, required this.reponse});
  @override
  State<_Question> createState() => _QuestionState();
}

class _QuestionState extends State<_Question> {
  var _ouverte = false;

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final question = widget.question;
    final reponse = widget.reponse;
    return Theme(
      data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
      child: ExpansionTile(
        onExpansionChanged: (v) => setState(() => _ouverte = v),
        trailing: AnimatedRotation(
          turns: _ouverte ? .5 : 0,
          duration: Mouvement.court,
          child: Icon(AppIcones.deplier, size: 18, color: _ouverte ? palette.primary : palette.onSurfaceVariant),
        ),
        tilePadding: const EdgeInsets.symmetric(horizontal: AppSpace.l),
        childrenPadding: const EdgeInsets.fromLTRB(AppSpace.l, 0, AppSpace.l, AppSpace.l),
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        title: Text(question, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: palette.onSurface)),
        children: [
          AnimatedSize(
            duration: Mouvement.moyen,
            child: Text(reponse, style: TextStyle(fontSize: 13.5, height: 1.45, color: palette.onSurfaceVariant)),
          ),
        ],
      ),
    );
  }
}

/// Réponses tirées des règles de l'application (à tenir à jour avec elles).
const questionsFrequentes = <(String, String)>[
  (
    'Mon dépôt ou mon retrait n’apparaît pas',
    'Ouvrez « Historique des opérations » : une opération en cours se met à jour toute seule. '
        'Si l’opérateur refuse un retrait, le montant réservé est restitué sur votre épargne. '
        'Le problème continue ? Touchez l’opération, puis « Signaler un problème ».',
  ),
  (
    'J’ai oublié mon code PIN',
    'Sur l’écran du code, touchez « Code PIN oublié ? ». Confirmez votre identité (date de naissance et, si votre '
        'identité est vérifiée, numéro de votre pièce), puis choisissez un nouveau code.',
  ),
  (
    'Mon compte est bloqué',
    'Après 5 codes PIN erronés, le compte est bloqué pour protéger votre argent. Reconnectez-vous, confirmez votre '
        'identité et choisissez un nouveau code. Après 5 erreurs d’identité, seule votre agence peut débloquer le compte.',
  ),
  (
    'Pourquoi vérifier mon identité ?',
    'C’est votre établissement qui ouvre votre compte d’épargne : il vérifie votre pièce et votre selfie. '
        'Vos photos lui sont transmises à lui seul. Ensuite, vous pouvez déposer, retirer et épargner.',
  ),
  (
    'Qui détient mon argent ?',
    'L’établissement de microfinance agréé que vous avez choisi. NTÊMO Fin est l’application qui vous relie à lui.',
  ),
  (
    'Puis-je retirer l’argent d’un coffre bloqué ?',
    'Oui, par un déblocage anticipé. Le délai et les frais sont fixés par votre établissement et annoncés avant que '
        'vous confirmiez. Pendant le délai, vous pouvez annuler gratuitement.',
  ),
  (
    'Comment fonctionne une tontine ?',
    'Chaque membre verse une garantie, puis cotise à chaque tour. La cagnotte part toute seule vers le bénéficiaire du '
        'tour. La garantie est rendue en fin de cycle, moins les éventuelles pénalités de retard.',
  ),
  (
    'Un appareil inconnu est connecté à mon compte',
    'Ouvrez « Sécurité du compte », touchez « Déconnecter » à côté de cet appareil, puis changez votre code PIN. '
        'Vous pouvez aussi nous écrire (sujet « Sécurité ou fraude »).',
  ),
  (
    'Combien de temps pour traiter ma réclamation ?',
    'Notre objectif est de traiter chaque réclamation en $delaiCibleHeures heures. Vous êtes prévenu à chaque réponse, '
        'et vous pouvez répondre au support depuis la réclamation.',
  ),
];
