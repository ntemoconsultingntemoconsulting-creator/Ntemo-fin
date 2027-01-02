import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import 'abonnement_screen.dart';
import 'preferences_screen.dart';
import 'supprimer_compte_screen.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/argent_client.dart';
import '../../services/session.dart';
import '../../services/tontines_suivi.dart';
import '../argent/historique_screen.dart';
import '../argent/releves_screen.dart';
import '../identity/identity_screen.dart';
import '../security/security_screen.dart';
import '../support/centre_aide_screen.dart';
import '../support/support_screen.dart';
import '../../core/app_icones.dart';

/// Onglet « Profil » : qui je suis, mon identité, mon historique, ma sécurité, les textes en
/// vigueur et la déconnexion. Tout ce qui ne concerne pas l'argent au quotidien est ici.
class ProfilScreen extends StatelessWidget {
  /// Retour à l'accueil (le Profil n'est pas dans la barre du bas).
  final VoidCallback? retour;
  const ProfilScreen({super.key, this.retour});

  void _ouvrir(BuildContext context, Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final f = session.fiche;
    final verifie = f.niveauKyc >= 2;
    final preferences = PreferencesPortee.maybeOf(context);
    final coffres = ArgentPortee.maybeOf(context)?.compte?.listeCoffres.length ?? 0;
    final tontines = TontinesPortee.maybeOf(context)?.donnees?.tontines.length ?? 0;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    final theme = switch (preferences?.theme) {
      ThemeMode.light => context.tr('Clair', 'Light'),
      ThemeMode.dark => context.tr('Sombre', 'Dark'),
      _ => context.tr('Comme le téléphone', 'Same as phone'),
    };
    return PageOnglet(
      titre: context.tr('Profil', "Profile"),
      retour: retour,
      halo: true,
      children: [
        bloc(_EnTeteProfil(fiche: f, verifierIdentite: () => _ouvrir(context, const IdentityScreen()))),
        vGap(AppSpace.l),
        bloc(Row(children: [
          Expanded(child: _Chiffre(valeur: '${f.niveauKyc}', libelle: context.tr('Niveau d’identité', 'Identity level'), icone: AppIcones.identite, couleur: AppColors.green)),
          const SizedBox(width: AppSpace.s),
          Expanded(child: _Chiffre(valeur: '$coffres', libelle: context.tr('Coffres', 'Vaults'), icone: AppIcones.coffre, couleur: const Color(0xFFB45309))),
          const SizedBox(width: AppSpace.s),
          Expanded(child: _Chiffre(valeur: '$tontines', libelle: 'Tontines', icone: AppIcones.tontine, couleur: AppColors.blue)),
        ])),
        if (f.numeroCompte != null) ...[
          vGap(AppSpace.l),
          bloc(_CarteCompte(fiche: f)),
        ],
        bloc(sectionTitle(context.tr('Mon compte', 'My account'))),
        bloc(_Groupe(lignes: [
          LigneMenu(
            icone: AppIcones.identite,
            couleur: AppColors.green,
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
            detail: context.tr('Dépôts, retraits et reçus', 'Deposits, withdrawals and receipts'),
            onTap: () => _ouvrir(context, const HistoriqueScreen()),
          ),
          LigneMenu(
            icone: AppIcones.document,
            titre: context.tr('Relevés de compte', 'Account statements'),
            detail: context.tr('Un relevé PDF par mois', 'A monthly PDF statement'),
            onTap: () => _ouvrir(context, const RelevesScreen()),
          ),
        ])),
        bloc(sectionTitle(context.tr('Abonnement', 'Subscription'))),
        bloc(_BandeauAbonnement(onTap: () => _ouvrir(context, const AbonnementScreen()))),
        if (preferences != null) ...[
          bloc(sectionTitle(context.tr('Préférences', 'Preferences'))),
          bloc(_Groupe(lignes: [
            LigneMenu(
              icone: AppIcones.langue,
              couleur: const Color(0xFF6A3FD0),
              titre: context.tr('Langue', 'Language'),
              detail: preferences.langue.languageCode == 'en' ? 'English' : 'Français',
              onTap: () => _ouvrir(context, const PreferencesScreen(section: SectionPreferences.langue)),
            ),
            LigneMenu(
              icone: AppIcones.lune,
              couleur: AppColors.navy,
              titre: context.tr('Apparence', 'Appearance'),
              detail: theme,
              onTap: () => _ouvrir(context, const PreferencesScreen(section: SectionPreferences.apparence)),
            ),
          ])),
        ],
        bloc(sectionTitle(context.tr('Sécurité', 'Security'))),
        bloc(_Groupe(lignes: [
          LigneMenu(
            icone: AppIcones.securite,
            couleur: const Color(0xFFE0782B),
            titre: context.tr('Sécurité du compte', "Account security"),
            detail: context.tr('Code PIN, empreinte, appareils et connexions', "PIN, fingerprint, devices and sign-ins"),
            onTap: () => _ouvrir(context, const SecurityScreen()),
          ),
        ])),
        bloc(sectionTitle(context.tr('Aide', 'Help'))),
        bloc(_Groupe(lignes: [
          LigneMenu(
            icone: AppIcones.conseil,
            couleur: const Color(0xFF0E8A6A),
            titre: context.tr('Aide et support', 'Help and support'),
            detail: context.tr('Écrire au support, suivre vos réclamations', 'Write to support, follow your requests'),
            onTap: () => _ouvrir(context, const SupportScreen()),
          ),
          LigneMenu(
            icone: AppIcones.recherche,
            couleur: AppColors.blue,
            titre: context.tr('Centre d’aide', 'Help centre'),
            detail: context.tr('Réponses pas à pas, par thème', 'Step-by-step answers, by topic'),
            onTap: () => _ouvrir(context, const CentreAideScreen()),
          ),
        ])),
        bloc(sectionTitle(context.tr('À propos', 'About'))),
        bloc(_Groupe(lignes: [
          LigneMenu(icone: AppIcones.document, couleur: AppColors.muted, titre: context.tr('Conditions générales d’utilisation', "Terms and conditions"), onTap: () => _lireDocument(context, 'CGU')),
          LigneMenu(icone: AppIcones.confidentialite, couleur: AppColors.muted, titre: context.tr('Politique de confidentialité', "Privacy policy"), onTap: () => _lireDocument(context, 'CONFIDENTIALITE')),
        ])),
        vGap(AppSpace.xl),
        bloc(Pression(
          onTap: () => _deconnecter(context),
          child: SizedBox(
            width: double.infinity,
            height: 52,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.rouge,
                backgroundColor: Theme.of(context).colorScheme.surface,
                side: BorderSide(color: AppColors.rouge.withValues(alpha: .35)),
              ),
              onPressed: () => _deconnecter(context),
              icon: const Icon(AppIcones.deconnexion),
              label: Text(context.tr('Se déconnecter', "Sign out")),
            ),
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
            vGap(14),
            SelectableText(d.contenu, style: const TextStyle(fontSize: 13, height: 1.45)),
          ],
        ),
      ),
    );
  }
}

