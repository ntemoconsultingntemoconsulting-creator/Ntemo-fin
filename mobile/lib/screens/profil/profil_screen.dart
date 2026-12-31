import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import 'preferences_screen.dart';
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
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return PageOnglet(
      titre: context.tr('Profil', "Profile"),
      children: [
        bloc(_EnTeteProfil(fiche: f)),
        bloc(sectionTitle(context.tr('Mon compte', "My account"))),
        bloc(GroupeMenu(lignes: [
          LigneMenu(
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
            icone: AppIcones.releve,
            titre: context.tr('Historique des opérations', "Transaction history"),
            detail: context.tr('Dépôts, retraits, coffres, tontines et collectes', "Deposits, withdrawals, vaults, tontines and fundraisers"),
            onTap: () => _ouvrir(context, const HistoriqueScreen()),
          ),
        ])),
        bloc(sectionTitle(context.tr('Sécurité', "Security"))),
        bloc(GroupeMenu(lignes: [
          LigneMenu(
            icone: AppIcones.securite,
            titre: context.tr('Sécurité du compte', "Account security"),
            detail: context.tr('Code PIN, empreinte, appareils et connexions', "PIN, fingerprint, devices and sign-ins"),
            onTap: () => _ouvrir(context, const SecurityScreen()),
          ),
        ])),
        if (PreferencesPortee.maybeOf(context) != null) ...[
          bloc(sectionTitle(context.tr('Application', 'App'))),
          bloc(GroupeMenu(lignes: [
            LigneMenu(
              icone: Icons.tune_rounded,
              titre: context.tr('Préférences', 'Preferences'),
              detail: context.tr('Apparence et langue', 'Appearance and language'),
              onTap: () => _ouvrir(context, const PreferencesScreen()),
            ),
          ])),
        ],
        bloc(sectionTitle(context.tr('Informations', "Information"))),
        bloc(GroupeMenu(lignes: [
          LigneMenu(icone: AppIcones.document, titre: context.tr('Conditions générales d’utilisation', "Terms and conditions"), onTap: () => _lireDocument(context, 'CGU')),
          LigneMenu(icone: AppIcones.confidentialite, titre: context.tr('Politique de confidentialité', "Privacy policy"), onTap: () => _lireDocument(context, 'CONFIDENTIALITE')),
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

/// Carte d'identité du client : initiales, nom, téléphone, état de la vérification et numéro de
/// compte (copiable).
class _EnTeteProfil extends StatelessWidget {
  final FicheClient fiche;
  const _EnTeteProfil({required this.fiche});

  String get _initiales {
    final p = fiche.prenoms.trim();
    final n = fiche.nom.trim();
    return '${p.isEmpty ? '' : p[0]}${n.isEmpty ? '' : n[0]}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final verifie = fiche.niveauKyc >= 2;
    final nom = [fiche.prenoms, fiche.nom].where((x) => x.trim().isNotEmpty).join(' ');
    final etat = verifie ? context.tr('Identité vérifiée', "Identity verified") : context.tr('Identité à vérifier', "Identity verification needed");
    final couleurEtat = verifie ? AppColors.green : const Color(0xFFB26A00);
    return appCard(
      Column(
        children: [
          ExcludeSemantics(
            child: Container(
              width: 56,
              height: 56,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.all(Radius.circular(AppSpace.l)),
                color: Theme.of(context).colorScheme.primaryContainer,
              ),
              child: _initiales.isEmpty
                  ? Icon(AppIcones.profil, color: Theme.of(context).colorScheme.primary)
                  : Text(_initiales, style: TextStyle(color: Theme.of(context).colorScheme.primary, fontSize: 22, fontWeight: FontWeight.w800)),
            ),
          ),
          vGap(AppSpace.m),
          if (nom.isNotEmpty)
            Text(nom, textAlign: TextAlign.center, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface)),
          if (fiche.telephone.isNotEmpty) ...[
            vGap(2),
            Text(fiche.telephone, style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant)),
          ],
          vGap(AppSpace.m),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: verifie ? Theme.of(context).colorScheme.secondaryContainer : const Color(0xFFFFF4E0),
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
          if (fiche.numeroCompte != null) ...[
            vGap(AppSpace.l),
            Divider(height: 1, color: Theme.of(context).colorScheme.outlineVariant),
            vGap(AppSpace.s),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Flexible(child: Text(context.tr('Compte d’épargne', "Savings account"), style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant))),
                const SizedBox(width: AppSpace.s),
                Flexible(
                  child: Text(
                    fiche.numeroCompte!,
                    style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface, fontFeatures: [FontFeature.tabularFigures()]),
                  ),
                ),
                IconButton(
                  tooltip: context.tr('Copier le numéro de compte', "Copy account number"),
                  visualDensity: VisualDensity.compact,
                  color: Theme.of(context).colorScheme.primary,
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
          ],
        ],
      ),
      padding: EdgeInsets.fromLTRB(AppSpace.l, AppSpace.xl, AppSpace.l, fiche.numeroCompte != null ? AppSpace.s : AppSpace.xl),
    );
  }
}
