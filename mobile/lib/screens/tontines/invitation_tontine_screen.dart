import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/tontine.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import 'rejoindre_tontine_screen.dart';
import 'tontine_detail_screen.dart';

/// Invitation reçue par numéro : le client lit la tontine et son règlement, puis accepte (il devient
/// membre tout de suite, sans validation du créateur) ou refuse.
class InvitationTontineScreen extends StatefulWidget {
  final ApercuTontine invitation;
  const InvitationTontineScreen({super.key, required this.invitation});
  @override
  State<InvitationTontineScreen> createState() => _InvitationTontineScreenState();
}

class _InvitationTontineScreenState extends State<InvitationTontineScreen> {
  bool _accepte = false;
  bool _occupe = false;
  String? _erreur;

  Future<void> _repondre(bool accepter) async {
    final a = widget.invitation;
    if (!accepter) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Refuser l’invitation ?'),
          content: Text('${a.createurNom} ne verra plus votre numéro dans ses invitations. '
              'Vous pourrez toujours rejoindre « ${a.nom} » plus tard avec son code.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Annuler')),
            TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Refuser')),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() {
      _erreur = null;
      _occupe = true;
    });
    final suivi = TontinesPortee.of(context);
    final nav = Navigator.of(context);
    final messager = ScaffoldMessenger.of(context);
    try {
      final t = await ClientService.instance.repondreInvitation(tontineId: a.id, accepter: accepter);
      if (t != null) {
        suivi.remplacer(t);
        nav.pushReplacement(MaterialPageRoute(builder: (_) => TontineDetailScreen(tontineId: a.id)));
      } else {
        suivi.retirerInvitation(a.id);
        nav.pop();
        messager.showSnackBar(const SnackBar(content: Text('Invitation refusée.')));
      }
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.invitation;
    final complete = a.nbInscrits >= a.nbMembres;
    return AppScrollPage(
      title: 'Invitation',
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        if (!complete) ...[
          appButton(_occupe ? 'Envoi…' : 'Accepter et rejoindre', onPressed: _occupe || !_accepte ? null : () => _repondre(true)),
          vGap(10),
        ],
        appButtonContour('Refuser', icone: Icons.close_rounded, onPressed: _occupe ? null : () => _repondre(false)),
      ]),
      children: [
        CarteDegrade(
          couleurs: const [AppColors.navy, AppColors.blue, Color(0xFF1C6FE0)],
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Row(children: [
              Icon(Icons.mail_outline_rounded, color: Colors.white70, size: 18),
              SizedBox(width: 6),
              Text('Invitation à une tontine', style: TextStyle(color: Colors.white70, fontSize: 13)),
            ]),
            vGap(6),
            Text('${a.createurNom} vous invite à rejoindre « ${a.nom} »',
                style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800)),
            if (a.inviteLe != null) ...[
              vGap(4),
              Text('Invitation du ${jourLisible(a.inviteLe!)}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
            ],
          ]),
        ),
        vGap(12),
        CarteApercuTontine(apercu: a),
        vGap(10),
        ReglementTontine(apercu: a),
        vGap(10),
        if (complete)
          const Text('Cette tontine est complète : il n’y a plus de place.',
              style: TextStyle(fontSize: 12, color: AppColors.rouge, fontWeight: FontWeight.w700))
        else ...[
          MergeSemantics(
            child: CheckboxListTile(
              key: const Key('accepte-reglement'),
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _accepte,
              onChanged: (v) => setState(() => _accepte = v == true),
              title: const Text('J’ai lu le règlement et je l’accepte.', style: TextStyle(fontSize: 13)),
            ),
          ),
          Text('En acceptant, vous devenez membre tout de suite. Il vous restera à verser la garantie de ${fcfa(a.garantie)} '
              'avant le démarrage.', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        ],
      ],
    );
  }
}

/// Carte d'une invitation dans la liste des tontines et sur l'accueil.
class CarteInvitation extends StatelessWidget {
  final ApercuTontine invitation;
  final VoidCallback onTap;
  const CarteInvitation({super.key, required this.invitation, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final a = invitation;
    final detail = '${fcfa(a.cotisation)} · ${frequencesTontine[a.frequence]?.toLowerCase() ?? ''} · ${a.nbInscrits} sur ${a.nbMembres} membres';
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Semantics(
        button: true,
        label: '${a.createurNom} vous invite dans ${a.nom}. $detail. Voir l’invitation.',
        onTap: onTap,
        excludeSemantics: true,
        child: Material(
          color: AppColors.bleuClair,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: BorderSide(color: AppColors.blue.withValues(alpha: .3)),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                  child: const Icon(Icons.mail_outline_rounded, color: AppColors.blue, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text.rich(
                      TextSpan(children: [
                        TextSpan(text: a.createurNom, style: const TextStyle(fontWeight: FontWeight.w800)),
                        const TextSpan(text: ' vous invite dans '),
                        TextSpan(text: a.nom, style: const TextStyle(fontWeight: FontWeight.w800)),
                      ]),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: AppColors.ink, fontSize: 14),
                    ),
                    vGap(2),
                    Text(detail, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                  ]),
                ),
                const SizedBox(width: 8),
                appPill('Voir', color: AppColors.blue),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
