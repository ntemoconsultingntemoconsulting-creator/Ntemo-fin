import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'coffre_carte.dart';
import 'montant_coffre_screen.dart';
import 'partage_coffre.dart';
import 'versement_programme_screen.dart';
import '../../core/app_icones.dart';

/// Un coffre : montant, objectif, blocage, déblocage en cours ; ajouter, retirer, clôturer.
class CoffreScreen extends StatefulWidget {
  /// Remplace le serveur dans les tests.
  @visibleForTesting
  static ClientService? serviceDeTest;
  final String coffreId;
  /// Vient d'être créé : on le dit, et on propose d'y mettre de l'argent.
  final bool nouveau;
  const CoffreScreen({super.key, required this.coffreId, this.nouveau = false});
  @override
  State<CoffreScreen> createState() => _CoffreScreenState();
}

class _CoffreScreenState extends State<CoffreScreen> {
  ClientService get _service => CoffreScreen.serviceDeTest ?? ClientService.instance;
  bool _occupe = false;
  String? _erreur;

  void _ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  Future<void> _agir(Future<void> Function() action, {bool fermer = false}) async {
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      await action();
      await argent.rafraichir();
      if (fermer) nav.pop();
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<bool> _confirmer(String titre, String texte, String action) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(titre),
          content: Text(texte),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Non')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(action)),
          ],
        ),
      ) ==
      true;

  void _annoncer(String texte) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(texte)));

  /// Avant d'ouvrir le partage : ce que cela veut dire, en quatre lignes.
  Future<bool> _confirmerPartage(int max) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('Partager ce coffre ?'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Vous recevrez un code à donner à vos proches, clients de votre établissement ($max personnes au plus).'),
              vGap(AppSpace.s),
              const ReglesPartage(),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Pas maintenant')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Partager')),
          ],
        ),
      ) ==
      true;

  /// Coffre partagé d'un proche : y verser, voir ce que j'ai versé, le quitter.
  Widget _participant(CoffreClient k) => AppScrollPage(
        title: k.nom,
        onRefresh: ArgentPortee.of(context).rafraichir,
        bottom: Column(mainAxisSize: MainAxisSize.min, children: [
          appErreur(_erreur),
          appButton('Verser dans ce coffre', onPressed: _occupe ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: true))),
        ]),
        children: [
          if (widget.nouveau) ...[
            Apparition(
              child: _Encart(
                icone: AppIcones.succesPlein,
                couleur: vertReussite,
                child: Text('Vous participez au coffre ${deNom(k.proprietaire ?? 'votre proche')} : versez-y depuis votre épargne quand vous voulez.',
                    style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              ),
            ),
            vGap(AppSpace.m),
          ],
          Apparition(child: EnTeteCoffre(coffre: k)),
          vGap(AppSpace.l),
          Apparition(rang: 1, child: _Avancement(coffre: k)),
          vGap(AppSpace.m),
          Apparition(rang: 2, child: EncadreParticipant(coffre: k)),
          sectionTitle('Versement programmé'),
          _Versement(
            coffre: k,
            occupe: _occupe,
            onProgrammer: () => _ouvrir(VersementProgrammeScreen(coffreId: k.id)),
            onArreter: () async {
              if (await _confirmer('Arrêter le versement programmé ?', 'Plus rien ne partira automatiquement vers ce coffre. Ce que vous y avez versé y reste.', 'Arrêter')) {
                await _agir(() => _service.arreterVersement(k.id));
              }
            },
          ),
          vGap(12),
          Center(
            child: TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
              onPressed: _occupe
                  ? null
                  : () async {
                      final programme = k.versement != null ? ' Votre versement programmé sera arrêté.' : '';
                      if (await _confirmer('Quitter « ${k.nom} » ?', 'Vous ne pourrez plus y verser. Ce que vous avez versé reste dans le coffre.$programme', 'Quitter')) {
                        await _agir(() => _service.quitterCoffre(k.id), fermer: true);
                      }
                    },
              icon: const Icon(AppIcones.sortie, size: 18),
              label: const Text('Quitter ce coffre'),
            ),
          ),
        ],
      );

  @override
  Widget build(BuildContext context) {
    final compte = ArgentPortee.of(context).compte;
    final k = compte?.coffre(widget.coffreId);
    if (k == null) {
      return AppPage(
        title: context.tr('Coffre', "Vault"),
        child: EmptyState(icon: AppIcones.cadenas, title: 'Coffre introuvable', message: 'Il a peut-être été clôturé.'),
      );
    }
    if (k.estParticipant) return _participant(k);
    final max = compte?.conditionsCoffres?.participantsMax ?? 10;
    final d = k.demande;
    final vide = k.solde == 0;
    final conseil = k.objectif == null || k.dateCible == null || d != null
        ? null
        : epargneMensuelleConseillee(k.objectif! - k.solde, k.dateCible!, DateTime.now());
    return AppScrollPage(
      title: k.nom,
      onRefresh: ArgentPortee.of(context).rafraichir,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        Row(children: [
        Expanded(
          child: appButtonContour(
            context.tr('Retirer', "Withdraw"),
            icone: AppIcones.depot,
            onPressed: _occupe || vide || d != null ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: false)),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(child: appButton('Ajouter', onPressed: _occupe ? null : () => _ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: true)))),
        ]),
      ]),
      children: [
        if (widget.nouveau && vide) ...[
          Apparition(
            child: _Encart(
              icone: AppIcones.succesPlein,
              couleur: vertReussite,
              child: const Text('Coffre créé. Ajoutez-y de l’argent depuis votre épargne.', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
            ),
          ),
          vGap(AppSpace.m),
        ],
        Apparition(child: EnTeteCoffre(coffre: k)),
        vGap(AppSpace.l),
        Apparition(rang: 1, child: _Avancement(coffre: k)),
        if (conseil != null) ...[
          vGap(AppSpace.m),
          Apparition(
            rang: 2,
            child: _Encart(
              icone: AppIcones.conseil,
              couleur: Theme.of(context).colorScheme.primary,
              child: Text.rich(
                TextSpan(style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurface, height: 1.4), children: [
                  TextSpan(text: 'Pour atteindre votre objectif d’ici le ${jourLisible(k.dateCible!)}, mettez de côté environ '),
                  TextSpan(text: '${fcfa(conseil)} par mois', style: TextStyle(fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary)),
                  const TextSpan(text: '.'),
                ]),
              ),
            ),
          ),
        ],
        if (d != null) ...[
          sectionTitle('Déblocage anticipé en cours'),
          Container(
            padding: const EdgeInsets.all(AppSpace.l),
            decoration: BoxDecoration(
              color: const Color(0xFFE0782B).withValues(alpha: .08),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFFE0782B).withValues(alpha: .2)),
            ),
            child: Column(children: [
              Row(children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(color: Theme.of(context).colorScheme.surface, shape: BoxShape.circle),
                  child: const Icon(AppIcones.horloge, color: Color(0xFFE0782B), size: 21),
                ),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(_dansCombien(d.disponibleLe), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface)),
                    Text(
                      'Disponible le ${jourLisible(d.disponibleLe)} à ${d.disponibleLe.hour.toString().padLeft(2, '0')}:${d.disponibleLe.minute.toString().padLeft(2, '0')}',
                      style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant),
                    ),
                  ]),
                ),
              ]),
              vGap(AppSpace.m),
              infoRow('Montant retiré du coffre', fcfa(d.montant)),
              infoRow('Frais', d.frais == 0 ? 'Aucun' : fcfa(d.frais)),
              infoRow('Versé sur votre épargne', fcfa(d.net)),
              vGap(6),
              Text('L’argent reste dans le coffre jusqu’à cette date. Vous pouvez encore changer d’avis : l’annulation est gratuite.',
                  style: TextStyle(fontSize: 11.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: _occupe
                      ? null
                      : () async {
                          if (await _confirmer('Annuler le déblocage ?', 'L’argent reste dans le coffre, sans frais.', 'Annuler le déblocage')) {
                            await _agir(() => _service.annulerDeblocage(k.id));
                          }
                        },
                  child: const Text('Annuler le déblocage'),
                ),
              ),
            ]),
          ),
        ],
        sectionTitle('Versement programmé'),
        _Versement(
          coffre: k,
          occupe: _occupe,
          onProgrammer: () => _ouvrir(VersementProgrammeScreen(coffreId: k.id)),
          onArreter: () async {
            if (await _confirmer('Arrêter le versement programmé ?', 'Plus rien ne partira automatiquement vers ce coffre. L’argent déjà versé y reste.', 'Arrêter')) {
              await _agir(() => _service.arreterVersement(k.id));
            }
          },
        ),
        if (k.remunere) ...[
          sectionTitle('Rémunération'),
          SectionRemuneration(coffre: k),
        ],
        sectionTitle('Coffre partagé'),
        SectionPartage(
          coffre: k,
          occupe: _occupe,
          participantsMax: max,
          onAnnonce: _annoncer,
          onPartager: () async {
            if (await _confirmerPartage(max)) await _agir(() => _service.partagerCoffre(k.id));
          },
          onNouveauCode: () async {
            final rouvrir = k.partage?.code == null;
            if (rouvrir ||
                await _confirmer('Changer de code ?', 'L’ancien code ne marchera plus. Les participants actuels restent.', 'Nouveau code')) {
              await _agir(() => _service.partagerCoffre(k.id, renouveler: !rouvrir));
            }
          },
          onArreter: () async {
            if (await _confirmer('Arrêter le partage ?', 'Le code ne marchera plus et les participants seront retirés. Ce qu’ils ont versé reste dans le coffre.', 'Arrêter')) {
              await _agir(() => _service.arreterPartageCoffre(k.id));
            }
          },
          onRetirer: (x) async {
            if (await _confirmer('Retirer ${x.nom} ?', '${x.nom} ne pourra plus verser dans ce coffre. Ce qui a été versé y reste.', 'Retirer')) {
              await _agir(() => _service.retirerParticipantCoffre(k.id, x.uid));
            }
          },
        ),
        sectionTitle(context.tr('Détails', "Details")),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.xs),
          decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
          child: Column(children: [
            _Detail(icone: iconeCoffre(k.categorie), libelle: 'Catégorie', valeur: categoriesCoffre[k.categorie] ?? k.categorie),
            _Detail(icone: AppIcones.conseil, libelle: 'Objectif', valeur: k.objectif == null ? 'Aucun' : fcfa(k.objectif!)),
            if (k.objectif != null && !k.objectifAtteint) _Detail(icone: AppIcones.epargner, libelle: 'Reste à épargner', valeur: fcfa(k.objectif! - k.solde)),
            _Detail(icone: k.bloque ? AppIcones.cadenas : AppIcones.calendrier, libelle: k.bloque ? 'Bloqué jusqu’au' : 'Date visée', valeur: k.dateCible == null ? 'Aucune' : jourLisible(k.dateCible!)),
            _Detail(icone: k.libre ? AppIcones.debloque : AppIcones.horloge, libelle: context.tr('Retrait', "Withdrawal"), valeur: k.libre ? 'Libre, sans frais' : 'Déblocage anticipé (délai et frais)', dernier: !k.remunere),
            if (k.remunere) _Detail(icone: AppIcones.epargner, libelle: 'Rémunération', valeur: '${tauxLisible(k.taux)} par an', dernier: true),
          ]),
        ),
        vGap(12),
        if (vide && d == null)
          Center(
            child: TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
              onPressed: _occupe
                  ? null
                  : () async {
                      final partage = k.estPartage ? ' Ses participants en seront retirés.' : '';
                      if (await _confirmer('Clôturer « ${k.nom} » ?', 'Le coffre est vide. Il disparaîtra de votre liste.$partage', 'Clôturer')) {
                        await _agir(() => _service.cloturerCoffre(k.id), fermer: true);
                      }
                    },
              icon: const Icon(AppIcones.supprimer, size: 18),
              label: const Text('Clôturer ce coffre'),
            ),
          ),
      ],
    );
  }

  /// « Dans 3 jours », « Demain », « Aujourd’hui ».
  static String _dansCombien(DateTime d) {
    final n = DateTime.now();
    final ecart = DateTime(d.year, d.month, d.day).difference(DateTime(n.year, n.month, n.day)).inDays;
    return switch (ecart) {
      <= 0 => 'Disponible aujourd’hui',
      1 => 'Disponible demain',
      _ => 'Disponible dans $ecart jours',
    };
  }
}

