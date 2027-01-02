import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../models/argent.dart';
import '../models/collecte.dart';
import '../models/tontine.dart';
import 'regles.dart';

/// Issue d'un partage : WhatsApp ouvert, autre application choisie, message copié (pas de partage
/// possible sur cet appareil) ou échec.
enum IssuePartage { whatsapp, autre, copie, echec }

/// Invitations envoyées sur WhatsApp, ouvert PAR-DESSUS l'application (Android) : une fois le message
/// envoyé, ou avec le bouton retour, le client revient sur le même écran de NTÊMO.
/// Ailleurs (web, iPhone pour l'instant), le message est copié pour être collé.
class PartageWhatsApp {
  PartageWhatsApp._();
  static final instance = PartageWhatsApp._();

  static const _canal = MethodChannel('ntemo/whatsapp');

  /// Remplacé dans les tests : reçoit le texte et le numéro, renvoie l'issue.
  static Future<IssuePartage> Function(String texte, String? telephone)? deTest;

  bool get _android => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  /// WhatsApp est-il installé ? (sert au libellé du bouton)
  Future<bool> disponible() async {
    if (deTest != null) return true;
    if (!_android) return false;
    try {
      return await _canal.invokeMethod<bool>('disponible') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// Partage [texte] ; avec [telephone] (format +242…), ouvre directement la discussion avec ce numéro.
  Future<IssuePartage> partager(String texte, {String? telephone}) async {
    if (deTest != null) return deTest!(texte, telephone);
    if (_android) {
      try {
        final r = await _canal.invokeMethod<String>('partager', {'texte': texte, 'telephone': telephone});
        if (r == 'WHATSAPP') return IssuePartage.whatsapp;
        if (r == 'AUTRE') return IssuePartage.autre;
      } catch (_) {
        // Canal indisponible : le message est copié ci-dessous.
      }
    }
    try {
      await Clipboard.setData(ClipboardData(text: texte));
      return IssuePartage.copie;
    } catch (_) {
      return IssuePartage.echec;
    }
  }
}

/// Numéro au format international (+242…), quelle que soit sa présentation (« +242 06 123 45 67 »).
String? numeroWhatsApp(String telephone) {
  final chiffres = telephone.replaceAll(RegExp(r'[^\d+]'), '');
  return normaliserTelephone(chiffres);
}

/// Invitation à une tontine par son code : à partager à un contact ou à un groupe.
String messageTontine(Tontine t) {
  final rythme = (frequencesTontine[t.frequence] ?? '').toLowerCase();
  return 'Bonjour ! Je t’invite dans ma tontine « ${t.nom} » sur NTÊMO Fin : '
      '${fcfa(t.cotisation)}${rythme.isEmpty ? '' : ' $rythme'}, ${t.nbMembres} membres.\n'
      'Pour rejoindre : ouvre NTÊMO Fin, onglet Tontines, « Rejoindre avec un code », puis saisis le code ${t.codeInvitation}.';
}

/// Message à la personne invitée par son numéro : l'invitation l'attend déjà dans l'application.
String messageInvitationNumero(Tontine t) =>
    'Bonjour ! Je t’ai invité(e) dans ma tontine « ${t.nom} » sur NTÊMO Fin '
    '(${fcfa(t.cotisation)}${(frequencesTontine[t.frequence] ?? '').isEmpty ? '' : ' ${frequencesTontine[t.frequence]!.toLowerCase()}'}).\n'
    'Ouvre NTÊMO Fin avec ce numéro, onglet Tontines : l’invitation t’attend. Lis le règlement, puis accepte.';

/// Invitation à contribuer à une collecte par son code.
String messageCollecte(Collecte c) =>
    'Bonjour ! Participe à la collecte « ${c.titre} » sur NTÊMO Fin'
    '${c.objectif != null ? ' (objectif : ${fcfa(c.objectif!)})' : ''}.\n'
    'Ouvre NTÊMO Fin, onglet Collectes, « Contribuer avec un code », puis saisis le code ${c.codeInvitation}.';

/// Invitation à verser dans un coffre partagé par son code [COF-05].
String messageCoffre(CoffreClient k, String code) =>
    'Bonjour ! Je mets de côté pour « ${k.nom} » sur NTÊMO Fin'
    '${k.objectif != null ? ' (objectif : ${fcfa(k.objectif!)})' : ''}. Tu peux y participer depuis ton épargne.\n'
    'Ouvre NTÊMO Fin, onglet Coffres, « Rejoindre un coffre partagé », puis saisis le code $code.';
