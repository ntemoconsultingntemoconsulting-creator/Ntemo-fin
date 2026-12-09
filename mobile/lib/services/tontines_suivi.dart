import 'package:flutter/widgets.dart';

import '../models/tontine.dart';
import 'client_service.dart';

/// Tontines du client, partagées par l'onglet Tontines, l'accueil (prochaine cotisation) et les
/// écrans de détail. Chaque action renvoie la tontine à jour, qui remplace l'ancienne ici.
class TontinesSuivi extends ChangeNotifier {
  TontinesSuivi({Future<TontinesClient> Function()? source}) : _source = source ?? ClientService.instance.tontines;

  final Future<TontinesClient> Function() _source;
  TontinesClient? donnees;
  bool chargement = false;
  String? erreur;
  bool _ferme = false;

  Future<void> rafraichir() async {
    if (_ferme) return;
    chargement = true;
    notifyListeners();
    try {
      donnees = await _source();
      erreur = null;
    } on ErreurApp catch (e) {
      erreur = e.message;
    } catch (_) {
      erreur = 'Tontines indisponibles. Tirez vers le bas pour réessayer.';
    }
    if (_ferme) return;
    chargement = false;
    notifyListeners();
  }

  /// Remplace (ou ajoute) une tontine renvoyée par une action du client.
  void remplacer(Tontine t) {
    final d = donnees ?? const TontinesClient();
    final liste = [...d.tontines];
    final i = liste.indexWhere((x) => x.id == t.id);
    if (i >= 0) {
      liste[i] = t;
    } else {
      liste.insert(0, t);
    }
    donnees = TontinesClient(
      peutCreer: d.peutCreer,
      creerMax: d.creerMax,
      penaliteRetardPct: d.penaliteRetardPct,
      delaiGraceJours: d.delaiGraceJours,
      tontines: liste,
    );
    notifyListeners();
  }

  @override
  void dispose() {
    _ferme = true;
    super.dispose();
  }
}

class TontinesPortee extends InheritedNotifier<TontinesSuivi> {
  const TontinesPortee({super.key, required TontinesSuivi suivi, required super.child}) : super(notifier: suivi);

  static TontinesSuivi of(BuildContext context) {
    final p = context.dependOnInheritedWidgetOfExactType<TontinesPortee>();
    assert(p != null, 'TontinesPortee absent : il doit entourer le navigateur.');
    return p!.notifier!;
  }

  /// Pour les écrans qui s'en passent (accueil dans les tests).
  static TontinesSuivi? maybeOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<TontinesPortee>()?.notifier;
}
