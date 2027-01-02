import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:printing/printing.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../models/releve.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/releve_pdf.dart';
import '../identity/identity_screen.dart';
import '../profil/abonnement_screen.dart';

/// Relevés de compte [CPT-08] : un relevé par mois, du mois en cours au mois d'ouverture (12 au plus),
/// si l'offre du client l'inclut.
class RelevesScreen extends StatefulWidget {
  const RelevesScreen({super.key});

  /// Remplacés dans les tests, sans serveur.
  static Future<RelevesDisponibles> Function()? disponiblesDeTest;

  @override
  State<RelevesScreen> createState() => _RelevesScreenState();
}

class _RelevesScreenState extends State<RelevesScreen> {
  late Future<RelevesDisponibles> _charge = _lire();

  Future<RelevesDisponibles> _lire() => (RelevesScreen.disponiblesDeTest ?? ClientService.instance.relevesDisponibles)();

  @override
  Widget build(BuildContext context) => AppScrollPage(
    title: context.tr('Relevés de compte', 'Account statements'),
    onRefresh: () async {
      setState(() => _charge = _lire());
      await _charge;
    },
    children: [
      CarteNtemo(
        couleurs: CarteNtemo.bleu,
        proportions: false,
        entete: const EnteteCarte(icone: AppIcones.releve, texte: 'Épargne'),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Vos relevés mensuels', style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800, height: 1.15)),
          vGap(AppSpace.xs),
          const Text(
            'Un relevé par mois, en PDF, établi à partir du registre de votre établissement : solde de départ, '
            'chaque opération et solde de fin.',
            style: TextStyle(color: blanc85, fontSize: 13, height: 1.4),
          ),
        ]),
      ),
      vGap(AppSpace.l),
      FutureBuilder<RelevesDisponibles>(
        future: _charge,
        builder: (context, snap) {
          if (snap.hasError) {
            return Column(children: [
              appErreur(snap.error is ErreurApp ? (snap.error as ErreurApp).message : 'Les relevés n’ont pas pu être chargés.'),
              appButtonContour('Réessayer', icone: AppIcones.actualiser, onPressed: () => setState(() => _charge = _lire())),
            ]);
          }
          final d = snap.data;
          if (d == null) return const Padding(padding: EdgeInsets.only(top: AppSpace.xl), child: Center(child: CircularProgressIndicator()));
          if (!d.compteOuvert) {
            return Column(children: [
              appCard(const EmptyState(
                icon: AppIcones.identite,
                title: 'Compte pas encore ouvert',
                message: 'Vos relevés seront disponibles dès que votre établissement aura ouvert votre compte d’épargne.',
              )),
              vGap(AppSpace.m),
              appButtonContour('Vérifier mon identité', icone: AppIcones.identite,
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const IdentityScreen()))),
            ]);
          }
          if (!d.inclus) {
            return Column(children: [
              const EncadreInfo(
                icone: AppIcones.cadenas,
                texte: 'Le relevé téléchargeable n’est pas inclus dans votre offre actuelle. '
                    'Vos opérations restent consultables dans « Historique des opérations ».',
              ),
              vGap(AppSpace.m),
              appButtonContour('Voir les offres', icone: AppIcones.lancer,
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AbonnementScreen()))),
            ]);
          }
          return _ListeMois(periodes: d.periodes);
        },
      ),
    ],
  );
}

/// Les mois proposés, regroupés par année ; le premier est le mois en cours (relevé provisoire).
class _ListeMois extends StatelessWidget {
  final List<String> periodes;
  const _ListeMois({required this.periodes});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final annees = <String, List<(int, String)>>{};
    for (final (i, p) in periodes.indexed) {
      (annees[p.substring(0, 4)] ??= []).add((i, p));
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final MapEntry(key: annee, value: mois) in annees.entries) ...[
        sectionTitle(annee),
        Material(
          color: palette.surfaceContainerLow,
          borderRadius: BorderRadius.circular(20),
          clipBehavior: Clip.antiAlias,
          child: Column(children: [
            for (final (j, (i, p)) in mois.indexed) ...[
              if (j > 0) Divider(height: 1, indent: 66, endIndent: AppSpace.l, color: palette.outlineVariant),
              LigneMenu(
                icone: AppIcones.document,
                couleur: i == 0 ? const Color(0xFFB26A00) : AppColors.blue,
                titre: libellePeriode(p),
                detail: i == 0 ? 'Mois en cours · relevé provisoire' : 'Relevé du mois',
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReleveScreen(periode: p))),
              ),
            ],
          ]),
        ),
      ],
    ]);
  }
}

