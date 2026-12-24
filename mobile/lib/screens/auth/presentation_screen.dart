import 'package:flutter/material.dart';

import '../../core/widgets/marque.dart';
import 'connexion_screen.dart';
import 'inscription_screen.dart';
import 'mot_de_passe_oublie_screen.dart';
import '../../core/app_icones.dart';

/// Ce que voit un visiteur non connecté : la présentation, puis la création du compte, la
/// connexion ou le mot de passe oublié.
class AccueilVisiteur extends StatefulWidget {
  const AccueilVisiteur({super.key});
  @override
  State<AccueilVisiteur> createState() => _AccueilVisiteurState();
}

class _AccueilVisiteurState extends State<AccueilVisiteur> {
  var _vue = _Vue.presentation;

  void _aller(_Vue v) => setState(() => _vue = v);

  @override
  Widget build(BuildContext context) {
    if (_vue == _Vue.presentation) {
      return PresentationScreen(onCommencer: () => _aller(_Vue.inscription));
    }
    final retour = _vue == _Vue.motDePasseOublie ? _Vue.connexion : _Vue.presentation;
    // Le bouton retour d'Android revient en arrière au lieu de fermer l'application.
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (aFerme, _) {
        if (!aFerme) _aller(retour);
      },
      child: switch (_vue) {
        _Vue.inscription => InscriptionScreen(
          onRetour: () => _aller(_Vue.presentation),
          onConnexion: () => _aller(_Vue.connexion),
        ),
        _Vue.motDePasseOublie => MotDePasseOublieScreen(onRetour: () => _aller(_Vue.connexion)),
        _ => ConnexionScreen(
          onRetour: () => _aller(_Vue.presentation),
          onCreerCompte: () => _aller(_Vue.inscription),
          onMotDePasseOublie: () => _aller(_Vue.motDePasseOublie),
        ),
      },
    );
  }
}

enum _Vue { presentation, inscription, connexion, motDePasseOublie }

/// Les trois pages d'accueil (maquettes du 09/12/2026) : épargne, groupes, opérations.
/// Elles défilent seules, en boucle ; le visiteur peut aussi les faire glisser. Un seul bouton,
/// « Commencer », fixe en bas : il mène à la connexion, d'où l'on peut aussi créer son compte.
class PresentationScreen extends StatefulWidget {
  final VoidCallback onCommencer;
  const PresentationScreen({super.key, required this.onCommencer});
  @override
  State<PresentationScreen> createState() => _PresentationScreenState();
}

class _PresentationScreenState extends State<PresentationScreen> with SingleTickerProviderStateMixin {
  static const _nombre = 3;

  /// Durée d'affichage de chaque page.
  static const _affichage = Duration(milliseconds: 4500);

  /// Départ au milieu d'une très longue liste : on peut glisser dans les deux sens, sans fin.
  static const _depart = _nombre * 1000;

  final _pages = PageController(initialPage: _depart);
  late final _minuteur = AnimationController(vsync: this, duration: _affichage)
    ..addStatusListener((etat) {
      if (etat == AnimationStatus.completed && mounted) {
        _pages.nextPage(duration: const Duration(milliseconds: 650), curve: Curves.easeInOutCubic);
      }
    });
  var _index = _depart;
  var _defilementAuto = true;

