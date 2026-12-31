import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../services/client_service.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';
import 'clavier_pin.dart';
import '../../core/app_icones.dart';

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
      EtatVerrou.reconnexion => const _Reconnexion(),
      EtatVerrou.reinitialiser => const _Reinitialisation(),
      EtatVerrou.erreur => _Cadre(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const _Pastille(AppIcones.horsLigne, alerte: true),
            const SizedBox(height: 16),
            Text(v.erreur ?? 'Erreur', textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 15, height: 1.4)),
            const SizedBox(height: 24),
            appButton(context.tr('Réessayer', "Try again"), onPressed: v.demarrer),
            TextButton(onPressed: ClientService.instance.deconnecter, child: Text(context.tr('Se déconnecter', "Sign out"))),
          ]),
        ),
    };
    return Scaffold(backgroundColor: Theme.of(context).colorScheme.surface, body: SafeArea(child: corps));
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

/// Pastille en tête des écrans du verrou : dégradé de la marque, ou rouge pour une alerte.
class _Pastille extends StatelessWidget {
  final IconData icone;
  final bool alerte;
  const _Pastille(this.icone, {this.alerte = false});
  @override
  Widget build(BuildContext context) => Container(
        width: 64,
        height: 64,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(22),
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: alerte ? const [Color(0xFF7A1A14), AppColors.rouge] : const [AppColors.navy, AppColors.blue],
          ),
          boxShadow: [BoxShadow(color: (alerte ? AppColors.rouge : AppColors.blue).withValues(alpha: .25), blurRadius: 18, offset: const Offset(0, 8))],
        ),
        child: Icon(icone, color: Colors.white, size: 30),
      );
}

/// Initiales du client dans un rond bleu, avec un petit cadenas : on sait tout de suite quel
/// compte on ouvre.
class _AvatarVerrou extends StatelessWidget {
  final String initiales;
  const _AvatarVerrou({required this.initiales});
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      width: 84,
      height: 84,
      child: Stack(clipBehavior: Clip.none, children: [
        Container(
          width: 80,
          height: 80,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), AppColors.blue]),
            border: Border.all(color: Theme.of(context).colorScheme.surface, width: 3),
            boxShadow: [BoxShadow(color: AppColors.blue.withValues(alpha: .28), blurRadius: 20, offset: const Offset(0, 8))],
          ),
          child: initiales.isEmpty
              ? const Icon(AppIcones.profil, color: Colors.white, size: 34)
              : Text(initiales, style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: .5)),
        ),
        Positioned(
          right: 0,
          bottom: 0,
          child: Container(
            width: 30,
            height: 30,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: Theme.of(context).colorScheme.surface,
              boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 6, offset: Offset(0, 2))],
            ),
            child: Icon(AppIcones.cadenasPlein, size: 16, color: Theme.of(context).colorScheme.primary),
          ),
        ),
      ]),
    ),
  );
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
    final pret = s.etat == EtatSession.pret;
    final prenom = pret ? s.fiche.prenoms.split(' ').first : '';
    String initiale(String t) => t.trim().isEmpty ? '' : t.trim()[0].toUpperCase();
    final initiales = pret ? '${initiale(s.fiche.prenoms)}${initiale(s.fiche.nom)}' : '';
    return _Cadre(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        _AvatarVerrou(initiales: initiales),
        vGap(AppSpace.l),
        Text(
          prenom.isEmpty ? context.tr('Bonjour', 'Hello') : context.tr('Bonjour $prenom', 'Hello $prenom'),
          textAlign: TextAlign.center,
          style: AppTexte.titreEcran,
        ),
        vGap(AppSpace.s),
        Text(
          context.tr('Saisissez votre code PIN', 'Enter your PIN'),
          textAlign: TextAlign.center,
          style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 14),
        ),
        vGap(AppSpace.xl),
        ClavierPin(
          longueur: v.longueurPin,
          erreur: _erreur,
          surValider: v.saisirPin,
          toucheSupplementaire: v.biometriePrete
              ? IconButton(tooltip: 'Utiliser l’empreinte', onPressed: _biometrie, icon: Icon(AppIcones.empreinte, size: 34, color: Theme.of(context).colorScheme.primary))
              : null,
        ),
        const SizedBox(height: AppSpace.m),
        Wrap(alignment: WrapAlignment.center, spacing: AppSpace.s, children: [
          TextButton(onPressed: v.pinOublie, child: const Text('Code PIN oublié ?')),
          TextButton(
            onPressed: ClientService.instance.deconnecter,
            style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant),
            child: const Text('Changer de compte'),
          ),
        ]),
      ]),
    );
  }
}

class _Reconnexion extends StatelessWidget {
  const _Reconnexion();
  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final bloque = v.securite?.bloque == true;
    return _Cadre(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        _Pastille(bloque ? AppIcones.verrou : AppIcones.connexion, alerte: bloque),
        const SizedBox(height: 16),
        Text(bloque ? 'Compte bloqué' : 'Reconnexion nécessaire',
            style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 22, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        Text(
          bloque
              ? 'Votre compte est bloqué après 5 codes PIN erronés. Votre argent est en sécurité. '
                  'Pour choisir un nouveau code, reconnectez-vous (mot de passe ou Google), puis confirmez votre identité.'
              : 'Pour choisir un nouveau code PIN, reconnectez-vous (mot de passe ou Google), puis confirmez votre identité.',
          textAlign: TextAlign.center,
          style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 14, height: 1.4),
        ),
        const SizedBox(height: 24),
        appButton('Me reconnecter', onPressed: v.reconnecter),
        if (!bloque) TextButton(onPressed: v.annulerReinitialisation, child: const Text('J’ai retrouvé mon code')),
      ]),
    );
  }
}

/// PIN oublié ou compte bloqué, après une connexion récente : identité puis nouveau code [SEC-04].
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
            titre: context.tr('Choisissez un nouveau code PIN', "Choose a new PIN"),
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
          TextButton(onPressed: () => setState(() => _identiteSaisie = false), child: Text(context.tr('Retour', "Back"))),
        ]),
      );
    }
    return _Cadre(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        const Center(child: _Pastille(AppIcones.identite)),
        const SizedBox(height: 16),
        Text('Confirmez votre identité', textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 22, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text(
          avecPiece
              ? 'Indiquez votre date de naissance et le numéro de la pièce d’identité de votre dossier.'
              : 'Indiquez votre date de naissance, telle que donnée à l’inscription.',
          textAlign: TextAlign.center,
          style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 14, height: 1.4),
        ),
        const SizedBox(height: 20),
        ChampDate(libelle: context.tr('Date de naissance', "Date of birth"), valeur: _naissance, onTap: _choisirDate, vide: 'Choisir la date'),
        const SizedBox(height: 12),
        if (avecPiece) appTextField('Numéro de la pièce d’identité', controller: _piece, capitalization: TextCapitalization.characters, maxLength: 40),
        appErreur(_erreur),
        appButton(context.tr('Continuer', "Continue"), onPressed: () {
          if (_naissance == null) return setState(() => _erreur = 'Indiquez votre date de naissance.');
          if (avecPiece && _piece.text.trim().length < 3) return setState(() => _erreur = 'Indiquez le numéro de votre pièce.');
          setState(() {
            _erreur = null;
            _identiteSaisie = true;
          });
        }),
        TextButton(onPressed: v.annulerReinitialisation, child: Text(context.tr('Annuler', "Cancel"))),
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