/// Abonnement dans le Profil : l'offre actuelle et le bouton « S'abonner ».
class _BandeauAbonnement extends StatelessWidget {
  final VoidCallback onTap;
  const _BandeauAbonnement({required this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    const violet = Color(0xFF6A3FD0);
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [violet.withValues(alpha: .14), violet.withValues(alpha: .04)],
        ),
        border: Border.all(color: violet.withValues(alpha: .25)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const TuileIcone(icone: AppIcones.verifie, couleur: violet, taille: 40),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(context.tr('Offre Gratuit', 'Free plan'), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: palette.onSurface)),
              Text(
                context.tr('Plus de coffres et de tontines avec une offre payante.', 'More vaults and tontines with a paid plan.'),
                style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant, height: 1.35),
              ),
            ]),
          ),
        ]),
        vGap(AppSpace.m),
        Pression(
          onTap: onTap,
          child: SizedBox(
            width: double.infinity,
            height: 46,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: violet, foregroundColor: Colors.white),
              onPressed: onTap,
              icon: const Icon(AppIcones.lancer, size: 18),
              label: Text(context.tr('S’abonner', 'Subscribe')),
            ),
          ),
        ),
      ]),
    );
  }
}

/// Rubrique du Profil : ses lignes dans une même carte claire, séparées par un trait fin.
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
          if (i > 0) Divider(height: 1, indent: 66, endIndent: AppSpace.l, color: palette.outlineVariant),
          l,
        ],
      ]),
    );
  }
}

/// Petit chiffre du Profil (niveau, coffres, tontines) dans une carte claire.
class _Chiffre extends StatelessWidget {
  final String valeur;
  final String libelle;
  final IconData icone;
  final Color couleur;
  const _Chiffre({required this.valeur, required this.libelle, required this.icone, required this.couleur});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      label: '$libelle : $valeur',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 12, 10, 12),
        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 30,
            height: 30,
            decoration: BoxDecoration(color: couleur.withValues(alpha: .13), shape: BoxShape.circle),
            child: Icon(icone, size: 16, color: couleur),
          ),
          vGap(8),
          Text(valeur, style: AppTexte.montant(19, couleur: palette.onSurface)),
          Text(libelle, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: palette.onSurfaceVariant)),
        ]),
      ),
    );
  }
}