  int get _page => _index % _nombre;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Avec un lecteur d'écran, les pages ne défilent pas seules : le visiteur garde la main.
    _defilementAuto = !MediaQuery.of(context).accessibleNavigation;
    if (_defilementAuto && !_minuteur.isAnimating) _minuteur.forward(from: 0);
  }

  @override
  void dispose() {
    _minuteur.dispose();
    _pages.dispose();
    super.dispose();
  }

  void _surPage(int i) {
    setState(() => _index = i);
    if (_defilementAuto) _minuteur.forward(from: 0);
  }

  /// Le défilement automatique s'arrête pendant que le doigt fait glisser les pages.
  bool _surDefilement(ScrollNotification n) {
    if (n is ScrollStartNotification && n.dragDetails != null) _minuteur.stop();
    if (n is ScrollEndNotification && _defilementAuto && !_minuteur.isAnimating) _minuteur.forward();
    return false;
  }

  static const _contenus = [
    (
      titre: 'Épargnez selon vos ',
      motCle: 'objectifs',
      texte: 'Créez vos coffres d’épargne, suivez votre progression et alimentez-les à votre rythme.',
      photo: 'epargne',
    ),
    (
      titre: 'Tontines et collectes en toute ',
      motCle: 'transparence',
      texte: 'Créez ou rejoignez des groupes et suivez les contributions de chacun.',
      photo: 'groupes',
    ),
    (
      titre: 'Dépôts et retraits ',
      motCle: 'sécurisés',
      texte:
          'Par MTN Mobile Money ou Airtel Money. Votre argent est détenu par un établissement '
          'de microfinance agréé, et chaque opération est protégée par votre code PIN.',
      photo: 'operations',
    ),
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Marque.fond,
    body: Stack(
      children: [
        const Positioned.fill(child: CourbesMarque()),
        SafeArea(
          child: LayoutBuilder(
            builder: (context, cadre) {
              final compact = cadre.maxHeight < 660;
              return Column(
                children: [
                  // Pas de logo ici : il vient d'être montré par l'écran de lancement.
                  SizedBox(height: compact ? 12 : 28),
                  Expanded(
                    child: NotificationListener<ScrollNotification>(
                      onNotification: _surDefilement,
                      child: PageView.builder(
                        controller: _pages,
                        onPageChanged: _surPage,
                        itemBuilder: (context, i) {
                          final c = _contenus[i % _nombre];
                          final actif = i == _index;
                          return _Page(
                            titre: c.titre,
                            motCle: c.motCle,
                            texte: c.texte,
                            compact: compact,
                            actif: actif,
                            illustration: _Illustration(
                              photo: c.photo,
                              actif: actif,
                              cartes: switch (i % _nombre) {
                                0 => _CartesEpargne(actif: actif),
                                1 => _CartesGroupes(actif: actif),
                                _ => _CartesOperations(actif: actif),
                              },
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                  SizedBox(height: compact ? 8 : 14),
                  _Points(page: _page, nombre: _nombre, minuteur: _minuteur, auto: _defilementAuto),
                  Padding(
                    padding: EdgeInsets.fromLTRB(24, compact ? 14 : 22, 24, compact ? 14 : 26),
                    child: _BoutonFleche('Commencer', onPressed: widget.onCommencer),
                  ),
                ],
              );
            },
          ),
        ),
      ],
    ),
  );
}

/// Fait apparaître [child] (fondu et glissement) quand sa page devient visible ; [retard] étage
/// les éléments les uns après les autres.
class _Apparition extends StatelessWidget {
  final bool actif;
  final int retard;
  final Offset depuis;
  final Widget child;
  const _Apparition({required this.actif, required this.child, this.retard = 0, this.depuis = const Offset(0, 0.25)});

  @override
  Widget build(BuildContext context) {
    final duree = Duration(milliseconds: 420 + retard);
    final courbe = Interval(retard / (420 + retard), 1, curve: Curves.easeOutCubic);
    return AnimatedSlide(
      offset: actif ? Offset.zero : depuis,
      duration: duree,
      curve: courbe,
      child: AnimatedOpacity(opacity: actif ? 1 : 0, duration: duree, curve: courbe, child: child),
    );
  }
}

class _Page extends StatelessWidget {
  final String titre;
  final String motCle;
  final String texte;
  final bool compact;
  final bool actif;
  final Widget illustration;
  const _Page({
    required this.titre,
    required this.motCle,
    required this.texte,
    required this.compact,
    required this.actif,
    required this.illustration,
  });

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 24),
    // L'illustration et le texte forment un bloc centré : pas de grand vide entre les deux.
    child: Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        SizedBox(height: compact ? 8 : 16),
        // L'illustration prend au plus la place qui reste ; elle se réduit sur un petit écran.
        Flexible(child: FittedBox(child: illustration)),
        SizedBox(height: compact ? 10 : 18),
        _Apparition(
          actif: actif,
          retard: 150,
          child: Text.rich(
            TextSpan(
              children: [
                TextSpan(text: titre),
                TextSpan(
                  text: motCle,
                  style: const TextStyle(color: Marque.vertTexte),
                ),
              ],
            ),
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: compact ? 22 : 27,
              fontWeight: FontWeight.w800,
              color: Marque.bleuTitre,
              height: 1.15,
              letterSpacing: -0.3,
            ),
          ),
        ),
        SizedBox(height: compact ? 6 : 10),
        _Apparition(
          actif: actif,
          retard: 280,
          child: Text(
            texte,
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: compact ? 14 : 15.5, color: Marque.texte, height: 1.4),
          ),
        ),
      ],
    ),
  );
}

