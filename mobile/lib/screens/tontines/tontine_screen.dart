import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/pin_dialog.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

enum _Status { paid, toReceive, late, pending }

class TontineScreen extends StatefulWidget {
  const TontineScreen({super.key});

  @override
  State<TontineScreen> createState() => _TontineScreenState();
}

class _TontineScreenState extends State<TontineScreen> {
  static const _previewCount = 5;
  bool _showAll = false;
  bool _busy = false;
  String? _selectedId;
  late final Stream<List<Tontine>> _stream = Repo.instance.watchTontines();

  /// Statut d'un membre pour le tour en cours.
  _Status _statusOf(Tontine t, TontineMember m) {
    if (t.hasPaid(m.uid)) return _Status.paid;
    if (m.order == t.currentTurn) return _Status.toReceive;
    if (t.isLate) return _Status.late;
    return _Status.pending;
  }

  String _detailOf(Tontine t, TontineMember m) {
    if (m.order < t.currentTurn) return 'Tour ${m.order} · déjà reçu';
    if (m.order == t.currentTurn) {
      return 'Tour ${m.order} · ${t.nextDate == null ? 'en cours' : dayMonth(t.nextDate!)}';
    }
    return 'Tour ${m.order}';
  }

  ({String label, Color color, Color bg}) _style(_Status s) => switch (s) {
        _Status.paid => (label: 'Payé', color: AppColors.green, bg: AppColors.greenSoft),
        _Status.toReceive => (label: 'À recevoir', color: AppColors.blue, bg: AppColors.blueSoft),
        _Status.late => (label: 'En retard', color: AppColors.red, bg: AppColors.redSoft),
        _Status.pending => (label: 'En attente', color: AppColors.orange, bg: AppColors.orangeSoft),
      };

