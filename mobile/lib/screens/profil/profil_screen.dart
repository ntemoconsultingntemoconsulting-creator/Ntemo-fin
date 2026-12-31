import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import 'preferences_screen.dart';
import 'supprimer_compte_screen.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/session.dart';
import '../argent/historique_screen.dart';
import '../identity/identity_screen.dart';
import '../security/security_screen.dart';
import '../../core/app_icones.dart';

/// Onglet « Profil » : qui je suis, mon identité, mon historique, ma sécurité, les textes en
/// vigueur et la déconnexion. Tout ce qui ne concerne pas l'argent au quotidien est ici.
class ProfilScreen extends StatelessWidget {
  const ProfilScreen({super.key});

  void _ouvrir(BuildContext context, Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final f = session.fiche;
    final verifie = f.niveauKyc >= 2;
    final preferences = PreferencesPortee.maybeOf(context) != null;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return PageOnglet(
      titre: context.tr('Profil', "Profile"),
      halo: true,
      children: [
        bloc(_EnTeteProfil(fiche: f, verifierIdentite: () => _ouvrir(context, const IdentityScreen()))),
        vGap(AppSpace.xl),
        bloc(_Rubrique(lignes: [
          LigneMenu(
            simple: true,
            icone: AppIcones.identite,
            titre: context.tr('Vérification d’identité', "Identity verification"),
            detail: verifie
                ? 'Niveau ${f.niveauKyc} : identité vérifiée'
                : session.dossierEnExamen
                ? context.tr('Dossier en cours d’examen', "Application under review")
                : context.tr('À faire pour ouvrir votre compte d’épargne', "Required to open your savings account"),
            alerte: !verifie && !session.dossierEnExamen,
            onTap: () => _ouvrir(context, const IdentityScreen()),
          ),
          LigneMenu(
            simple: true,
            icone: AppIcones.releve,
            titre: context.tr('Historique des opérations', "Transaction history"),
            onTap: () => _ouvrir(context, const HistoriqueScreen()),
          ),
        ])),
        if (preferences) ...[
          vGap(AppSpace.xl),
          bloc(_Rubrique(lignes: [
            LigneMenu(
              simple: true,
              icone: AppIcones.langue,
              titre: context.tr('Langue', 'Language'),
              onTap: () => _ouvrir(context, const PreferencesScreen(section: SectionPreferences.langue)),
            ),
            LigneMenu(
              simple: true,
              icone: AppIcones.lune,
              titre: context.tr('Apparence', 'Appearance'),
              onTap: () => _ouvrir(context, const PreferencesScreen(section: SectionPreferences.apparence)),
            ),
          ])),
        ],
        vGap(AppSpace.xl),
        bloc(_Rubrique(lignes: [
          LigneMenu(
            simple: true,
            icone: AppIcones.securite,
            titre: context.tr('Sécurité du compte', "Account security"),
            detail: context.tr('Code PIN, empreinte, appareils et connexions', "PIN, fingerprint, devices and sign-ins"),
            onTap: () => _ouvrir(context, const SecurityScreen()),
          ),
        ])),
        vGap(AppSpace.xl),
        bloc(_Rubrique(lignes: [
          LigneMenu(simple: true, icone: AppIcones.document, titre: context.tr('Conditions générales d’utilisation', "Terms and conditions"), onTap: () => _lireDocument(context, 'CGU')),
          LigneMenu(simple: true, icone: AppIcones.confidentialite, titre: context.tr('Politique de confidentialité', "Privacy policy"), onTap: () => _lireDocument(context, 'CONFIDENTIALITE')),
        ])),
        vGap(AppSpace.xl),
        bloc(SizedBox(
          width: double.infinity,
          height: 52,
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.rouge,
              backgroundColor: Theme.of(context).colorScheme.surface,
              side: const BorderSide(color: Color(0xFFF1C7C4)),
            ),
            onPressed: () => _deconnecter(context),
            icon: const Icon(AppIcones.deconnexion),
            label: Text(context.tr('Se déconnecter', "Sign out")),
          ),
        )),
        vGap(AppSpace.s),
        bloc(Center(
          child: TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
            onPressed: () => _ouvrir(context, const SupprimerCompteScreen()),
            icon: const Icon(AppIcones.supprimer, size: 18),
            label: Text(context.tr('Supprimer mon compte', 'Delete my account')),
          ),
        )),
      ],
    );
  }

  Future<void> _deconnecter(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(context.tr('Se déconnecter ?', "Sign out?")),
        content: Text(context.tr('Il faudra votre mot de passe (ou Google) pour revenir.', "Sign in again with your password or Google.")),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(context.tr('Annuler', "Cancel"))),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(context.tr('Se déconnecter', "Sign out"))),
        ],
      ),
    );
    if (ok == true) await ClientService.instance.deconnecter();
  }

  /// Texte en vigueur (version publiée), dans une feuille qu'on fait défiler.
  Future<void> _lireDocument(BuildContext context, String type) async {
    final messager = ScaffoldMessenger.of(context);
    Map<String, DocumentLegal> docs;
    try {
      docs = await ClientService.instance.documentsInscription();
    } catch (_) {
      messager.showSnackBar(const SnackBar(content: Text('Texte indisponible pour le moment. Réessayez.')));
      return;
    }
    final d = docs[type];
    if (!context.mounted) return;
    if (d == null) {
      messager.showSnackBar(const SnackBar(content: Text('Ce texte n’est pas encore publié.')));
      return;
    }
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (c) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: .9,
        builder: (c, defilement) => ListView(
          controller: defilement,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 32),
          children: [
            Text(
              d.titre,
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary),
            ),
            Text('Version ${d.version}', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 12)),
            vGap(14),
            SelectableText(d.contenu, style: const TextStyle(fontSize: 13, height: 1.45)),
          ],
        ),
      ),
    );
  }
}