/// Les points de pagination ; celui de la page affichée se remplit jusqu'au passage à la suivante.
class _Points extends StatelessWidget {
  final int page;
  final int nombre;
  final AnimationController minuteur;
  final bool auto;
  const _Points({required this.page, required this.nombre, required this.minuteur, required this.auto});
  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Page ${page + 1} sur $nombre',
    child: ExcludeSemantics(
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < nombre; i++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 300),
              curve: Curves.easeOutCubic,
              margin: const EdgeInsets.symmetric(horizontal: 4),
              width: i == page ? 34 : 9,
              height: 9,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: i == page ? Marque.bleu.withValues(alpha: 0.2) : const Color(0xFFD9DEE8),
                borderRadius: BorderRadius.circular(5),
              ),
              child: i == page
                  ? AnimatedBuilder(
                      animation: minuteur,
                      builder: (_, _) => FractionallySizedBox(
                        alignment: Alignment.centerLeft,
                        widthFactor: auto ? minuteur.value : 1,
                        child: const ColoredBox(color: Marque.bleu),
                      ),
                    )
                  : null,
            ),
        ],
      ),
    ),
  );
}

class _BoutonFleche extends StatelessWidget {
  final String libelle;
  final VoidCallback onPressed;
  const _BoutonFleche(this.libelle, {required this.onPressed});
  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    height: 56,
    child: FilledButton(
      onPressed: onPressed,
      style: FilledButton.styleFrom(
        backgroundColor: Marque.bleu,
        foregroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Text(libelle, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const Align(alignment: Alignment.centerRight, child: Icon(AppIcones.continuer, size: 26)),
        ],
      ),
    ),
  );
}

/// Les cartes d'une page arrivent de la droite, l'une après l'autre.
class _Cascade extends StatelessWidget {
  final bool actif;
  final List<Widget> cartes;
  const _Cascade({required this.actif, required this.cartes});
  @override
  Widget build(BuildContext context) => Column(
    children: [
      for (final (i, c) in cartes.indexed)
        _Apparition(actif: actif, retard: 120 + i * 130, depuis: const Offset(0.35, 0), child: c),
    ],
  );
}

// ---------- Illustrations : une photo à gauche, des cartes d'exemple à droite ----------

/// Dessinée sur une surface fixe de 360 × 330, puis mise à l'échelle de l'écran.
/// Les montants et les noms sont des exemples : le lecteur d'écran les ignore.
class _Illustration extends StatelessWidget {
  final String photo;
  final Widget cartes;
  final bool actif;
  const _Illustration({required this.photo, required this.actif, required this.cartes});

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      width: 360,
      height: 330,
      child: Stack(
        children: [
          Positioned(
            left: 0,
            top: 0,
            bottom: 0,
            width: 220,
            // Le fondu vers le blanc (bords droit et bas) est intégré à l'image.
            // La photo avance doucement pendant que la page est affichée.
            child: ClipRRect(
              borderRadius: BorderRadius.circular(26),
              child: AnimatedScale(
                scale: actif ? 1.06 : 1,
                duration: Duration(milliseconds: actif ? 5000 : 300),
                curve: Curves.easeOut,
                alignment: Alignment.topCenter,
                child: Image.asset('assets/marque/photo_$photo.webp', fit: BoxFit.cover, alignment: Alignment.topCenter),
              ),
            ),
          ),
          Positioned(right: 0, top: 14, width: 178, child: cartes),
        ],
      ),
    ),
  );
}

