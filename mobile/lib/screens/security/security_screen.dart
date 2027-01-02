import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../models/securite.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/securite_locale.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';
import 'clavier_pin.dart';
import '../../core/app_icones.dart';

/// Sécurité du compte [SEC-02, SEC-06] : empreinte, code PIN, appareils connectés et dernières connexions.
class SecurityScreen extends StatefulWidget {
  const SecurityScreen({super.key});

  /// État de sécurité (remplacé dans les tests, sans serveur).
  static Future<SecuriteCompte> Function()? securiteDeTest;

  @override
  State<SecurityScreen> createState() => _SecurityScreenState();
}

class _SecurityScreenState extends State<SecurityScreen> {
  SecuriteCompte? _securite;
  String? _appareilId;
  String? _erreur;
  String? _succes;
  var _occupe = false;
  var _toutVoir = false;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    try {
      final test = SecurityScreen.securiteDeTest;
      final s = test != null ? await test() : await ClientService.instance.securite(_appareilId ??= await SecuriteLocale.instance.appareilId());
      if (mounted) setState(() => _securite = s);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    }
  }

  Future<void> _agir(Future<void> Function() action, String succes) async {
    setState(() {
      _occupe = true;
      _erreur = null;
      _succes = null;
    });
    try {
      await action();
      if (mounted) setState(() => _succes = succes);
      await _charger();
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _basculerBiometrie(Verrou v, bool activer) async {
    if (!activer) return _agir(v.desactiverBiometrie, 'Empreinte désactivée sur cet appareil.');
    final preuve = await demanderPin(context, titre: 'Activer l’empreinte', detail: 'Saisissez votre code PIN pour confirmer.');
    if (preuve == null) return;
    await _agir(() => v.activerBiometrie(preuve.pin), 'Empreinte activée : elle ouvrira l’application sur cet appareil.');
  }

  Future<void> _deconnecter(AppareilClient a) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Déconnecter cet appareil ?'),
        content: Text('« ${a.nom} » devra se reconnecter (mot de passe ou Google) pour accéder à votre compte.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Déconnecter')),
        ],
      ),
    );
    if (ok != true) return;
    await _agir(() => ClientService.instance.deconnecterAppareil(appareilId: _appareilId!, cible: a.id), '« ${a.nom} » est déconnecté.');
  }

  String _quand(DateTime? d) {
    if (d == null) return '';
    final h = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    return '${jourLisible(d)} à $h';
  }

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.maybeOf(context);
    final s = _securite;
    final titre = context.tr('Sécurité du compte', "Account security");
    if (s == null) {
      return PageOnglet(titre: titre, children: [
        Padding(
          padding: const EdgeInsets.only(top: 80),
          child: Center(
            child: _erreur == null
                ? const CircularProgressIndicator()
                : Column(mainAxisSize: MainAxisSize.min, children: [
                    appErreur(_erreur),
                    TextButton(onPressed: _charger, child: Text(context.tr('Réessayer', 'Try again'))),
                  ]),
          ),
        ),
      ]);
    }
    final biometrie = v?.biometriePrete ?? s.etat.biometrie;
    final materiel = v?.biometrieMaterielle == true;
    final google = SessionClient.of(context).fiche.google;
    final alertes = s.connexions.where((c) => c.alerte).length;
    final actifs = s.appareils.where((a) => !a.deconnecte).length;
    final appareils = [...s.appareils]..sort((a, b) => a.actuel ? -1 : b.actuel ? 1 : (a.deconnecte ? 1 : 0) - (b.deconnecte ? 1 : 0));
    final connexions = _toutVoir ? s.connexions : s.connexions.take(6).toList();
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return PageOnglet(
      titre: titre,
      sousTitre: '$actifs appareil${actifs > 1 ? 's' : ''} connecté${actifs > 1 ? 's' : ''}',
      onRefresh: _charger,
      children: [
        bloc(_Bouclier(
          protections: [
            (texte: 'Code PIN à ${s.etat.pinLongueur ?? 4} chiffres', actif: s.etat.pinDefini),
            (texte: materiel ? 'Empreinte ou visage' : 'Empreinte (non disponible ici)', actif: biometrie),
            (texte: google ? 'Connexion Google' : 'Mot de passe', actif: true),
          ],
          conseil: !biometrie && materiel
              ? 'Activez l’empreinte : vous ouvrirez l’application plus vite, sans montrer votre code.'
              : alertes > 0
                  ? '$alertes alerte${alertes > 1 ? 's' : ''} récente${alertes > 1 ? 's' : ''} ci-dessous : vérifiez qu’il s’agit bien de vous.'
                  : 'Code demandé à l’ouverture, après 5 minutes d’inactivité et avant chaque retrait ou paiement.',
        )),
        vGap(AppSpace.l),
        if (_succes != null) Padding(padding: const EdgeInsets.only(bottom: AppSpace.m), child: BandeauSucces(texte: _succes!)),
        appErreur(_erreur),
        bloc(sectionTitle('Méthodes de sécurité')),
        bloc(_Groupe(lignes: [
          MergeSemantics(
            child: LigneMenu(
              icone: AppIcones.empreinte,
              couleur: AppColors.green,
              titre: context.tr('Empreinte ou visage', "Fingerprint or face"),
              detail: materiel ? 'Pour ouvrir l’application sur cet appareil' : 'Non disponible sur cet appareil',
              droite: Switch(
                value: biometrie,
                onChanged: _occupe || v == null || !materiel ? null : (x) => _basculerBiometrie(v, x),
                activeThumbColor: Colors.white,
                activeTrackColor: AppColors.green,
              ),
            ),
          ),
          LigneMenu(
            icone: AppIcones.pin,
            titre: context.tr('Changer mon code PIN', "Change my PIN"),
            detail: context.tr('Ancien code, puis le nouveau', "Enter your current PIN, then the new one"),
            onTap: _occupe || v == null
                ? null
                : () async {
                    final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const ChangerPinScreen()));
                    if (ok == true && mounted) {
                      setState(() => _succes = 'Code PIN modifié.');
                      _charger();
                    }
                  },
          ),
          if (google)
            LigneMenu(
              icone: AppIcones.compte,
              couleur: const Color(0xFF6A3FD0),
              titre: context.tr('Connexion avec Google', "Google sign-in"),
              detail: context.tr('Votre mot de passe est celui de votre compte Google.', "You use your Google account password."),
            )
          else
            LigneMenu(
              icone: AppIcones.cle,
              couleur: const Color(0xFF6A3FD0),
              titre: context.tr('Changer mon mot de passe', "Change my password"),
              detail: context.tr('Pour vous connecter avec votre numéro', "For signing in with your phone number"),
              onTap: _occupe
                  ? null
                  : () async {
                      final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const ChangerMotDePasseScreen()));
                      if (ok == true && mounted) setState(() => _succes = 'Mot de passe modifié.');
                    },
            ),
        ])),
        bloc(sectionTitle('Appareils connectés')),
        bloc(_Groupe(lignes: [
          for (final a in appareils) _LigneAppareil(appareil: a, quand: _quand(a.dernierLe), onDeconnecter: _occupe || a.actuel || a.deconnecte ? null : () => _deconnecter(a)),
        ])),
        bloc(sectionTitle('Dernières connexions')),
        if (s.connexions.isEmpty)
          bloc(appCard(const EmptyState(icon: AppIcones.identite, title: 'Aucune activité', message: 'Les ouvertures et les alertes de sécurité apparaîtront ici.')))
        else
          bloc(Container(
            padding: const EdgeInsets.fromLTRB(AppSpace.l, AppSpace.m, AppSpace.l, AppSpace.s),
            decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
            child: Column(children: [
              for (final (i, c) in connexions.indexed) _Evenement(connexion: c, quand: _quand(c.date), dernier: i == connexions.length - 1),
              if (s.connexions.length > 6)
                TextButton(
                  onPressed: () => setState(() => _toutVoir = !_toutVoir),
                  child: Text(_toutVoir ? 'Voir moins' : 'Voir les ${s.connexions.length} événements'),
                ),
            ]),
          )),
        vGap(AppSpace.l),
        const NoteInfo(
          icone: AppIcones.info,
          texte: 'Après 5 codes PIN erronés, le compte est bloqué : il faut alors se reconnecter et confirmer son identité. '
              'Un appareil que vous ne reconnaissez pas ? Déconnectez-le puis changez votre code PIN.',
        ),
      ],
    );
  }
}

