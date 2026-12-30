import 'package:flutter/material.dart';

import '../../services/partage_whatsapp.dart';

/// Logo WhatsApp (Phosphor « whatsappLogo »).
const iconeWhatsApp = IconData(0xe5d0, fontFamily: 'PhosphorRegular');

/// Vert de WhatsApp, assombri pour rester lisible sur fond blanc (contraste ≥ 4,5).
const vertWhatsApp = Color(0xFF128C4B);

/// Message de retour après un partage, ou null s'il n'y a rien à dire (WhatsApp ouvert).
String? retourPartage(IssuePartage issue) => switch (issue) {
  IssuePartage.whatsapp => null,
  IssuePartage.autre => null,
  IssuePartage.copie => 'Message copié : collez-le dans WhatsApp ou dans un SMS.',
  IssuePartage.echec => 'Le partage n’a pas pu s’ouvrir. Réessayez.',
};

/// Bouton « Inviter sur WhatsApp » : WhatsApp s'ouvre par-dessus l'application, le message déjà écrit ;
/// le client choisit un contact ou un groupe, envoie, et revient sur le même écran.
/// [telephone] : ouvre directement la discussion avec ce numéro. [onRetour] reçoit le message à afficher.
class BoutonWhatsApp extends StatefulWidget {
  final String libelle;
  final String message;
  final String? telephone;
  final bool compact;
  final ValueChanged<String> onRetour;
  const BoutonWhatsApp({
    super.key,
    this.libelle = 'Inviter sur WhatsApp',
    required this.message,
    this.telephone,
    this.compact = false,
    required this.onRetour,
  });

  @override
  State<BoutonWhatsApp> createState() => _BoutonWhatsAppState();
}

class _BoutonWhatsAppState extends State<BoutonWhatsApp> {
  bool _ouverture = false;

  Future<void> _partager() async {
    setState(() => _ouverture = true);
    try {
      final issue = await PartageWhatsApp.instance.partager(widget.message, telephone: widget.telephone);
      final retour = retourPartage(issue);
      if (retour != null && mounted) widget.onRetour(retour);
    } finally {
      if (mounted) setState(() => _ouverture = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final onPressed = _ouverture ? null : _partager;
    if (widget.compact) {
      return TextButton.icon(
        style: TextButton.styleFrom(foregroundColor: vertWhatsApp),
        onPressed: onPressed,
        icon: const Icon(iconeWhatsApp, size: 18),
        label: Text(widget.libelle),
      );
    }
    return SizedBox(
      width: double.infinity,
      height: 52,
      child: FilledButton.icon(
        style: FilledButton.styleFrom(
          backgroundColor: vertWhatsApp,
          foregroundColor: Colors.white,
          shape: const StadiumBorder(),
        ),
        onPressed: onPressed,
        icon: const Icon(iconeWhatsApp, size: 22),
        label: Text(widget.libelle, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
      ),
    );
  }
}