/// Le relevé d'un mois : résumé, opérations, et le PDF à enregistrer ou partager.
class ReleveScreen extends StatefulWidget {
  final String periode;
  const ReleveScreen({super.key, required this.periode});

  /// Remplacés dans les tests, sans serveur ni partage système.
  static Future<ReleveCompte> Function(String periode)? releveDeTest;
  static Future<void> Function(Uint8List octets, String nom)? partageDeTest;

  @override
  State<ReleveScreen> createState() => _ReleveScreenState();
}

class _ReleveScreenState extends State<ReleveScreen> {
  late Future<ReleveCompte> _charge = _lire();
  var _occupe = false;
  String? _erreur;

  Future<ReleveCompte> _lire() => (ReleveScreen.releveDeTest ?? ClientService.instance.releve)(widget.periode);

  Future<void> _pdf(ReleveCompte r) async {
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      final octets = await releveEnPdf(r);
      final partage = ReleveScreen.partageDeTest;
      if (partage != null) {
        await partage(octets, r.nomFichier);
      } else {
        // Feuille de partage du système : Fichiers, Drive, WhatsApp, e-mail, imprimante…
        await Printing.sharePdf(bytes: octets, filename: r.nomFichier, subject: 'Relevé de compte ${libellePeriode(r.periode)}');
      }
    } catch (_) {
      if (mounted) setState(() => _erreur = 'Le PDF n’a pas pu être créé. Réessayez.');
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<ReleveCompte>(
    future: _charge,
    builder: (context, snap) {
      final r = snap.data;
      final titre = libellePeriode(widget.periode);
      if (r == null) {
        return AppPage(
          title: titre,
          child: Center(
            child: snap.hasError
                ? Padding(
                    padding: const EdgeInsets.all(AppSpace.xl),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      appErreur(snap.error is ErreurApp ? (snap.error as ErreurApp).message : 'Le relevé n’a pas pu être chargé.'),
                      TextButton(onPressed: () => setState(() => _charge = _lire()), child: const Text('Réessayer')),
                    ]),
                  )
                : const CircularProgressIndicator(),
          ),
        );
      }
      return AppPage(
        title: titre,
        bottom: Column(mainAxisSize: MainAxisSize.min, children: [
          appErreur(_erreur),
          appButton(_occupe ? 'Préparation du PDF…' : 'Télécharger le PDF', onPressed: _occupe ? null : () => _pdf(r)),
        ]),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            _Resume(releve: r),
            if (r.moisEnCours) ...[
              vGap(AppSpace.m),
              NoteInfo(
                icone: AppIcones.horloge,
                texte: 'Mois en cours : relevé provisoire, arrêté au ${jourLisible(r.au)} à ${heureCourte(r.au)}.',
              ),
            ],
            sectionTitle('Opérations (${r.lignes.length})'),
            if (r.lignes.isEmpty)
              appCard(const EmptyState(icon: AppIcones.releve, title: 'Aucun mouvement', message: 'Aucune opération sur votre compte d’épargne ce mois-ci.'))
            else
              _Lignes(lignes: r.lignes),
            if (r.coffres.isNotEmpty) ...[
              sectionTitle('Mes coffres'),
              _Coffres(coffres: r.coffres),
            ],
          ],
        ),
      );
    },
  );
}

/// Résumé du mois : solde de départ, crédits, débits et solde de fin.
class _Resume extends StatelessWidget {
  final ReleveCompte releve;
  const _Resume({required this.releve});