/// En-tête : carte NTÊMO avec un bouclier dessiné, l'état de chaque protection et le conseil du moment.
class _Bouclier extends StatelessWidget {
  final List<({String texte, bool actif})> protections;
  final String conseil;
  const _Bouclier({required this.protections, required this.conseil});

  @override
  Widget build(BuildContext context) {
    final actives = protections.where((p) => p.actif).length;
    final complet = actives == protections.length;
    return CarteNtemo(
      couleurs: complet ? CarteNtemo.depuis(AppColors.green) : CarteNtemo.depuis(const Color(0xFFD9691E)),
      proportions: false,
      entete: const EnteteCarte(icone: AppIcones.securite, texte: 'Sécurité'),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          ExcludeSemantics(
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: actives / protections.length),
              duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.long,
              curve: Mouvement.pose,
              builder: (_, t, _) => SizedBox(
                width: 72,
                height: 72,
                child: CustomPaint(painter: _PeintreBouclier(t: t, teinte: Colors.white, fond: Colors.white.withValues(alpha: .12))),
              ),
            ),
          ),
          const SizedBox(width: AppSpace.l),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(complet ? 'Compte protégé' : 'Protection à renforcer',
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white, height: 1.15)),
              vGap(4),
              Text('$actives protection${actives > 1 ? 's' : ''} sur ${protections.length}',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: blanc85)),
              vGap(AppSpace.s),
              // Une barre par protection : pleine quand elle est active.
              ExcludeSemantics(
                child: Row(children: [
                  for (final (i, p) in protections.indexed) ...[
                    if (i > 0) const SizedBox(width: 4),
                    Expanded(
                      child: AnimatedContainer(
                        duration: Mouvement.moyen,
                        height: 5,
                        decoration: BoxDecoration(color: p.actif ? Colors.white : Colors.white30, borderRadius: BorderRadius.circular(3)),
                      ),
                    ),
                  ],
                ]),
              ),
            ]),
          ),
        ]),
        vGap(AppSpace.l),
        Wrap(spacing: AppSpace.s, runSpacing: AppSpace.s, children: [
          for (final p in protections)
            Container(
              padding: const EdgeInsets.fromLTRB(8, 6, 12, 6),
              decoration: BoxDecoration(
                color: p.actif ? Colors.white.withValues(alpha: .2) : Colors.black.withValues(alpha: .12),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(p.actif ? AppIcones.succesPlein : AppIcones.attention, size: 16, color: Colors.white),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(p.texte, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Colors.white)),
                ),
              ]),
            ),
        ]),
        vGap(AppSpace.m),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          decoration: BoxDecoration(color: Colors.white.withValues(alpha: .14), borderRadius: BorderRadius.circular(14)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Padding(padding: EdgeInsets.only(top: 1), child: Icon(AppIcones.conseil, size: 16, color: Colors.white)),
            const SizedBox(width: AppSpace.s),
            Expanded(child: Text(conseil, style: const TextStyle(fontSize: 12.5, height: 1.4, color: Colors.white, fontWeight: FontWeight.w500))),
          ]),
        ),
      ]),
    );
  }
}

