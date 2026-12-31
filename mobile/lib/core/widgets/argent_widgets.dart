import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../services/regles.dart';
import '../app_icones.dart';
import '../app_theme.dart';
import '../preferences_app.dart';
import 'app_widgets.dart';

/// Composants des écrans d'argent (déposer, retirer, mettre dans un coffre) : un montant saisi en
/// grand, l'opérateur utilisé, le récapitulatif et une note.

/// Chiffres seulement (9 au plus), groupés par milliers pendant la saisie : « 12 500 ».
class FormatMilliers extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue ancien, TextEditingValue nouveau) {
    var chiffres = nouveau.text.replaceAll(RegExp(r'\D'), '');
    if (chiffres.length > 9) chiffres = chiffres.substring(0, 9);
    chiffres = chiffres.replaceFirst(RegExp(r'^0+(?=\d)'), '');
    final texte = grouperMilliers(chiffres);
    return TextEditingValue(text: texte, selection: TextSelection.collapsed(offset: texte.length));
  }
}

/// « 12500 » → « 12 500 » (espace fine insécable, comme les montants affichés).
String grouperMilliers(String chiffres) {
  final groupes = <String>[];
  for (var i = chiffres.length; i > 0; i -= 3) {
    groupes.insert(0, chiffres.substring(i - 3 < 0 ? 0 : i - 3, i));
  }
  return groupes.join('\u202f');
}

/// Le montant, en grand et centré, puis des montants rapides. Le montant rapide choisi est
/// surligné tant que la saisie lui correspond.
class SaisieMontant extends StatelessWidget {
  final TextEditingController controller;
  final String libelle;
  final List<int> montants;
  final Key? champ;
  /// Montant le plus élevé possible : les montants rapides au-dessus sont masqués, et une pastille
  /// « Tout » le propose (null : pas de limite connue, pas de « Tout »).
  final int? maxi;
  /// Ce que le lecteur d'écran annonce pour le champ.
  final String semantique;
  const SaisieMontant({
    super.key,
    required this.controller,
    required this.libelle,
    required this.montants,
    this.champ,
    this.maxi,
    this.semantique = 'Montant en FCFA',
  });

  @override
  Widget build(BuildContext context) => appCard(
    Column(
      children: [
        Text(libelle, style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: FontWeight.w500)),
        vGap(AppSpace.s),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Flexible(
              child: IntrinsicWidth(
                child: Semantics(
                  label: semantique,
                  child: TextField(
                    key: champ,
                    controller: controller,
                    keyboardType: TextInputType.number,
                    textAlign: TextAlign.center,
                    inputFormatters: [FormatMilliers()],
                    style: AppTexte.montant(38),
                    cursorColor: AppColors.blue,
                    decoration: const InputDecoration(
                      filled: false,
                      isDense: true,
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      contentPadding: EdgeInsets.zero,
                      hintText: '0',
                      hintStyle: TextStyle(color: Color(0xFFB8C0D0)),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            ExcludeSemantics(child: Text('FCFA', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurfaceVariant))),
          ],
        ),
        vGap(AppSpace.l),
        ValueListenableBuilder<TextEditingValue>(
          valueListenable: controller,
          builder: (_, valeur, _) {
            final saisi = montantSaisi(valeur.text);
            return Wrap(
              alignment: WrapAlignment.center,
              spacing: AppSpace.s,
              runSpacing: AppSpace.s,
              children: [
                for (final m in montants)
                  if (maxi == null || m <= maxi!)
                    PuceMontant(
                      texte: grouperMilliers('$m'),
                      choisi: saisi == m,
                      onTap: () => controller.text = grouperMilliers('$m'),
                    ),
                if (maxi != null && maxi! >= 100)
                  PuceChoix(
                    texte: 'Tout',
                    semantique: 'Tout : ${fcfa(maxi!)}',
                    choisi: saisi == maxi && !montants.contains(maxi),
                    onTap: () => controller.text = grouperMilliers('$maxi'),
                  ),
              ],
            );
          },
        ),
      ],
    ),
    padding: const EdgeInsets.fromLTRB(AppSpace.l, AppSpace.xl, AppSpace.l, AppSpace.xl),
  );
}

/// Montant rapide : une pastille arrondie, pleine quand elle est choisie.
class PuceMontant extends StatelessWidget {
  final String texte;
  final bool choisi;
  final VoidCallback onTap;
  const PuceMontant({super.key, required this.texte, required this.choisi, required this.onTap});