/// Versement programmé de l'épargne vers le coffre [COF-02] : proposé, actif, ou suspendu.
class _Versement extends StatelessWidget {
  final CoffreClient coffre;
  final bool occupe;
  final VoidCallback onProgrammer;
  final VoidCallback onArreter;
  const _Versement({required this.coffre, required this.occupe, required this.onProgrammer, required this.onArreter});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final v = coffre.versement;
    if (v == null) {
      return Container(
        padding: const EdgeInsets.all(AppSpace.l),
        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            _Pastille(icone: AppIcones.automatique, couleur: palette.primary),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Text(
                'Épargnez sans y penser : une somme passe chaque semaine ou chaque mois de votre épargne à ce coffre.',
                style: TextStyle(fontSize: 13, color: palette.onSurface, height: 1.4),
              ),
            ),
          ]),
          vGap(AppSpace.m),
          appButtonContour('Programmer un versement', icone: AppIcones.ajouter, onPressed: occupe ? null : onProgrammer),
        ]),
      );
    }
    final suspendu = !v.actif;
    final couleur = suspendu ? const Color(0xFFE0782B) : vertReussite;
    final etat = suspendu
        ? 'Suspendu après ${v.echecsConsecutifs} échecs de suite : votre épargne ne suffisait pas ou votre compte ne le permettait pas.'
        : v.prochaineDate == null
            ? null
            : 'Prochain versement le ${jourLisible(v.prochaineDate!)}.';
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(
        color: couleur.withValues(alpha: .07),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: couleur.withValues(alpha: .22)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _Pastille(icone: suspendu ? AppIcones.attention : AppIcones.automatique, couleur: couleur),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${fcfa(v.montant)} · ${v.rythme.toLowerCase()}', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: palette.onSurface)),
              vGap(2),
              appPill(suspendu ? 'Suspendu' : 'Actif', color: couleur),
            ]),
          ),
        ]),
        if (etat != null) ...[
          vGap(AppSpace.m),
          Text(etat, style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant, height: 1.4)),
        ],
        if (!suspendu && v.dernierEchec) ...[
          vGap(6),
          Text(
            v.dernierResultat == 'SOLDE_INSUFFISANT'
                ? 'Le dernier versement n’a pas eu lieu : votre épargne ne suffisait pas.'
                : 'Le dernier versement n’a pas eu lieu : votre compte ne le permettait pas.',
            style: const TextStyle(fontSize: 12.5, color: Color(0xFFB4561A), fontWeight: FontWeight.w600, height: 1.4),
          ),
        ],
        vGap(AppSpace.s),
        Wrap(spacing: 4, children: [
          TextButton.icon(
            onPressed: occupe ? null : onProgrammer,
            icon: Icon(suspendu ? AppIcones.actualiser : AppIcones.modifier, size: 18),
            label: Text(suspendu ? 'Réactiver' : 'Modifier'),
          ),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: palette.error),
            onPressed: occupe ? null : onArreter,
            icon: const Icon(AppIcones.fermer, size: 18),
            label: const Text('Arrêter'),
          ),
        ]),
      ]),
    );
  }
}