/// Bouclier : contour qui se remplit selon les protections actives, coche au centre.
class _PeintreBouclier extends CustomPainter {
  final double t;
  final Color teinte;
  final Color fond;
  _PeintreBouclier({required this.t, required this.teinte, required this.fond});

  @override
  void paint(Canvas canvas, Size s) {
    final w = s.width, h = s.height;
    final bouclier = Path()
      ..moveTo(w * .5, h * .04)
      ..cubicTo(w * .66, h * .14, w * .8, h * .17, w * .9, h * .18)
      ..cubicTo(w * .9, h * .58, w * .76, h * .82, w * .5, h * .96)
      ..cubicTo(w * .24, h * .82, w * .1, h * .58, w * .1, h * .18)
      ..cubicTo(w * .2, h * .17, w * .34, h * .14, w * .5, h * .04)
      ..close();
    canvas.drawPath(bouclier, Paint()..color = fond);
    canvas.drawPath(bouclier, Paint()..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [teinte.withValues(alpha: .22), teinte.withValues(alpha: .08)]).createShader(Offset.zero & s));
    final contour = Paint()
      ..color = teinte.withValues(alpha: .2)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4;
    canvas.drawPath(bouclier, contour);
    for (final m in bouclier.computeMetrics()) {
      canvas.drawPath(m.extractPath(0, m.length * t), contour..color = teinte..strokeCap = StrokeCap.round);
    }
    final coche = Path()
      ..moveTo(w * .34, h * .5)
      ..lineTo(w * .46, h * .62)
      ..lineTo(w * .68, h * .38);
    canvas.drawPath(
      coche,
      Paint()
        ..color = teinte.withValues(alpha: .35 + .65 * t)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 5
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
  }

  @override
  bool shouldRepaint(_PeintreBouclier o) => o.t != t || o.teinte != teinte || o.fond != fond;
}

