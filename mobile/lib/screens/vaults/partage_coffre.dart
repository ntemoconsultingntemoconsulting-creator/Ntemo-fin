import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/bouton_whatsapp.dart';
import '../../models/argent.dart';
import '../../services/partage_whatsapp.dart';
import '../../services/regles.dart';
import 'coffre_carte.dart';

/// Ce que partager un coffre veut dire, dit avant d'ouvrir le partage et avant de rejoindre [COF-05].
const reglesPartage = <(IconData, String)>[
  (AppIcones.communaute, 'Les participants voient le nom du coffre, son objectif et le montant épargné.'),
  (AppIcones.epargner, 'Ils y versent depuis leur propre épargne, quand ils veulent.'),
  (AppIcones.cadenas, 'L’argent versé appartient au propriétaire du coffre : lui seul peut le retirer ou clôturer le coffre.'),
  (AppIcones.sortie, 'Chacun peut quitter le coffre à tout moment ; ce qu’il a versé y reste.'),
];

/// Liste des règles du partage, une par ligne avec son icône.
class ReglesPartage extends StatelessWidget {
  final List<(IconData, String)> regles;
  const ReglesPartage({super.key, this.regles = reglesPartage});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Column(children: [
      for (final (icone, texte) in regles)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icone, size: 18, color: palette.primary),
            const SizedBox(width: AppSpace.m),
            Expanded(child: Text(texte, style: TextStyle(fontSize: 13, height: 1.4, color: palette.onSurface))),
          ]),
        ),
    ]);
  }
}

/// Partage d'un coffre, vu par son propriétaire : proposer de partager, ou le code, les participants
/// et ce que chacun a versé.
class SectionPartage extends StatelessWidget {
  final CoffreClient coffre;
  final bool occupe;
  final int participantsMax;
  final VoidCallback onPartager;
  final VoidCallback onNouveauCode;
  final VoidCallback onArreter;
  final ValueChanged<ParticipantCoffre> onRetirer;
  final ValueChanged<String> onAnnonce;
  const SectionPartage({
    super.key,
    required this.coffre,
    required this.occupe,
    required this.participantsMax,
    required this.onPartager,
    required this.onNouveauCode,
    required this.onArreter,
    required this.onRetirer,
    required this.onAnnonce,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final k = coffre;
    final p = k.partage;
    if (!k.estPartage) {
      return Container(
        padding: const EdgeInsets.all(AppSpace.l),
        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            _Rond(icone: AppIcones.communaute, couleur: palette.primary),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Text(
                'Épargnez à plusieurs : partagez ce coffre avec vos proches pour qu’ils y versent aussi, depuis leur épargne.',
                style: TextStyle(fontSize: 13, color: palette.onSurface, height: 1.4),
              ),
            ),
          ]),
          vGap(AppSpace.m),
          appButtonContour('Partager ce coffre', icone: AppIcones.ajouterMembre, onPressed: occupe ? null : onPartager),
        ]),
      );
    }
    final participants = p!.participants;
    final total = k.solde == 0 ? 1 : k.solde;
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (p.code != null) ...[
          Text('Code à donner', style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
          vGap(6),
          Container(
            padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
            decoration: BoxDecoration(
              color: palette.surface,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: palette.primary.withValues(alpha: .25)),
            ),
            child: Row(children: [
              Expanded(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(p.code!, key: const Key('code-partage-coffre'), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, letterSpacing: 4, color: palette.onSurface)),
                ),
              ),
              TextButton.icon(
                icon: const Icon(AppIcones.copier, size: 18),
                label: const Text('Copier'),
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: messageCoffre(k, p.code!)));
                  onAnnonce('Invitation copiée : collez-la dans un SMS ou sur WhatsApp.');
                },
              ),
            ]),
          ),
          vGap(10),
          BoutonWhatsApp(message: messageCoffre(k, p.code!), onRetour: onAnnonce),
          vGap(AppSpace.m),
        ],
        Row(children: [
          Expanded(
            child: Text(
              participants.isEmpty ? 'Personne n’a encore rejoint' : '${participants.length} participant${participants.length > 1 ? 's' : ''} sur $participantsMax',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: palette.onSurface),
            ),
          ),
        ]),
        vGap(AppSpace.s),
        _LigneVerse(nom: 'Vous', verse: p.moiVerse, part: p.moiVerse / total, couleur: couleurCoffre(k.categorie)),
        for (final x in participants)
          _LigneVerse(
            nom: x.nom,
            verse: x.verse,
            part: x.verse / total,
            couleur: couleurCoffre(k.categorie),
            onRetirer: occupe ? null : () => onRetirer(x),
          ),
        vGap(AppSpace.s),
        Text(
          'Ce que les participants versent vous appartient. Eux ne voient que le montant total du coffre et leurs propres versements.',
          style: TextStyle(fontSize: 11.5, height: 1.4, color: palette.onSurfaceVariant),
        ),
        vGap(AppSpace.s),
        Wrap(spacing: 4, children: [
          TextButton.icon(
            onPressed: occupe ? null : onNouveauCode,
            icon: const Icon(AppIcones.actualiser, size: 18),
            label: Text(p.code == null ? 'Rouvrir le partage' : 'Nouveau code'),
          ),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: palette.error),
            onPressed: occupe ? null : onArreter,
            icon: const Icon(AppIcones.fermer, size: 18),
            label: const Text('Arrêter le partage'),
          ),
        ]),
      ]),
    );
  }
}

