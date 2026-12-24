import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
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
    return AppScrollPage(
      title: 'Profil',
      children: [
        _EnTeteProfil(fiche: f),
        sectionTitle('Mon compte'),
        appCard(
          Column(
            children: [
              _LigneProfil(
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
              const Divider(height: 1, indent: 64),
              _LigneProfil(
                icone: AppIcones.releve,
                titre: 'Historique des opérations',
                detail: 'Dépôts, retraits, coffres, tontines et collectes',
                onTap: () => _ouvrir(context, const HistoriqueScreen()),
              ),
            ],
          ),
          padding: EdgeInsets.zero,
        ),
        sectionTitle('Sécurité'),
        appCard(
          _LigneProfil(
            icone: AppIcones.securite,
            titre: 'Sécurité du compte',
            detail: 'Code PIN, empreinte, appareils et connexions',
            onTap: () => _ouvrir(context, const SecurityScreen()),
          ),
          padding: EdgeInsets.zero,
        ),
        sectionTitle('Informations'),
        appCard(
          Column(
            children: [
              _LigneProfil(
                icone: AppIcones.document,
                titre: 'Conditions générales d’utilisation',
                onTap: () => _lireDocument(context, 'CGU'),
              ),
              const Divider(height: 1, indent: 64),
              _LigneProfil(
                icone: AppIcones.confidentialite,
                titre: 'Politique de confidentialité',
                onTap: () => _lireDocument(context, 'CONFIDENTIALITE'),
              ),
            ],
          ),
          padding: EdgeInsets.zero,
        ),
        vGap(24),
        SizedBox(
          width: double.infinity,
          height: 52,
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.rouge,
              side: const BorderSide(color: Color(0xFFF1C7C4)),
            ),
            onPressed: () => _deconnecter(context),
            icon: const Icon(AppIcones.deconnexion),
            label: const Text('Se déconnecter'),
          ),
        ),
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
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(22),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [AppColors.navy, AppColors.blue, Color(0xFF1C6FE0)],
        ),
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 30,
            backgroundColor: Colors.white.withValues(alpha: .18),
            child: Text(
              _initiales.isEmpty ? '?' : _initiales,
              style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  nom,
                  style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 2),
                Text(fiche.telephone, style: const TextStyle(color: Colors.white70, fontSize: 13)),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: verifie ? const Color(0xFF2BB30B) : Colors.white.withValues(alpha: .2),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(verifie ? AppIcones.verifie : AppIcones.info, size: 14, color: Colors.white),
                      const SizedBox(width: 4),
                      Text(
                        verifie ? 'Identité vérifiée' : 'Identité à vérifier',
                        style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                ),
                if (fiche.numeroCompte != null) ...[
                  const SizedBox(height: 8),
                  Text('Compte d’épargne n° ${fiche.numeroCompte}', style: const TextStyle(color: Colors.white70, fontSize: 11.5)),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _LigneProfil extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String? detail;
  final bool alerte;
  final VoidCallback onTap;
  const _LigneProfil({required this.icone, required this.titre, this.detail, this.alerte = false, required this.onTap});

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Row(
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(color: AppColors.bleuClair, borderRadius: BorderRadius.circular(12)),
            child: Icon(icone, color: AppColors.blue, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  titre,
                  style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: AppColors.ink),
                ),
                if (detail != null)
                  Text(detail!, style: TextStyle(fontSize: 12, color: alerte ? const Color(0xFFB26A00) : AppColors.muted)),
              ],
            ),
          ),
          const Icon(AppIcones.suivant, color: AppColors.muted),
        ],
      ),
    ),
  );
}