  @override
  Widget build(BuildContext context) {
    final r = releve;
    Widget chiffre(String libelle, String valeur) => Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(libelle, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: blanc85, fontSize: 11.5, fontWeight: FontWeight.w600)),
            const SizedBox(height: 2),
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(valeur, style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800, fontFeatures: [FontFeature.tabularFigures()])),
            ),
          ]),
        );
    return CarteNtemo(
      couleurs: CarteNtemo.bleu,
      proportions: false,
      entete: EnteteCarte(icone: AppIcones.releve, texte: r.etablissementSigle),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(r.moisEnCours ? 'Solde au ${jourLisible(r.au)}' : 'Solde de fin de mois', style: const TextStyle(color: blanc85, fontSize: 12.5, fontWeight: FontWeight.w600)),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(fcfa(r.soldeCloture), style: AppTexte.montant(30, couleur: Colors.white)),
        ),
        vGap(AppSpace.xs),
        Text('Compte n° ${r.numeroCompte} · ${r.titulaire}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: blanc85, fontSize: 12.5)),
        vGap(AppSpace.l),
        Row(children: [
          chiffre('Au ${jourLisible(r.du)}', fcfa(r.soldeOuverture)),
          const SizedBox(width: AppSpace.s),
          chiffre('Crédits', '+ ${fcfa(r.totalCredits)}'),
          const SizedBox(width: AppSpace.s),
          chiffre('Débits', '− ${fcfa(r.totalDebits)}'),
        ]),
      ]),
    );
  }
}

/// Opérations du relevé, dans l'ordre du mois, avec le solde après chacune.
class _Lignes extends StatelessWidget {
  final List<LigneReleveCompte> lignes;
  const _Lignes({required this.lignes});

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
          MergeSemantics(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: 11),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(l.libelle, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: palette.onSurface)),
                    const SizedBox(height: 2),
                    Text('${jourLisible(l.date)} · ${heureCourte(l.date)}', style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
                  ]),
                ),
                const SizedBox(width: AppSpace.s),
                Flexible(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        l.credit > 0 ? '+ ${fcfa(l.credit)}' : '− ${fcfa(l.debit)}',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: l.credit > 0 ? AppColors.green : palette.onSurface,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text('Solde ${fcfa(l.solde)}', style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
                    ),
                  ]),
                ),
              ]),
            ),
          ),
        ],
      ]),
    );
  }
}

/// Coffres du mois : solde de départ, versements, retraits, intérêts et solde de fin.
class _Coffres extends StatelessWidget {
  final List<CoffreReleve> coffres;
  const _Coffres({required this.coffres});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    Widget ligne(String libelle, String valeur, {Color? couleur, bool gras = false}) => Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Row(children: [
            Expanded(child: Text(libelle, style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant))),
            const SizedBox(width: AppSpace.s),
            Flexible(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerRight,
                child: Text(valeur,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: gras ? FontWeight.w800 : FontWeight.w600,
                      color: couleur ?? palette.onSurface,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    )),
              ),
            ),
          ]),
        );
    return Material(
      color: palette.surfaceContainerLow,
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: Column(children: [
        for (final (i, k) in coffres.indexed) ...[
          if (i > 0) Divider(height: 1, indent: AppSpace.l, endIndent: AppSpace.l, color: palette.outlineVariant),
          MergeSemantics(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: 12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Icon(AppIcones.coffre, size: 18, color: AppColors.blue),
                  const SizedBox(width: AppSpace.s),
                  Expanded(child: Text(k.nom, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: palette.onSurface))),
                  if (k.cloture) appPill('Clôturé', color: AppColors.muted),
                ]),
                const SizedBox(height: 4),
                ligne('Au début du mois', fcfa(k.soldeOuverture)),
                if (k.versements > 0) ligne('Versements', '+ ${fcfa(k.versements)}'),
                if (k.interets > 0) ligne('Intérêts reçus', '+ ${fcfa(k.interets)}', couleur: AppColors.green),
                if (k.retraits > 0) ligne('Retraits', '− ${fcfa(k.retraits)}'),
                ligne('À la fin du mois', fcfa(k.soldeCloture), gras: true),
              ]),
            ),
          ),
        ],
      ]),
    );
  }
}