  Future<void> _pay(AppUser user, Tontine t) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Confirmer le paiement'),
        content: Text('Payer votre cotisation de ${fcfa(t.contribution)} FCFA pour le tour '
          '${t.currentTurn} de « ${t.name} » ? Le montant est prélevé sur votre solde disponible '
          '(${fcfa(user.balance)} FCFA).'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Annuler')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.green),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Payer'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    if (!await verifyPin(context, user) || !mounted) return;
    setState(() => _busy = true);
    try {
      await Repo.instance.payTontine(t);
      if (mounted) {
        showSnack(context, 'Cotisation de ${fcfa(t.contribution)} FCFA payée.',
          color: AppColors.green);
      }
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _invite(Tontine t) async {
    await Clipboard.setData(ClipboardData(text: t.id));
    if (!mounted) return;
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Inviter un membre'),
        content: Column(mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Partagez ce code. Le membre le saisit dans « Rejoindre une tontine ». '
            '(${t.members.length}/${t.size} membres)'),
          const SizedBox(height: 14),
          SelectableText(t.id, style: const TextStyle(
            fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.navy,
          )),
          const SizedBox(height: 6),
          const Text('Code copié dans le presse-papiers.',
            style: TextStyle(color: AppColors.green)),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Fermer')),
        ],
      ),
    );
  }

  Future<void> _create() async {
    final id = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => const _CreateTontineSheet(),
    );
    if (id != null && mounted) {
      setState(() => _selectedId = id);
      showSnack(context, 'Tontine créée. Invitez les membres avec le code.',
        color: AppColors.green);
    }
  }

  Future<void> _join() async {
    final code = await askCode(context, 'Rejoindre une tontine', 'Code d’invitation');
    if (code == null || !mounted) return;
    try {
      await Repo.instance.joinTontine(code, shortName(Session.userOf(context).fullName));
      if (!mounted) return;
      setState(() => _selectedId = code.trim());
      showSnack(context, 'Vous avez rejoint la tontine.', color: AppColors.green);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = Session.userOf(context);
    return StreamView<List<Tontine>>(
      stream: _stream,
      loading: const Scaffold(body: LoadingView()),
      builder: (context, tontines) {
        Tontine? t;
        for (final x in tontines) {
          if (x.id == _selectedId) t = x;
        }
        t ??= tontines.isEmpty ? null : tontines.first;
        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(children: [
              ScreenHeader(
                title: t?.name ?? 'Tontines',
                actions: [
                  if (t != null)
                    IconButton(
                      tooltip: 'Inviter un membre',
                      onPressed: () => _invite(t!),
                      icon: const Icon(Icons.person_add_alt_outlined,
                        color: AppColors.navy, size: 28),
                    ),
                  PopupMenuButton<String>(
                    icon: const Icon(Icons.add_circle_outline_rounded,
                      color: AppColors.navy, size: 28),
                    onSelected: (v) => v == 'create' ? _create() : _join(),
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: 'create', child: Text('Créer une tontine')),
                      PopupMenuItem(value: 'join', child: Text('Rejoindre avec un code')),
                    ],
                  ),
                ],
              ),
              Expanded(child: t == null ? _empty() : _details(user, t, tontines)),
            ]),
          ),
        );
      },
    );
  }

  Widget _empty() => ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          appCard(const EmptyState(
            icon: Icons.people_outline_rounded,
            title: 'Aucune tontine',
            message: 'Créez une tontine avec vos proches ou rejoignez-en une avec un code '
              'd’invitation.',
          )),
          const SizedBox(height: 18),
          PrimaryButton(label: 'Créer une tontine', onPressed: _create),
          const SizedBox(height: 12),
          SizedBox(
            height: 66,
            child: OutlinedButton(
              onPressed: _join,
              style: OutlinedButton.styleFrom(
                backgroundColor: Colors.white,
                foregroundColor: AppColors.green,
                side: const BorderSide(color: AppColors.green, width: 1.5),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
              ),
              child: const Text('Rejoindre avec un code', style: TextStyle(
                fontSize: 18, fontWeight: FontWeight.w700,
              )),
            ),
          ),
        ],
      );

  Widget _details(AppUser user, Tontine t, List<Tontine> all) {
    final paid = t.paidThisTurn.length;
    final iPaid = t.hasPaid(user.uid);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
      children: [
        if (all.length > 1) ...[
          SizedBox(
            height: 44,
            child: ListView(scrollDirection: Axis.horizontal, children: [
              for (final x in all)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(x.name),
                    selected: x.id == t.id,
                    selectedColor: AppColors.greenSoft,
                    onSelected: (_) => setState(() {
                      _selectedId = x.id;
                      _showAll = false;
                    }),
                  ),
                ),
            ]),
          ),
          const SizedBox(height: 14),
        ],
        _cycleCard(t),
        const SizedBox(height: 16),
        Row(children: [
          _stat('$paid/${t.members.length}', 'ont payé', AppColors.green),
          const SizedBox(width: 12),
          _stat(fcfa(t.pot), 'par tour (FCFA)', AppColors.blue),
          const SizedBox(width: 12),
          _stat('${t.lateCount}', 'en retard', AppColors.red),
        ]),
        const SizedBox(height: 16),
        _membersCard(user, t),
        const SizedBox(height: 22),
        PrimaryButton(
          label: iPaid
              ? 'Cotisation du tour ${t.currentTurn} payée'
              : 'Payer ma cotisation · ${fcfa(t.contribution)} FCFA',
          busy: _busy,
          onPressed: iPaid ? null : () => _pay(user, t),
        ),
        const SizedBox(height: 14),
        Text(
          'Commission de ${t.commission} % prélevée sur chaque tour versé · '
          'règlement accepté par tous les membres',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 14, color: AppColors.muted, height: 1.5),
        ),
      ],
    );
  }

  // ---------- Carte du cycle (dégradé bleu) ----------
  Widget _cycleCard(Tontine t) {
    final beneficiary = t.beneficiary;
    final white70 = Colors.white.withValues(alpha: .85);
    return Container(
      padding: const EdgeInsets.fromLTRB(26, 24, 26, 24),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [AppColors.blue, AppColors.navy],
        ),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: Text('Cycle ${t.cycle} · ${t.frequencyLabel} · ${t.members.length}/${t.size} membres',
              style: TextStyle(color: white70, fontSize: 15)),
          ),
          Text('Tour ${t.currentTurn} / ${t.size}', style: TextStyle(color: white70, fontSize: 15)),
        ]),
        const SizedBox(height: 12),
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Text('${fcfa(t.pot)} FCFA', style: const TextStyle(
            color: Colors.white, fontSize: 34, fontWeight: FontWeight.w800,
          )),
        ),
        const SizedBox(height: 6),
        Text('par tour · cotisation de ${fcfa(t.contribution)} FCFA',
          style: TextStyle(color: white70, fontSize: 15)),
        const SizedBox(height: 22),
        ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: LinearProgressIndicator(
            value: t.size == 0 ? 0 : (t.currentTurn / t.size).clamp(0, 1).toDouble(),
            minHeight: 8,
            color: Colors.white,
            backgroundColor: Colors.white.withValues(alpha: .3),
          ),
        ),
        const SizedBox(height: 16),
        Row(children: [
          Expanded(
            child: Text.rich(TextSpan(children: [
              const TextSpan(text: 'Bénéficiaire du tour : '),
              TextSpan(text: beneficiary?.name ?? 'en attente de membres',
                style: const TextStyle(fontWeight: FontWeight.w800)),
            ]), style: const TextStyle(color: Colors.white, fontSize: 15)),
          ),
          if (t.nextDate != null)
            Text(dayMonth(t.nextDate!), style: const TextStyle(color: Colors.white, fontSize: 15)),
        ]),
      ]),
    );
  }

  // ---------- Statistiques ----------
  Widget _stat(String value, String label, Color color) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 6),
          decoration: BoxDecoration(
            color: Colors.white, borderRadius: BorderRadius.circular(20),
          ),
          child: Column(children: [
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(value, style: TextStyle(
                color: color, fontSize: 22, fontWeight: FontWeight.w800,
              )),
            ),
            const SizedBox(height: 4),
            Text(label, textAlign: TextAlign.center, maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: AppColors.muted, fontSize: 14)),
          ]),
        ),
      );

  // ---------- Membres et ordre de passage ----------
  Widget _membersCard(AppUser user, Tontine t) {
    final members = t.members;
    final visible = _showAll ? members : members.take(_previewCount).toList();
    return Container(
      padding: const EdgeInsets.fromLTRB(24, 22, 24, 6),
      decoration: BoxDecoration(
        color: Colors.white, borderRadius: BorderRadius.circular(22),
      ),
      child: Column(children: [
        Row(children: [
          const Expanded(
            child: Text('Membres et ordre de passage', style: TextStyle(
              fontSize: 18, fontWeight: FontWeight.w700, color: AppColors.navy,
            )),
          ),
          if (members.length > _previewCount) GestureDetector(
            onTap: () => setState(() => _showAll = !_showAll),
            child: Text(_showAll ? 'Réduire' : 'Tout voir', style: const TextStyle(
              fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.navy,
            )),
          ),
        ]),
        const SizedBox(height: 6),
        for (var i = 0; i < visible.length; i++)
          _memberRow(user, t, visible[i], showDivider: i < visible.length - 1),
      ]),
    );
  }

  Widget _memberRow(AppUser user, Tontine t, TontineMember m, {required bool showDivider}) {
    final s = _style(_statusOf(t, m));
    final name = m.uid == user.uid ? '${m.name} (vous)' : m.name;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 14),
      decoration: BoxDecoration(
        border: showDivider
            ? const Border(bottom: BorderSide(color: AppColors.line))
            : null,
      ),
      child: Row(children: [
        CircleAvatar(
          radius: 27,
          backgroundColor: s.bg,
          child: Text(initials(m.name), style: TextStyle(
            color: s.color, fontSize: 16, fontWeight: FontWeight.w700,
          )),
        ),
        const SizedBox(width: 16),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: const TextStyle(
              fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
            )),
            const SizedBox(height: 2),
            Text(_detailOf(t, m), style: const TextStyle(fontSize: 14, color: AppColors.muted)),
          ]),
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          decoration: BoxDecoration(color: s.bg, borderRadius: BorderRadius.circular(20)),
          child: Text(s.label, style: TextStyle(
            color: s.color, fontSize: 14, fontWeight: FontWeight.w700,
          )),
        ),
      ]),
    );
  }
}