/// Lignes dans une même carte claire, séparées par un trait fin.
class _Groupe extends StatelessWidget {
  final List<Widget> lignes;
  const _Groupe({required this.lignes});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Material(
      color: palette.surfaceContainerLow,
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: Column(children: [
        for (final (i, l) in lignes.indexed) ...[
          if (i > 0) Divider(height: 1, indent: 66, endIndent: AppSpace.l, color: palette.outlineVariant),
          l,
        ],
      ]),
    );
  }
}

/// Un appareil : icône, nom, « Cet appareil » ou dernière utilisation, et le bouton pour le déconnecter.
class _LigneAppareil extends StatelessWidget {
  final AppareilClient appareil;
  final String quand;
  final VoidCallback? onDeconnecter;
  const _LigneAppareil({required this.appareil, required this.quand, this.onDeconnecter});

  @override
  Widget build(BuildContext context) {
    final a = appareil;
    final palette = Theme.of(context).colorScheme;
    final teinte = a.deconnecte ? palette.onSurfaceVariant : a.actuel ? AppColors.green : AppColors.blue;
    return LayoutBuilder(builder: (context, contraintes) {
      final etroit = contraintes.maxWidth < 300;
      return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: 12),
      child: Row(children: [
        Stack(clipBehavior: Clip.none, children: [
          TuileIcone(icone: a.plateforme == 'web' ? AppIcones.ordinateur : AppIcones.telephone, couleur: teinte, taille: 38),
          if (!a.deconnecte)
            Positioned(
              right: -2,
              bottom: -2,
              child: Container(
                width: 12,
                height: 12,
                decoration: BoxDecoration(color: a.actuel ? AppColors.green : AppColors.blue, shape: BoxShape.circle, border: Border.all(color: palette.surfaceContainerLow, width: 2)),
              ),
            ),
        ]),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(a.actuel ? '${a.nom} (cet appareil)' : a.nom,
                maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: palette.onSurface)),
            const SizedBox(height: 2),
            Text(
              a.deconnecte ? 'Déconnecté' : a.actuel ? 'Utilisé en ce moment' : 'Dernière utilisation : $quand',
              style: TextStyle(fontSize: 12.5, color: a.actuel ? AppColors.green : palette.onSurfaceVariant, fontWeight: a.actuel ? FontWeight.w600 : FontWeight.w400),
            ),
          ]),
        ),
        if (!a.actuel && !a.deconnecte)
          // Ligne étroite (petit écran, texte agrandi) : l'icône seule, le libellé en infobulle.
          etroit
              ? IconButton(tooltip: 'Déconnecter', color: AppColors.rouge, onPressed: onDeconnecter, icon: const Icon(AppIcones.deconnexion, size: 20))
              : TextButton(
                  style: TextButton.styleFrom(foregroundColor: AppColors.rouge),
                  onPressed: onDeconnecter,
                  child: const Text('Déconnecter'),
                ),
      ]),
    );
    });
  }
}

/// Un événement de la frise des connexions : point de couleur, trait vers le suivant, libellé et date.
class _Evenement extends StatelessWidget {
  final ConnexionClient connexion;
  final String quand;
  final bool dernier;
  const _Evenement({required this.connexion, required this.quand, required this.dernier});

