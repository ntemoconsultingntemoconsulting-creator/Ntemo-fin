import 'package:flutter/material.dart';

import '../../services/hors_ligne.dart';
import '../../services/verrou.dart';
import '../app_icones.dart';
import '../app_theme.dart';
import '../preferences_app.dart';

/// Date des données gardées, lisible : « aujourd’hui à 08:15 », « hier à 21:40 » ou « 28/12 à 09:05 ».
String dateDonneesHorsLigne(DateTime le, {DateTime? maintenant}) {
  final n = maintenant ?? DateTime.now();
  String deux(int v) => v.toString().padLeft(2, '0');
  final heure = '${deux(le.hour)}:${deux(le.minute)}';
  final jour = DateTime(le.year, le.month, le.day);
  final ecart = DateTime(n.year, n.month, n.day).difference(jour).inDays;
  if (ecart == 0) return 'aujourd’hui à $heure';
  if (ecart == 1) return 'hier à $heure';
  return '${deux(le.day)}/${deux(le.month)} à $heure';
}

/// L'application montre des données gardées (serveur injoignable) ?
bool estHorsLigne(BuildContext context) => HorsLigne.instance.actif || VerrouPortee.maybeOf(context)?.horsLigne == true;

/// Avant une opération d'argent : sans réseau, explique pourquoi elle attend et renvoie true.
Future<bool> operationImpossibleHorsLigne(BuildContext context) async {
  if (!estHorsLigne(context)) return false;
  await showDialog<void>(
    context: context,
    builder: (c) => AlertDialog(
      icon: const Icon(AppIcones.horsLigne),
      title: Text(c.tr('Pas de connexion Internet', 'No Internet connection')),
      content: Text(c.tr(
        'Sans réseau, NTÊMO Fin montre seulement les données de votre dernière connexion. Les dépôts, retraits, transferts, cotisations et réglages du compte reprendront dès que vous serez connecté : votre argent ne bouge pas en attendant.',
        'Without a connection, NTÊMO Fin only shows the data from your last connection. Deposits, withdrawals, transfers, contributions and account settings will resume as soon as you are back online: your money does not move in the meantime.',
      )),
      actions: [FilledButton(onPressed: () => Navigator.pop(c), child: Text(c.tr('Compris', 'Got it')))],
    ),
  );
  return true;
}

/// Bandeau en haut de l'application quand les données affichées sont celles de la dernière connexion.
class BandeauHorsLigne extends StatelessWidget {
  const BandeauHorsLigne({super.key});

  @override
  Widget build(BuildContext context) {
    final verrou = VerrouPortee.maybeOf(context);
    return ValueListenableBuilder<DateTime?>(
      valueListenable: HorsLigne.instance,
      builder: (context, le, _) {
        if (le == null && verrou?.horsLigne != true) return const SizedBox.shrink();
        final cs = Theme.of(context).colorScheme;
        final date = le == null ? null : dateDonneesHorsLigne(le);
        return Semantics(
          liveRegion: true,
          child: Container(
            width: double.infinity,
            color: cs.tertiaryContainer,
            padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.s),
            child: Row(children: [
              Icon(AppIcones.horsLigne, size: 18, color: cs.onTertiaryContainer),
              const SizedBox(width: AppSpace.s),
              Expanded(
                child: Text(
                  date == null
                      ? context.tr('Hors ligne · consultation seulement', 'Offline · view only')
                      : context.tr('Hors ligne · données du $date — consultation seulement', 'Offline · data from $date — view only'),
                  style: TextStyle(color: cs.onTertiaryContainer, fontSize: 13, fontWeight: FontWeight.w600),
                ),
              ),
            ]),
          ),
        );
      },
    );
  }
}