/// Le compte d'épargne en carte NTÊMO Fin : numéro copiable et titulaire, comme une carte bancaire.
class _CarteCompte extends StatelessWidget {
  final FicheClient fiche;
  const _CarteCompte({required this.fiche});

  @override
  Widget build(BuildContext context) {
    final titulaire = [fiche.prenoms, fiche.nom].where((x) => x.trim().isNotEmpty).join(' ').toUpperCase();
    return CarteNtemo(
      couleurs: CarteNtemo.bleu,
      entete: EnteteCarte(icone: AppIcones.compte, texte: context.tr('Compte d’épargne', "Savings account")),
      child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(
                fiche.numeroCompte!,
                style: const TextStyle(fontSize: 22, letterSpacing: 1.5, fontWeight: FontWeight.w800, color: Colors.white, fontFeatures: [FontFeature.tabularFigures()]),
              ),
            ),
            vGap(AppSpace.s),
            Text(context.tr('Titulaire', 'Holder'), style: const TextStyle(fontSize: 10.5, color: blanc85, letterSpacing: .5)),
            Text(titulaire, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Colors.white, letterSpacing: .6)),
          ]),
        ),
        IconButton.filled(
          tooltip: context.tr('Copier le numéro de compte', "Copy account number"),
          style: IconButton.styleFrom(backgroundColor: Colors.white, foregroundColor: AppColors.navy),
          icon: const Icon(AppIcones.copier, size: 18),
          onPressed: () async {
            HapticFeedback.lightImpact();
            final messager = ScaffoldMessenger.of(context);
            final message = context.tr('Numéro de compte copié.', "Account number copied.");
            await Clipboard.setData(ClipboardData(text: fiche.numeroCompte!));
            if (messager.mounted) messager.showSnackBar(SnackBar(content: Text(message)));
          },
        ),
      ]),
    );
  }
}

/// En-tête du Profil, sans carte : avatar cerclé (badge vérifié), nom, téléphone et ville, état de
/// l'identité ; sans compte ouvert, le bouton pour vérifier son identité.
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
    final lieu = [fiche.quartier, fiche.ville].where((x) => x != null && x.trim().isNotEmpty).join(', ');
    final teinteEtat = verifie ? AppColors.green : const Color(0xFFB26A00);
    return Column(children: [
      ExcludeSemantics(
        child: SizedBox(
          width: 104,
          height: 104,
          child: Stack(children: [
            Container(
              width: 104,
              height: 104,
              padding: const EdgeInsets.all(3),
              decoration: const BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: [Color(0xFF4F86F7), AppColors.navy])),
              child: Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(shape: BoxShape.circle, color: palette.surface),
                child: Container(
                  alignment: Alignment.center,
                  decoration: const BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF2F66D6), AppColors.navy])),
                  child: _initiales.isEmpty
                      ? const Icon(AppIcones.profil, color: Colors.white, size: 36)
                      : Text(_initiales, style: const TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800)),
                ),
              ),
            ),
            if (verifie)
              Positioned(
                right: 4,
                bottom: 4,
                child: Container(
                  width: 28,
                  height: 28,
                  decoration: BoxDecoration(color: AppColors.green, shape: BoxShape.circle, border: Border.all(color: palette.surface, width: 3)),
                  child: const Icon(AppIcones.coche, size: 14, color: Colors.white),
                ),
              ),
          ]),
        ),
      ),
      vGap(AppSpace.m),
      if (nom.isNotEmpty) Text(nom, textAlign: TextAlign.center, style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: palette.onSurface)),
      if (fiche.telephone.isNotEmpty || lieu.isNotEmpty) ...[
        vGap(4),
        Text([fiche.telephone, lieu].where((x) => x.isNotEmpty).join(' · '), textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: palette.onSurfaceVariant)),
      ],
      vGap(AppSpace.m),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(color: teinteEtat.withValues(alpha: .12), borderRadius: BorderRadius.circular(20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(verifie ? AppIcones.verifie : AppIcones.info, size: 15, color: teinteEtat),
          const SizedBox(width: 5),
          Flexible(child: Text(etat, textAlign: TextAlign.center, style: TextStyle(color: teinteEtat, fontSize: 12, fontWeight: FontWeight.w700))),
        ]),
      ),
      if (fiche.numeroCompte == null) ...[
        vGap(AppSpace.l),
        appButton(verifie ? context.tr('Mon identité', 'My identity') : context.tr('Vérifier mon identité', 'Verify my identity'), onPressed: verifierIdentite),
      ],
    ]);
  }
}
