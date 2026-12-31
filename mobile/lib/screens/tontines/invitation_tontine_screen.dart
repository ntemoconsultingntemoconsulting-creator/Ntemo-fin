import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/tontine.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import 'rejoindre_tontine_screen.dart';
import 'tontine_detail_screen.dart';
import '../../core/app_icones.dart';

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
        appButtonContour('Refuser', icone: AppIcones.fermer, onPressed: _occupe ? null : () => _repondre(false)),
      ]),
      children: [
        Apparition(
          child: CarteDegrade(
            couleurs: degradeMarque,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                TuileIcone(icone: AppIcones.invitation, couleur: Colors.white, fond: Colors.white.withValues(alpha: .18), taille: 40),
                const SizedBox(width: AppSpace.m),
                const Expanded(child: Text('Invitation à une tontine', style: TextStyle(color: Colors.white70, fontSize: 13))),
              ]),
              vGap(AppSpace.l),
              Text('${a.createurNom} vous invite à rejoindre « ${a.nom} »',
                  style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800, height: 1.25)),
              if (a.inviteLe != null) ...[
                vGap(AppSpace.s),
                Text('Invitation du ${jourLisible(a.inviteLe!)}', style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
              ],
            ]),
          ),
        ),
        vGap(AppSpace.l),
        Apparition(rang: 1, child: CarteApercuTontine(apercu: a)),
        vGap(AppSpace.m),
        Apparition(rang: 2, child: ReglementTontine(apercu: a)),
        vGap(AppSpace.m),
        if (complete)
          Text('Cette tontine est complète : il n’y a plus de place.',
              style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w700))
        else ...[
          AccordReglement(valeur: _accepte, onChanged: (v) => setState(() => _accepte = v)),
          vGap(AppSpace.s),
          NoteInfo(
            icone: AppIcones.garantie,
            texte: 'En acceptant, vous devenez membre tout de suite. Il vous restera à verser la garantie de ${fcfa(a.garantie)} '
                'avant le démarrage.',
          ),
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
      padding: const EdgeInsets.only(bottom: AppSpace.m),
      child: CarteTouchable(
        annonce: '${a.createurNom} vous invite dans ${a.nom}. $detail. Voir l’invitation.',
        onTap: onTap,
        child: Row(children: [
          const TuileIcone(icone: AppIcones.invitation, taille: 44),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text.rich(
                TextSpan(children: [
                  TextSpan(text: a.createurNom, style: const TextStyle(fontWeight: FontWeight.w700)),
                  const TextSpan(text: ' vous invite dans '),
                  TextSpan(text: a.nom, style: const TextStyle(fontWeight: FontWeight.w700)),
                ]),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 14.5, height: 1.3),
              ),
              vGap(AppSpace.xs),
              Text(detail, style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
            ]),
          ),
          const SizedBox(width: AppSpace.s),
          appPill(context.tr('Voir', "View"), color: AppColors.blue),
        ]),
      ),
    );
  }
}
