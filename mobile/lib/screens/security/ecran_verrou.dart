import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';
import 'clavier_pin.dart';

/// Écran posé par-dessus l'application tant qu'elle est verrouillée.
class EcranVerrou extends StatelessWidget {
  const EcranVerrou({super.key});

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final corps = switch (v.etat) {
      EtatVerrou.verification || EtatVerrou.ouvert => const Center(child: CircularProgressIndicator()),
      EtatVerrou.creerPin => _Cadre(child: ChoixPin(surChoisi: (pin) => _essayer(() => v.creerPin(pin)))),
      EtatVerrou.saisirPin => const _SaisiePin(),
      EtatVerrou.reconnexionSms => const _ReconnexionSms(),
      EtatVerrou.reinitialiser => const _Reinitialisation(),
      EtatVerrou.erreur => _Cadre(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.cloud_off_outlined, size: 48, color: AppColors.muted),
            const SizedBox(height: 12),
            Text(v.erreur ?? 'Erreur', textAlign: TextAlign.center, style: const TextStyle(color: AppColors.navy)),
            const SizedBox(height: 16),
            appButton('Réessayer', onPressed: v.demarrer),
            TextButton(onPressed: ClientService.instance.deconnecter, child: const Text('Se déconnecter')),
          ]),
        ),
    };
    return Scaffold(backgroundColor: AppColors.background, body: SafeArea(child: corps));
  }
}

/// Exécute une action du verrou ; renvoie son message d'erreur, ou null.
Future<String?> _essayer(Future<void> Function() action) async {
  try {
    await action();
    return null;
  } on ErreurApp catch (e) {
    return e.message;
  }
}

class _Cadre extends StatelessWidget {
  final Widget child;
  const _Cadre({required this.child});
  @override
  Widget build(BuildContext context) => Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 380), child: child),
        ),
      );
}

class _SaisiePin extends StatefulWidget {
  const _SaisiePin();
  @override
  State<_SaisiePin> createState() => _SaisiePinState();
}

class _SaisiePinState extends State<_SaisiePin> {
  String? _erreur;

  @override
  void initState() {
    super.initState();
    // Empreinte proposée d'emblée si elle est activée sur cet appareil.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && VerrouPortee.of(context).biometriePrete) _biometrie();
    });
  }

  Future<void> _biometrie() async {
    final e = await VerrouPortee.of(context).ouvrirParBiometrie();
    if (mounted && e != null && e.isNotEmpty) setState(() => _erreur = e);
  }

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final s = SessionClient.of(context);
    final prenom = s.etat == EtatSession.pret ? s.fiche.prenoms.split(' ').first : '';
    return _Cadre(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        const CircleAvatar(radius: 28, backgroundColor: Color(0xFFE8EEF9), child: Icon(Icons.lock_outline, color: AppColors.navy)),
        const SizedBox(height: 12),
        Text(prenom.isEmpty ? 'Bonjour' : 'Bonjour $prenom', style: const TextStyle(color: AppColors.navy, fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        const Text('Saisissez votre code PIN', style: TextStyle(color: AppColors.muted, fontSize: 13)),
        const SizedBox(height: 20),
        ClavierPin(
          longueur: v.longueurPin,
          erreur: _erreur,
          surValider: v.saisirPin,
          toucheSupplementaire: v.biometriePrete
              ? IconButton(tooltip: 'Utiliser l’empreinte', onPressed: _biometrie, icon: const Icon(Icons.fingerprint, size: 32, color: AppColors.navy))
              : null,
        ),
        const SizedBox(height: 8),
        TextButton(onPressed: v.pinOublie, child: const Text('Code PIN oublié ?')),
        TextButton(onPressed: ClientService.instance.deconnecter, child: const Text('Changer de compte')),
      ]),
    );
  }
}

class _ReconnexionSms extends StatelessWidget {
  const _ReconnexionSms();
  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final bloque = v.securite?.bloque == true;
    return _Cadre(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        CircleAvatar(
          radius: 28,
          backgroundColor: const Color(0xFFFDECEC),
          child: Icon(bloque ? Icons.lock_person_outlined : Icons.sms_outlined, color: const Color(0xFFB3261E)),
        ),
        const SizedBox(height: 12),
        Text(bloque ? 'Compte bloqué' : 'Code SMS nécessaire',
            style: const TextStyle(color: AppColors.navy, fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        Text(
          bloque
              ? 'Votre compte est bloqué après 5 codes PIN erronés. Votre argent est en sécurité. '
                  'Pour choisir un nouveau code, reconnectez-vous avec un code reçu par SMS, puis confirmez votre identité.'
              : 'Pour choisir un nouveau code PIN, reconnectez-vous avec un code reçu par SMS, puis confirmez votre identité.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: AppColors.muted, fontSize: 13),
        ),
        const SizedBox(height: 20),
        appButton('Recevoir un code SMS', onPressed: v.reconnecterParSms),
        if (!bloque) TextButton(onPressed: v.annulerReinitialisation, child: const Text('J’ai retrouvé mon code')),
      ]),
    );
  }
}