/// Lignes du Profil : une carte par ligne, à la manière d'une liste de réglages.
class _Rubrique extends StatelessWidget {
  final List<Widget> lignes;
  const _Rubrique({required this.lignes});

  @override
  Widget build(BuildContext context) => Column(children: [
        for (final (i, l) in lignes.indexed) ...[
          if (i > 0) vGap(AppSpace.s),
          Container(
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), boxShadow: AppOmbres.legere),
            child: Material(
              color: Theme.of(context).colorScheme.surface,
              borderRadius: BorderRadius.circular(18),
              clipBehavior: Clip.antiAlias,
              child: l,
            ),
          ),
        ],
      ]);
}

/// Carte d'identité du client : avatar rond, nom, téléphone, profession et ville, état de la
/// vérification ; puis le numéro de compte (copiable) ou le bouton pour vérifier son identité.
class _EnTeteProfil extends StatelessWidget {
  final FicheClient fiche;
  final VoidCallback verifierIdentite;
  const _EnTeteProfil({required this.fiche, required this.verifierIdentite});

  String get _initiales {
    final p = fiche.prenoms.trim();
    final n = fiche.nom.trim();
    return '${p.isEmpty ? '' : p[0]}${n.isEmpty ? '' : n[0]}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final verifie = fiche.niveauKyc >= 2;
    final nom = [fiche.prenoms, fiche.nom].where((x) => x.trim().isNotEmpty).join(' ');
    final etat = verifie ? context.tr('Identité vérifiée', "Identity verified") : context.tr('Identité à vérifier', "Identity verification needed");
    final sombre = Theme.of(context).brightness == Brightness.dark;
    final couleurEtat = verifie ? (sombre ? const Color(0xFF8FE3A8) : AppColors.green) : const Color(0xFFB26A00);
    final profession = fiche.profession?.trim() ?? '';
    final lieu = [fiche.quartier, fiche.ville].where((x) => x != null && x.trim().isNotEmpty).join(', ');
    final discret = TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(AppSpace.l, AppSpace.xl, AppSpace.l, AppSpace.xl),
      decoration: BoxDecoration(color: palette.surface, borderRadius: BorderRadius.circular(24), boxShadow: AppOmbres.carte),
      child: Column(
        children: [
          ExcludeSemantics(
            child: Container(
              width: 84,
              height: 84,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: degradeMarque),
                border: Border.all(color: palette.surface, width: 3),
                boxShadow: AppOmbres.flottante,
              ),
              child: _initiales.isEmpty
                  ? const Icon(AppIcones.profil, color: Colors.white, size: 34)
                  : Text(_initiales, style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800)),
            ),
          ),
          vGap(AppSpace.m),
          if (nom.isNotEmpty)
            Text(nom, textAlign: TextAlign.center, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: palette.onSurface)),
          if (fiche.telephone.isNotEmpty) ...[
            vGap(4),
            Text(fiche.telephone, style: TextStyle(fontSize: 14, color: palette.onSurfaceVariant)),
          ],
          if (profession.isNotEmpty || lieu.isNotEmpty) ...[
            vGap(6),
            Wrap(
              alignment: WrapAlignment.center,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 6,
              children: [
                if (profession.isNotEmpty) Text(profession, style: discret),
                if (profession.isNotEmpty && lieu.isNotEmpty) Text('·', style: discret),
                if (lieu.isNotEmpty) ...[
                  Icon(Icons.place_outlined, size: 15, color: palette.primary),
                  Text(lieu, style: discret),
                ],
              ],
            ),
          ],
          vGap(AppSpace.m),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: verifie ? palette.secondaryContainer : const Color(0xFFFFF4E0),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(verifie ? AppIcones.verifie : AppIcones.info, size: 15, color: couleurEtat),
                const SizedBox(width: 5),
                Text(etat, style: TextStyle(color: couleurEtat, fontSize: 12, fontWeight: FontWeight.w700)),
              ],
            ),
          ),
          vGap(AppSpace.l),
          if (fiche.numeroCompte != null)
            Container(
              padding: const EdgeInsets.fromLTRB(18, 4, 4, 4),
              decoration: BoxDecoration(color: palette.primaryContainer, borderRadius: BorderRadius.circular(30)),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Flexible(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                      Text(context.tr('Compte d’épargne', "Savings account"), style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
                      Text(
                        fiche.numeroCompte!,
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: palette.primary, fontFeatures: const [FontFeature.tabularFigures()]),
                      ),
                    ]),
                  ),
                  const SizedBox(width: AppSpace.s),
                  IconButton.filled(
                    tooltip: context.tr('Copier le numéro de compte', "Copy account number"),
                    style: IconButton.styleFrom(backgroundColor: AppColors.blue, foregroundColor: Colors.white),
                    icon: const Icon(AppIcones.copier, size: 18),
                    onPressed: () async {
                      final messager = ScaffoldMessenger.of(context);
                      final message = context.tr('Numéro de compte copié.', "Account number copied.");
                      await Clipboard.setData(ClipboardData(text: fiche.numeroCompte!));
                      if (messager.mounted) messager.showSnackBar(SnackBar(content: Text(message)));
                    },
                  ),
                ],
              ),
            )
          else
            FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.blue,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
                shape: const StadiumBorder(),
              ),
              onPressed: verifierIdentite,
              icon: const Icon(AppIcones.identite, size: 18),
              label: Text(verifie ? context.tr('Mon identité', 'My identity') : context.tr('Vérifier mon identité', 'Verify my identity'),
                  style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
        ],
      ),
    );
  }
}