  @override
  Widget build(BuildContext context) {
    final c = connexion;
    final palette = Theme.of(context).colorScheme;
    final teinte = c.alerte ? AppColors.rouge : AppColors.green;
    return MergeSemantics(
      child: IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SizedBox(
            width: 28,
            child: Column(children: [
              const SizedBox(height: 4),
              Container(
                width: 22,
                height: 22,
                decoration: BoxDecoration(color: teinte.withValues(alpha: .14), shape: BoxShape.circle),
                child: Icon(c.alerte ? AppIcones.attention : AppIcones.coche, size: 12, color: teinte),
              ),
              if (!dernier) Expanded(child: Container(width: 2, margin: const EdgeInsets.symmetric(vertical: 3), color: palette.outlineVariant)),
            ]),
          ),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AppSpace.m, top: 4),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(c.libelle, style: TextStyle(fontSize: 14, fontWeight: c.alerte ? FontWeight.w700 : FontWeight.w600, color: c.alerte ? AppColors.rouge : palette.onSurface)),
                const SizedBox(height: 2),
                Text('$quand${c.appareil == null ? '' : ' · ${c.appareil}'}', style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant)),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

/// Changement du code PIN : ancien code, puis nouveau code confirmé.
class ChangerPinScreen extends StatefulWidget {
  const ChangerPinScreen({super.key});
  @override
  State<ChangerPinScreen> createState() => _ChangerPinScreenState();
}

class _ChangerPinScreenState extends State<ChangerPinScreen> {
  String? _ancien;
  String? _erreur;

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final nav = Navigator.of(context);
    return AppPage(
      title: context.tr('Changer mon code PIN', "Change my PIN"),
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 380),
            child: _ancien == null
                ? Column(mainAxisSize: MainAxisSize.min, children: [
                    const TuileIcone(icone: AppIcones.cadenas, taille: 60),
                    const SizedBox(height: AppSpace.l),
                    Text('Saisissez votre code actuel', textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 20, fontWeight: FontWeight.w800)),
                    const SizedBox(height: AppSpace.s),
                    Text(
                      'Étape 1 sur 2 · puis vous choisirez le nouveau code.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13),
                    ),
                    const SizedBox(height: AppSpace.xl),
                    ClavierPin(
                      longueur: v.longueurPin,
                      erreur: _erreur,
                      surValider: (pin) async {
                        setState(() {
                          _ancien = pin;
                          _erreur = null;
                        });
                        return null;
                      },
                    ),
                  ])
                : ChoixPin(
                    titre: context.tr('Choisissez votre nouveau code', "Choose a new PIN"),
                    surChoisi: (pin) async {
                      if (pin == _ancien) return 'Le nouveau code doit être différent de l’ancien.';
                      try {
                        await v.changerPin(ancien: _ancien!, nouveau: pin);
                        nav.pop(true);
                        return null;
                      } on ErreurApp catch (e) {
                        // Ancien code erroné : on le redemande.
                        if (e.raison == 'PIN_ERRONE' || e.raison == 'PIN_BLOQUE') {
                          setState(() {
                            _ancien = null;
                            _erreur = e.message;
                          });
                          if (e.raison == 'PIN_BLOQUE') nav.pop();
                          return null;
                        }
                        return e.message;
                      }
                    },
                  ),
          ),
        ),
      ),
    );
  }
}

/// Changement du mot de passe de connexion, avec l'actuel.
class ChangerMotDePasseScreen extends StatefulWidget {
  const ChangerMotDePasseScreen({super.key});
  @override
  State<ChangerMotDePasseScreen> createState() => _ChangerMotDePasseScreenState();
}

class _ChangerMotDePasseScreenState extends State<ChangerMotDePasseScreen> {
  final _form = GlobalKey<FormState>();
  final _ancien = TextEditingController();
  final _nouveau = TextEditingController();
  final _confirmation = TextEditingController();
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    for (final c in [_ancien, _nouveau, _confirmation]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _envoyer() async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    setState(() => _occupe = true);
    try {
      await ClientService.instance.changerMotDePasse(ancien: _ancien.text, nouveau: _nouveau.text);
      if (mounted) Navigator.of(context).pop(true);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) => AppPage(
        title: context.tr('Changer mon mot de passe', "Change my password"),
        child: SafeArea(
          child: Form(
            key: _form,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
              Container(
                padding: const EdgeInsets.all(AppSpace.m),
                margin: const EdgeInsets.only(bottom: AppSpace.l),
                decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
                child: Row(children: [
                  const TuileIcone(icone: AppIcones.cle, couleur: Color(0xFF6A3FD0), taille: 44),
                  const SizedBox(width: AppSpace.m),
                  Expanded(
                    child: Text(
                      'Choisissez un mot de passe que vous n’utilisez nulle part ailleurs. '
                      'Une alerte de sécurité vous confirmera le changement.',
                      style: TextStyle(fontSize: 13, height: 1.4, color: Theme.of(context).colorScheme.onSurface),
                    ),
                  ),
                ]),
              ),
              ChampMotDePasse(libelle: 'Mot de passe actuel', controller: _ancien, validator: (v) => (v ?? '').isEmpty ? 'Champ obligatoire' : null),
              ChampMotDePasse(
                libelle: context.tr('Nouveau mot de passe', "New password"),
                controller: _nouveau,
                nouveau: true,
                aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
                validator: (v) => erreurMotDePasse(v ?? ''),
              ),
              ChampMotDePasse(
                libelle: context.tr('Confirmez le mot de passe', "Confirm your password"),
                controller: _confirmation,
                nouveau: true,
                validator: (v) => v != _nouveau.text ? 'Les deux mots de passe sont différents.' : null,
              ),
              appErreur(_erreur),
              appButton(_occupe ? 'Enregistrement…' : context.tr('Enregistrer', "Save"), onPressed: _occupe ? null : _envoyer),
            ]),
          ),
        ),
      );
}