/// PIN oublié ou compte bloqué, après un code SMS récent : identité puis nouveau code [SEC-04].
class _Reinitialisation extends StatefulWidget {
  const _Reinitialisation();
  @override
  State<_Reinitialisation> createState() => _ReinitialisationState();
}

class _ReinitialisationState extends State<_Reinitialisation> {
  DateTime? _naissance;
  final _piece = TextEditingController();
  var _identiteSaisie = false;
  String? _erreur;

  @override
  void dispose() {
    _piece.dispose();
    super.dispose();
  }

  Future<void> _choisirDate() async {
    final aujourdhui = DateTime.now();
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: _naissance ?? DateTime(aujourdhui.year - 30, 1, 1),
      firstDate: DateTime(aujourdhui.year - 120),
      lastDate: aujourdhui,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: 'Date de naissance',
    );
    if (d != null) setState(() => _naissance = d);
  }

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final s = SessionClient.of(context);
    final avecPiece = s.etat == EtatSession.pret && s.fiche.niveauKyc >= 2;
    if (_identiteSaisie) {
      return _Cadre(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ChoixPin(
            titre: 'Choisissez un nouveau code PIN',
            surChoisi: (pin) async {
              final e = await _essayer(() => v.reinitialiser(nouveau: pin, naissance: _naissance!, numeroPiece: avecPiece ? _piece.text.trim() : null));
              // Identité refusée : on revient au formulaire pour corriger.
              if (e != null && mounted) {
                setState(() {
                  _identiteSaisie = false;
                  _erreur = e;
                });
                return null;
              }
              return e;
            },
          ),
          TextButton(onPressed: () => setState(() => _identiteSaisie = false), child: const Text('Retour')),
        ]),
      );
    }
    return _Cadre(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        const Text('Confirmez votre identité', textAlign: TextAlign.center, style: TextStyle(color: AppColors.navy, fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text(
          avecPiece
              ? 'Indiquez votre date de naissance et le numéro de la pièce d’identité de votre dossier.'
              : 'Indiquez votre date de naissance, telle que donnée à l’inscription.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: AppColors.muted, fontSize: 13),
        ),
        const SizedBox(height: 20),
        appLabel('Date de naissance'),
        OutlinedButton.icon(
          onPressed: _choisirDate,
          icon: const Icon(Icons.cake_outlined),
          label: Text(_naissance == null ? 'Choisir la date' : jourLisible(_naissance!)),
        ),
        const SizedBox(height: 12),
        if (avecPiece) appTextField('Numéro de la pièce d’identité', controller: _piece, capitalization: TextCapitalization.characters, maxLength: 40),
        appErreur(_erreur),
        appButton('Continuer', onPressed: () {
          if (_naissance == null) return setState(() => _erreur = 'Indiquez votre date de naissance.');
          if (avecPiece && _piece.text.trim().length < 3) return setState(() => _erreur = 'Indiquez le numéro de votre pièce.');
          setState(() {
            _erreur = null;
            _identiteSaisie = true;
          });
        }),
        TextButton(onPressed: v.annulerReinitialisation, child: const Text('Annuler')),
      ]),
    );
  }
}

/// Couche posée au-dessus du navigateur de l'application : tant que [verrouille], l'écran du code
/// PIN la recouvre ; l'application garde ses écrans ouverts mais ne reçoit ni toucher ni lecteur
/// d'écran. Chaque toucher repousse le verrouillage pour inactivité.
class CoucheVerrou extends StatelessWidget {
  final Verrou verrou;
  final bool verrouille;
  final Widget child;
  const CoucheVerrou({super.key, required this.verrou, required this.verrouille, required this.child});

  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: (_) => verrou.activite(),
        child: Stack(fit: StackFit.expand, children: [
          ExcludeSemantics(
            excluding: verrouille,
            child: IgnorePointer(ignoring: verrouille, child: TickerMode(enabled: !verrouille, child: child)),
          ),
          if (verrouille)
            // Navigateur propre à l'écran de verrouillage (calendrier, champs de saisie).
            // HeroControllerScope.none : sans lui, ce navigateur partagerait le HeroController de
            // l'application, et plus aucun écran ne s'ouvrirait après le déverrouillage.
            HeroControllerScope.none(
              child: Navigator(onGenerateRoute: (_) => MaterialPageRoute<void>(builder: (_) => const EcranVerrou())),
            ),
        ]),
      );
}