  @override
  Widget build(BuildContext context) =>
      PuceChoix(texte: texte, choisi: choisi, onTap: onTap, semantique: '$texte FCFA', chiffres: true);
}

/// Couleurs d'un opérateur, pour sa pastille (le nom est toujours écrit à côté : la couleur seule
/// ne porte pas l'information).
(Color fond, Color texte, String sigle) couleursOperateur(String? operateur) => switch (operateur) {
  'MTN' => (const Color(0xFFFFCB05), AppColors.ink, 'MTN'),
  'AIRTEL' => (const Color(0xFFE40000), Colors.white, 'Airtel'),
  _ => (AppColors.bleuClair, AppColors.blue, '?'),
};

/// L'opérateur et le numéro utilisés : toujours le numéro confirmé par l'établissement.
class CarteOperateur extends StatelessWidget {
  final String? operateur;
  final String numero;
  final String detail;
  const CarteOperateur({super.key, required this.operateur, required this.numero, required this.detail});

  @override
  Widget build(BuildContext context) {
    final (fond, texte, sigle) = couleursOperateur(operateur);
    final nom = libellesOperateur[operateur] ?? operateur ?? 'Mobile money';
    return Semantics(
      label: '$nom, $numero, $detail',
      excludeSemantics: true,
      child: appCard(
        Row(
          children: [
            Container(
              width: 44,
              height: 44,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(13)),
              child: Text(sigle, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: texte)),
            ),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(nom, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface)),
                  vGap(2),
                  Text('$numero · $detail', style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                ],
              ),
            ),
            Icon(AppIcones.succesPlein, color: Theme.of(context).colorScheme.primary, size: 22),
          ],
        ),
        padding: const EdgeInsets.all(AppSpace.l),
      ),
    );
  }
}

/// Une ligne du récapitulatif ; `total` : la dernière, en gras, séparée par un trait.
typedef LigneRecap = ({String libelle, String valeur, bool total});

LigneRecap ligneRecap(String libelle, String valeur, {bool total = false}) => (libelle: libelle, valeur: valeur, total: total);

class CarteRecapitulatif extends StatelessWidget {
  final List<LigneRecap> lignes;
  const CarteRecapitulatif({super.key, required this.lignes});

  @override
  Widget build(BuildContext context) => appCard(
    Column(
      children: [
        for (final l in lignes) ...[
          if (l.total) Padding(padding: EdgeInsets.symmetric(vertical: 6), child: Divider(height: 1, color: Theme.of(context).colorScheme.outlineVariant)),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 7),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(flex: 5, child: Text(l.libelle, style: TextStyle(fontSize: 13, color: l.total ? Theme.of(context).colorScheme.onSurface : Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: l.total ? FontWeight.w600 : FontWeight.w400))),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  flex: 6,
                  child: Text(
                    l.valeur,
                    textAlign: TextAlign.right,
                    style: l.total ? AppTexte.montant(16) : TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface, fontFeatures: [FontFeature.tabularFigures()]),
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    ),
    padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.s),
  );
}

/// Note discrète : une icône bleue et un texte court.
class NoteInfo extends StatelessWidget {
  final IconData icone;
  final String texte;
  const NoteInfo({super.key, required this.icone, required this.texte});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: AppSpace.xs),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icone, size: 18, color: Theme.of(context).colorScheme.primary),
        const SizedBox(width: AppSpace.s + 2),
        Expanded(child: Text(texte, style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.45))),
      ],
    ),
  );
}

/// Encadré bleu clair pour une information importante (validation par l'établissement…).
class EncadreInfo extends StatelessWidget {
  final IconData icone;
  final String texte;
  const EncadreInfo({super.key, required this.icone, required this.texte});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(AppSpace.l),
    decoration: BoxDecoration(color: Theme.of(context).colorScheme.primaryContainer, borderRadius: BorderRadius.circular(18)),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icone, size: 20, color: Theme.of(context).colorScheme.primary),
        const SizedBox(width: AppSpace.m),
        Expanded(child: Text(texte, style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurface, height: 1.45))),
      ],
    ),
  );
}

/// Date choisie (ou « Aucune date »), avec Choisir / Changer et, si permis, Retirer.
class ChampDateFormulaire extends StatelessWidget {
  final DateTime? date;
  final VoidCallback onChoisir;
  final VoidCallback? onRetirer;
  final String vide;
  const ChampDateFormulaire({super.key, required this.date, required this.onChoisir, this.onRetirer, this.vide = 'Aucune date'});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 4, 4, 4),
      decoration: BoxDecoration(color: palette.surface, borderRadius: BorderRadius.circular(16)),
      child: Row(children: [
        Icon(AppIcones.calendrier, color: palette.onSurfaceVariant, size: 20),
        const SizedBox(width: 10),
        Expanded(
          child: Text(date == null ? vide : jourLisible(date!),
              style: TextStyle(
                fontSize: 14.5,
                fontWeight: date == null ? FontWeight.w400 : FontWeight.w600,
                color: date == null ? palette.onSurfaceVariant : palette.onSurface,
              )),
        ),
        if (date != null && onRetirer != null)
          IconButton(tooltip: 'Retirer la date', onPressed: onRetirer, icon: const Icon(AppIcones.fermer, size: 18)),
        TextButton(onPressed: onChoisir, child: Text(date == null ? context.tr('Choisir', "Choose") : 'Changer')),
      ]),
    );
  }
}
