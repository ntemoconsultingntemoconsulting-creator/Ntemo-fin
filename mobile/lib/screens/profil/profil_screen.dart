import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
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
      titre: 'Profil',
      children: [
        bloc(_EnTeteProfil(fiche: f)),
        bloc(sectionTitle('Mon compte')),
        bloc(GroupeMenu(lignes: [
          LigneMenu(
            icone: AppIcones.identite,
            titre: 'Vérification d’identité',
            detail: verifie
                ? 'Niveau ${f.niveauKyc} : identité vérifiée'
                : session.dossierEnExamen
                ? 'Dossier en cours d’examen'
                : 'À faire pour ouvrir votre compte d’épargne',
            alerte: !verifie && !session.dossierEnExamen,
            onTap: () => _ouvrir(context, const IdentityScreen()),
          ),
          LigneMenu(
            icone: AppIcones.releve,
            titre: 'Historique des opérations',
            detail: 'Dépôts, retraits, coffres, tontines et collectes',
            onTap: () => _ouvrir(context, const HistoriqueScreen()),
          ),
        ])),
        bloc(sectionTitle('Sécurité')),
        bloc(GroupeMenu(lignes: [
          LigneMenu(
            icone: AppIcones.securite,
            titre: 'Sécurité du compte',
            detail: 'Code PIN, empreinte, appareils et connexions',
            onTap: () => _ouvrir(context, const SecurityScreen()),
          ),
        ])),
        bloc(sectionTitle('Informations')),
        bloc(GroupeMenu(lignes: [
          LigneMenu(icone: AppIcones.document, titre: 'Conditions générales d’utilisation', onTap: () => _lireDocument(context, 'CGU')),
          LigneMenu(icone: AppIcones.confidentialite, titre: 'Politique de confidentialité', onTap: () => _lireDocument(context, 'CONFIDENTIALITE')),
        ])),
        vGap(AppSpace.xl),
        bloc(SizedBox(
          width: double.infinity,
          height: 52,
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.rouge,
              backgroundColor: Colors.white,
              side: const BorderSide(color: Color(0xFFF1C7C4)),
            ),
            onPressed: () => _deconnecter(context),
            icon: const Icon(AppIcones.deconnexion),
            label: const Text('Se déconnecter'),
          ),
        )),
      ],
    );
  }

  Future<void> _deconnecter(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Se déconnecter ?'),
        content: const Text('Il faudra votre mot de passe (ou Google) pour revenir.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Se déconnecter')),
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
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.navy),
            ),
            Text('Version ${d.version}', style: const TextStyle(color: AppColors.muted, fontSize: 12)),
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
    final etat = verifie ? 'Identité vérifiée' : 'Identité à vérifier';
    final couleurEtat = verifie ? AppColors.green : const Color(0xFFB26A00);
    return appCard(
      Column(
        children: [
          ExcludeSemantics(
            child: Container(
              width: 76,
              height: 76,
              alignment: Alignment.center,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [AppColors.navy, AppColors.blue]),
                boxShadow: [BoxShadow(color: Color(0x401554C0), blurRadius: 16, offset: Offset(0, 6))],
              ),
              child: Text(
                _initiales.isEmpty ? '?' : _initiales,
                style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800),
              ),
            ),
          ),
          vGap(AppSpace.m),
          Text(nom, textAlign: TextAlign.center, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: AppColors.ink)),
          if (fiche.telephone.isNotEmpty) ...[
            vGap(2),
            Text(fiche.telephone, style: const TextStyle(fontSize: 13, color: AppColors.muted)),
          ],
          vGap(AppSpace.m),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: verifie ? AppColors.vertClair : const Color(0xFFFFF4E0),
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
            const Divider(height: 1, color: AppColors.line),
            vGap(AppSpace.s),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Flexible(child: Text('Compte d’épargne', style: TextStyle(fontSize: 12.5, color: AppColors.muted))),
                const SizedBox(width: AppSpace.s),
                Flexible(
                  child: Text(
                    fiche.numeroCompte!,
                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.ink, fontFeatures: [FontFeature.tabularFigures()]),
                  ),
                ),
                IconButton(
                  tooltip: 'Copier le numéro de compte',
                  visualDensity: VisualDensity.compact,
                  color: AppColors.blue,
                  icon: const Icon(AppIcones.copier, size: 18),
                  onPressed: () async {
                    final messager = ScaffoldMessenger.of(context);
                    await Clipboard.setData(ClipboardData(text: fiche.numeroCompte!));
                    messager.showSnackBar(const SnackBar(content: Text('Numéro de compte copié.')));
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