// ---------- Création d'une tontine ----------
class _CreateTontineSheet extends StatefulWidget {
  const _CreateTontineSheet();
  @override
  State<_CreateTontineSheet> createState() => _CreateTontineSheetState();
}

class _CreateTontineSheetState extends State<_CreateTontineSheet> {
  final _name = TextEditingController();
  final _amount = TextEditingController();
  final _size = TextEditingController(text: '8');
  final _date = TextEditingController();
  String _frequency = 'monthly';
  DateTime? _firstDate;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_name, _amount, _size, _date]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _firstDate ?? now.add(const Duration(days: 7)),
      firstDate: now,
      lastDate: DateTime(now.year + 2),
      helpText: 'Première échéance',
      cancelText: 'Annuler',
      confirmText: 'Valider',
    );
    if (picked == null) return;
    setState(() {
      _firstDate = picked;
      _date.text = dateShort(picked);
    });
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    final amount = parseAmount(_amount.text);
    final size = int.tryParse(_size.text) ?? 0;
    if (name.isEmpty || amount <= 0 || size < 2 || _firstDate == null) {
      showSnack(context, 'Renseignez le nom, la cotisation, au moins 2 membres et la date.');
      return;
    }
    setState(() => _busy = true);
    try {
      final id = await Repo.instance.createTontine(
        name: name,
        contribution: amount,
        frequency: _frequency,
        size: size,
        firstDate: _firstDate!,
        memberName: shortName(Session.userOf(context).fullName),
        commission: Session.configOf(context).tontineCommission,
      );
      if (mounted) Navigator.pop(context, id);
    } catch (e) {
      if (mounted) {
        showSnack(context, errorMessage(e), color: AppColors.red);
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.of(context).viewInsets.bottom),
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Nouvelle tontine', style: TextStyle(
              fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.navy,
            )),
            const SizedBox(height: 18),
            formLabel('Nom'),
            FormInput(_name, 'Ex. Tontine Famille'),
            const SizedBox(height: 14),
            Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                formLabel('Cotisation (FCFA)'),
                FormInput(_amount, '25 000',
                  type: TextInputType.number, formatters: [AmountInputFormatter()]),
              ])),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                formLabel('Nombre de membres'),
                FormInput(_size, '8',
                  type: TextInputType.number,
                  maxLength: 2,
                  formatters: [FilteringTextInputFormatter.digitsOnly]),
              ])),
            ]),
            const SizedBox(height: 14),
            formLabel('Fréquence'),
            ChoiceRow(
              options: const ['monthly', 'weekly'],
              value: _frequency,
              labelOf: (o) => o == 'weekly' ? 'Hebdomadaire' : 'Mensuelle',
              onChanged: (o) => setState(() => _frequency = o),
            ),
            const SizedBox(height: 14),
            formLabel('Première échéance'),
            FormInput(_date, 'JJ/MM/AAAA', readOnly: true, onTap: _pickDate),
            const SizedBox(height: 22),
            PrimaryButton(label: 'Créer la tontine', height: 62, busy: _busy, onPressed: _submit),
          ]),
        ),
      );
}
