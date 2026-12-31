import 'dart:async';

import 'package:flutter/widgets.dart';

import '../models/argent.dart';
import 'client_service.dart';

/// Solde et historique du client, partagés par l'accueil, l'historique et les écrans de dépôt et
/// de retrait. Rafraîchis toutes les 4 secondes tant qu'une opération attend l'opérateur ou la
/// validation de l'EMF : la confirmation apparaît sans que le client ait à recharger.
class ArgentClient extends ChangeNotifier {
  ArgentClient({Future<CompteClient> Function()? source, this.intervalleSuivi = const Duration(seconds: 4)})
      : _source = source ?? ClientService.instance.compte;

  final Future<CompteClient> Function() _source;
  final Duration intervalleSuivi;
  CompteClient? compte;
  bool chargement = false;
  String? erreur;
  Timer? _suivi;
  bool _ferme = false;

  Future<void> rafraichir() async {
    if (_ferme) return;
    chargement = true;
    notifyListeners();
    try {
      compte = await _source();
      erreur = null;
    } on ErreurApp catch (e) {
      erreur = e.message;
    } catch (_) {
      erreur = 'Solde indisponible. Tirez vers le bas pour réessayer.';
    }
    if (_ferme) return;
    chargement = false;
    _planifierSuivi();
    notifyListeners();
  }

  void _planifierSuivi() {
    _suivi?.cancel();
    if (compte?.aDesOperationsEnCours == true) _suivi = Timer(intervalleSuivi, rafraichir);
  }

  @override
  void dispose() {
    _ferme = true;
    _suivi?.cancel();
    super.dispose();
  }
}

class ArgentPortee extends InheritedNotifier<ArgentClient> {
  const ArgentPortee({super.key, required ArgentClient argent, required super.child}) : super(notifier: argent);

  static ArgentClient of(BuildContext context) {
    final p = context.dependOnInheritedWidgetOfExactType<ArgentPortee>();
    assert(p != null, 'ArgentPortee absent : il doit entourer le navigateur.');
    return p!.notifier!;
  }

  static ArgentClient? maybeOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<ArgentPortee>()?.notifier;
}