class _Carte extends StatelessWidget {
  final Widget child;
  final Color fond;
  const _Carte({required this.child, this.fond = Colors.white});
  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(bottom: 8),
    padding: const EdgeInsets.fromLTRB(10, 9, 10, 9),
    decoration: BoxDecoration(
      color: fond,
      borderRadius: BorderRadius.circular(14),
      boxShadow: const [BoxShadow(color: Color(0x1A0B2F9F), blurRadius: 14, offset: Offset(0, 4))],
    ),
    child: child,
  );
}

class _Pastille extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  const _Pastille(this.icone, {this.couleur = Marque.bleu});
  @override
  Widget build(BuildContext context) => Container(
    width: 30,
    height: 30,
    decoration: BoxDecoration(color: couleur.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(9)),
    child: Icon(icone, size: 18, color: couleur),
  );
}

class _Badge extends StatelessWidget {
  final String texte;
  final Color couleur;
  const _Badge(this.texte, {this.couleur = Marque.vertTexte});
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    decoration: BoxDecoration(color: couleur.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(8)),
    child: Text(
      texte,
      style: TextStyle(fontSize: 9, fontWeight: FontWeight.w700, color: couleur),
    ),
  );
}

class _Barre extends StatelessWidget {
  final double part;
  const _Barre(this.part);
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(4),
    child: LinearProgressIndicator(value: part, minHeight: 5, color: Marque.vert, backgroundColor: const Color(0xFFE6E9F0)),
  );
}

const _gras = TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF17243A));
const _petit = TextStyle(fontSize: 8.5, color: Marque.texte);

class _CarteObjectif extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String montant;
  final String objectif;
  final double part;
  const _CarteObjectif(this.icone, this.titre, this.montant, this.objectif, this.part);
  @override
  Widget build(BuildContext context) => _Carte(
    child: Column(
      children: [
        Row(
          children: [
            _Pastille(icone, couleur: part >= 0.6 ? Marque.vertTexte : Marque.bleu),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Text(titre, style: _gras)),
                      _Badge('${(part * 100).round()} %'),
                    ],
                  ),
                  Text(montant, style: _gras.copyWith(fontSize: 10), maxLines: 1, softWrap: false),
                  Text('sur $objectif', style: _petit, maxLines: 1, softWrap: false),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        _Barre(part),
      ],
    ),
  );
}

class _CartesEpargne extends StatelessWidget {
  final bool actif;
  const _CartesEpargne({required this.actif});
  @override
  Widget build(BuildContext context) => _Cascade(
    actif: actif,
    cartes: const [
      _CarteObjectif(AppIcones.accueil, 'Maison', '7 500 000 FCFA', '15 000 000 FCFA', 0.5),
      _CarteObjectif(AppIcones.etudes, 'Études', '1 200 000 FCFA', '2 000 000 FCFA', 0.6),
      _CarteObjectif(AppIcones.voyage, 'Voyage', '750 000 FCFA', '1 500 000 FCFA', 0.5),
    ],
  );
}