/// Une personne du coffre partagé : nom, montant versé et sa part du coffre.
class _LigneVerse extends StatelessWidget {
  final String nom;
  final int verse;
  final double part;
  final Color couleur;
  final VoidCallback? onRetirer;
  const _LigneVerse({required this.nom, required this.verse, required this.part, required this.couleur, this.onRetirer});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final initiale = nom.trim().isEmpty ? '?' : nom.trim()[0].toUpperCase();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        ExcludeSemantics(
          child: CircleAvatar(
            radius: 18,
            backgroundColor: couleur.withValues(alpha: .12),
            child: Text(initiale, style: TextStyle(fontWeight: FontWeight.w800, color: couleur)),
          ),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: palette.onSurface)),
            vGap(4),
            BarreProgression(valeur: part.clamp(0, 1).toDouble(), couleur: couleur, fond: palette.surfaceContainerHighest),
          ]),
        ),
        const SizedBox(width: AppSpace.m),
        Text(fcfa(verse), style: AppTexte.montant(13, couleur: palette.onSurface)),
        if (onRetirer != null)
          IconButton(
            tooltip: 'Retirer $nom',
            visualDensity: VisualDensity.compact,
            onPressed: onRetirer,
            icon: Icon(AppIcones.retirerMembre, size: 20, color: palette.onSurfaceVariant),
          ),
      ]),
    );
  }
}

/// Rémunération d'un coffre bloqué [COF-06] : taux, intérêts versés et en cours, prochain versement.
class SectionRemuneration extends StatelessWidget {
  final CoffreClient coffre;
  const SectionRemuneration({super.key, required this.coffre});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final k = coffre;
    final i = k.interets;
    const vert = vertReussite;
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(
        color: vert.withValues(alpha: .07),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: vert.withValues(alpha: .2)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          const _Rond(icone: AppIcones.epargner, couleur: vert),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${tauxLisible(k.taux)} par an', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: palette.onSurface)),
              Text(
                i?.prochainVersement == null ? 'Les intérêts ont cessé à la date de déblocage.' : 'Taux fixé à la création, jusqu’au déblocage.',
                style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant),
              ),
            ]),
          ),
        ]),
        if (i != null) ...[
          vGap(AppSpace.m),
          infoRow('Intérêts déjà versés', fcfa(i.verses), valueColor: i.verses > 0 ? vert : null),
          if (i.prochainVersement != null) ...[
            infoRow('Acquis depuis le dernier versement', '≈ ${fcfa(i.enCours)}'),
            infoRow('Prochain versement', jourLisible(i.prochainVersement!)),
          ],
        ],
        vGap(6),
        Text(
          'Les intérêts se calculent chaque jour sur le montant du coffre. Ils y sont versés au début de chaque mois et à la date de déblocage, puis restent bloqués avec lui.',
          style: TextStyle(fontSize: 11.5, height: 1.4, color: palette.onSurfaceVariant),
        ),
      ]),
    );
  }
}

/// Coffre partagé d'un autre client, vu par un participant : à qui il est, ce que j'ai versé.
class EncadreParticipant extends StatelessWidget {
  final CoffreClient coffre;
  const EncadreParticipant({super.key, required this.coffre});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final k = coffre;
    final autres = k.nbParticipants - 1;
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          _Rond(icone: AppIcones.communaute, couleur: palette.primary),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Coffre ${deNom(k.proprietaire ?? 'un proche')}', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: palette.onSurface)),
              Text(
                autres <= 0 ? 'Vous êtes la seule personne invitée.' : 'Vous et $autres autre${autres > 1 ? 's' : ''} personne${autres > 1 ? 's' : ''} invitée${autres > 1 ? 's' : ''}.',
                style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant),
              ),
            ]),
          ),
        ]),
        vGap(AppSpace.m),
        infoRow('Vous avez versé', fcfa(k.moiVerse)),
        infoRow('Montant du coffre', fcfa(k.solde)),
        vGap(6),
        Text(
          'L’argent versé appartient à ${k.proprietaire ?? 'la personne qui a créé le coffre'} : seule cette personne peut le retirer.',
          style: TextStyle(fontSize: 11.5, height: 1.4, color: palette.onSurfaceVariant),
        ),
      ]),
    );
  }
}

class _Rond extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  const _Rond({required this.icone, required this.couleur});
  @override
  Widget build(BuildContext context) => Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(color: Theme.of(context).colorScheme.surface, shape: BoxShape.circle),
        child: Icon(icone, color: couleur, size: 20),
      );
}