class _Pastille extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  const _Pastille({required this.icone, required this.couleur});
  @override
  Widget build(BuildContext context) => Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(color: Theme.of(context).colorScheme.surface, shape: BoxShape.circle),
        child: Icon(icone, color: couleur, size: 20),
      );
}

/// Encart teinté : pastille ronde et texte (coffre créé, conseil d'épargne).
class _Encart extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  final Widget child;
  const _Encart({required this.icone, required this.couleur, required this.child});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(AppSpace.m),
        decoration: BoxDecoration(color: couleur.withValues(alpha: .08), borderRadius: BorderRadius.circular(18)),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: Theme.of(context).colorScheme.surface, shape: BoxShape.circle),
            child: Icon(icone, color: couleur, size: 19),
          ),
          const SizedBox(width: AppSpace.m),
          Expanded(child: child),
        ]),
      );
}

/// Où en est le coffre : vers l'objectif (barre à paliers, reste, échéance), sinon son échéance.
class _Avancement extends StatelessWidget {
  final CoffreClient coffre;
  const _Avancement({required this.coffre});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final palette = Theme.of(context).colorScheme;
    final couleur = k.objectifAtteint ? vertReussite : couleurCoffre(k.categorie);
    final n = DateTime.now();
    final jours = k.dateCible == null ? null : DateTime(k.dateCible!.year, k.dateCible!.month, k.dateCible!.day).difference(DateTime(n.year, n.month, n.day)).inDays;
    final echeance = jours == null
        ? 'Pas d’échéance'
        : jours < 0
            ? 'Échéance passée'
            : jours == 0
                ? 'Aujourd’hui'
                : jours < 60
                    ? 'Dans $jours jour${jours > 1 ? 's' : ''}'
                    : 'Dans ${(jours / 30).floor()} mois';
    Widget repere(String libelle, String valeur, IconData icone) => Expanded(
          child: Row(children: [
            Icon(icone, size: 16, color: palette.onSurfaceVariant),
            const SizedBox(width: 6),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(libelle, style: TextStyle(fontSize: 11, color: palette.onSurfaceVariant)),
                FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(valeur, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: palette.onSurface))),
              ]),
            ),
          ]),
        );
    final p = (k.progression ?? 0).clamp(0.0, 1.0);
    return Container(
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (k.objectif != null) ...[
          Row(children: [
            Expanded(
              child: Text(
                k.objectifAtteint ? 'Objectif atteint, bravo !' : 'Vers votre objectif',
                style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: palette.onSurface),
              ),
            ),
            const SizedBox(width: AppSpace.s),
            Flexible(child: Text('${fcfa(k.solde)} / ${fcfa(k.objectif!)}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: palette.onSurfaceVariant))),
          ]),
          vGap(AppSpace.m),
          // Barre avec ses paliers (25, 50, 75 %) : chaque palier franchi se colore.
          ExcludeSemantics(
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: p),
              duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.long,
              curve: Mouvement.pose,
              builder: (_, t, _) => LayoutBuilder(
                builder: (_, c) => SizedBox(
                  height: 16,
                  child: Stack(alignment: Alignment.centerLeft, children: [
                    Container(height: 8, decoration: BoxDecoration(color: palette.surfaceContainerHighest, borderRadius: BorderRadius.circular(4))),
                    Container(width: c.maxWidth * t, height: 8, decoration: BoxDecoration(color: couleur, borderRadius: BorderRadius.circular(4))),
                    for (final palier in const [.25, .5, .75])
                      Positioned(
                        left: c.maxWidth * palier - 8,
                        child: Container(
                          width: 16,
                          height: 16,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: t >= palier ? couleur : palette.surface,
                            border: Border.all(color: t >= palier ? palette.surface : palette.outlineVariant, width: 3),
                          ),
                        ),
                      ),
                  ]),
                ),
              ),
            ),
          ),
          vGap(AppSpace.l),
        ],
        Row(children: [
          if (k.objectif != null) ...[
            repere('Reste', k.objectifAtteint ? 'Rien' : fcfa(k.objectif! - k.solde), AppIcones.epargner),
            const SizedBox(width: AppSpace.m),
          ],
          repere(k.bloque ? 'Déblocage' : 'Échéance', echeance, AppIcones.calendrier),
          const SizedBox(width: AppSpace.m),
          repere('Retrait', k.libre ? 'Libre' : 'Bloqué', k.libre ? AppIcones.debloque : AppIcones.cadenas),
        ]),
      ]),
    );
  }
}

/// Ligne des détails : icône, libellé et valeur.
class _Detail extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final String valeur;
  final bool dernier;
  const _Detail({required this.icone, required this.libelle, required this.valeur, this.dernier = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(border: dernier ? null : Border(bottom: BorderSide(color: palette.outlineVariant.withValues(alpha: .6)))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icone, size: 18, color: palette.primary),
        const SizedBox(width: AppSpace.m),
        Expanded(flex: 5, child: Text(libelle, style: TextStyle(fontSize: 13.5, color: palette.onSurfaceVariant))),
        const SizedBox(width: AppSpace.m),
        Expanded(
          flex: 6,
          child: Text(valeur, textAlign: TextAlign.right, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: palette.onSurface)),
        ),
      ]),
    );
  }
}

/// En-tête du coffre : sa carte NTÊMO Fin en grand, état écrit en entier.
class EnTeteCoffre extends StatelessWidget {
  final CoffreClient coffre;
  const EnTeteCoffre({super.key, required this.coffre});

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    label: annonceCoffre(coffre),
    excludeSemantics: true,
    child: CarteCoffre(coffre: coffre, grand: true),
  );
}