class _CartesGroupes extends StatelessWidget {
  final bool actif;
  const _CartesGroupes({required this.actif});
  @override
  Widget build(BuildContext context) => _Cascade(
    actif: actif,
    cartes: [
      const _Carte(
        child: Row(
          children: [
            _Pastille(AppIcones.tontine),
            SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Tontine Quartier', style: _gras),
                  Text('20 membres', style: _petit),
                ],
              ),
            ),
            _Badge('Active'),
          ],
        ),
      ),
      const _Carte(
        child: Column(
          children: [
            Row(
              children: [
                _Pastille(AppIcones.coffre, couleur: Marque.vertTexte),
                SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Cotisations du tour', style: _gras),
                      Text('750 000 FCFA', style: _gras),
                      Text('sur 1 000 000 FCFA', style: _petit),
                    ],
                  ),
                ),
                _Badge('75 %'),
              ],
            ),
            SizedBox(height: 6),
            _Barre(0.75),
          ],
        ),
      ),
      const _Carte(
        child: Row(
          children: [
            _Pastille(AppIcones.calendrier),
            SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Prochain tour', style: _gras),
                  Text('15 mars', style: _petit),
                  SizedBox(height: 3),
                  _Badge('Dans 5 jours', couleur: Marque.bleu),
                ],
              ),
            ),
          ],
        ),
      ),
      _Carte(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Row(
              children: [
                Icon(AppIcones.succes, size: 16, color: Marque.vertTexte),
                SizedBox(width: 6),
                Flexible(
                  child: Text('Contributions reçues', style: _gras, overflow: TextOverflow.ellipsis),
                ),
              ],
            ),
            for (final (nom, montant) in const [('Amina K.', '50 000'), ('Moussa D.', '50 000')])
              Padding(
                padding: const EdgeInsets.only(top: 5),
                child: Row(
                  children: [
                    const Icon(AppIcones.profil, size: 13, color: Marque.texte),
                    const SizedBox(width: 4),
                    Expanded(child: Text(nom, style: _petit.copyWith(fontSize: 9.5))),
                    Flexible(
                      child: Text(
                        '$montant FCFA',
                        style: _gras.copyWith(fontSize: 9, color: Marque.vertTexte),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 3),
                    const Icon(AppIcones.succesPlein, size: 11, color: Marque.vertTexte),
                  ],
                ),
              ),
          ],
        ),
      ),
    ],
  );
}

class _CartesOperations extends StatelessWidget {
  final bool actif;
  const _CartesOperations({required this.actif});

  Widget _operation(IconData icone, String titre, Color couleur) => Expanded(
    child: _Carte(
      child: Column(
        children: [
          Icon(icone, size: 24, color: couleur),
          const SizedBox(height: 4),
          Text(titre, style: _gras.copyWith(fontSize: 12)),
          const Text('MTN ou Airtel', style: _petit),
          const SizedBox(height: 5),
          Container(
            height: 3,
            decoration: BoxDecoration(color: Marque.vert.withValues(alpha: 0.35), borderRadius: BorderRadius.circular(2)),
          ),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) => _Cascade(
    actif: actif,
    cartes: [
      Row(
        children: [
          _operation(AppIcones.ajouterArgent, 'Dépôt', Marque.bleu),
          const SizedBox(width: 8),
          _operation(AppIcones.sortie, 'Retrait', Marque.vertTexte),
        ],
      ),
      _Carte(
        child: Row(
          children: [
            const Icon(AppIcones.cadenas, size: 26, color: Marque.bleu),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Code PIN', style: _gras),
                  const SizedBox(height: 4),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    decoration: BoxDecoration(color: const Color(0xFFEEF1F7), borderRadius: BorderRadius.circular(8)),
                    child: const Text('•  •  •  •', textAlign: TextAlign.center, style: _gras),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      const _Carte(
        fond: Color(0xFFF1FAF0),
        child: Row(
          children: [
            CircleAvatar(
              radius: 15,
              backgroundColor: Color(0x222BB30B),
              child: Icon(AppIcones.coche, size: 18, color: Marque.vertTexte),
            ),
            SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Validation', style: _gras),
                  Text('Opération sécurisée', style: _petit),
                ],
              ),
            ),
          ],
        ),
      ),
    ],
  );
}
