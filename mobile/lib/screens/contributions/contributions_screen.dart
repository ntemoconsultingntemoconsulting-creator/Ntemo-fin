import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

/// Onglet « Cotisations » : liste des collectes suivies, création et adhésion.
class ContributionsScreen extends StatefulWidget {
  const ContributionsScreen({super.key});

  @override
  State<ContributionsScreen> createState() => _ContributionsScreenState();
}

class _ContributionsScreenState extends State<ContributionsScreen> {
  late final Stream<List<Campaign>> _stream = Repo.instance.watchCampaigns();

  void _open(String id) => Navigator.push(context,
    MaterialPageRoute(builder: (_) => CampaignScreen(campaignId: id)));

  Future<void> _create() async {
    final id = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => const _CreateCampaignSheet(),
    );
    if (id != null && mounted) _open(id);
  }

  Future<void> _join() async {
    final code = await askCode(context, 'Rejoindre une collecte', 'Code ou lien de partage');
    if (code == null || !mounted) return;
    try {
      final id = await Repo.instance.joinCampaign(code);
      if (mounted) _open(id);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: Column(children: [
            ScreenHeader(title: 'Cotisations', actions: [
              PopupMenuButton<String>(
                icon: const Icon(Icons.add_circle_outline_rounded,
                  color: AppColors.navy, size: 28),
                onSelected: (v) => v == 'create' ? _create() : _join(),
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'create', child: Text('Créer une collecte')),
                  PopupMenuItem(value: 'join', child: Text('Rejoindre avec un code ou un lien')),
                ],
              ),
            ]),
            Expanded(
              child: StreamView<List<Campaign>>(
                stream: _stream,
                builder: (context, campaigns) => ListView(
                  padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
                  children: [
                    if (campaigns.isEmpty) ...[
                      appCard(const EmptyState(
                        icon: Icons.favorite_border_rounded,
                        title: 'Aucune collecte',
                        message: 'Créez une collecte (mariage, deuil, projet…) ou rejoignez-en '
                          'une avec le lien partagé par un proche.',
                      )),
                      const SizedBox(height: 18),
                      PrimaryButton(label: 'Créer une collecte', onPressed: _create),
                      const SizedBox(height: 12),
                      _outlined('Rejoindre avec un code', _join),
                    ],
                    for (final c in campaigns) ...[
                      _campaignTile(c),
                      const SizedBox(height: 14),
                    ],
                  ],
                ),
              ),
            ),
          ]),
        ),
      );

  Widget _campaignTile(Campaign c) => Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: () => _open(c.id),
          child: Padding(
            padding: const EdgeInsets.all(22),
            child: Row(children: [
              Container(
                width: 60, height: 60,
                decoration: BoxDecoration(
                  color: AppColors.greenSoft, borderRadius: BorderRadius.circular(16),
                ),
                child: const Icon(Icons.favorite_border_rounded, color: AppColors.green, size: 28),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(c.title, style: const TextStyle(
                    fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
                  )),
                  const SizedBox(height: 8),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(10),
                    child: LinearProgressIndicator(
                      value: c.progress, minHeight: 8,
                      color: AppColors.green, backgroundColor: AppColors.line,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text('${fcfa(c.collected)} / ${fcfa(c.goal)} FCFA · '
                    '${c.contributorIds.length} contributeur${c.contributorIds.length > 1 ? 's' : ''}',
                    style: const TextStyle(fontSize: 14, color: AppColors.muted)),
                ]),
              ),
              const Icon(Icons.chevron_right_rounded, color: AppColors.navy, size: 28),
            ]),
          ),
        ),
      );
}

Widget _outlined(String label, VoidCallback onPressed) => SizedBox(
      height: 66,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          backgroundColor: Colors.white,
          foregroundColor: AppColors.green,
          side: const BorderSide(color: AppColors.green, width: 1.5),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        ),
        child: Text(label, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
      ),
    );

/// Détails d'une collecte (temps réel).
class CampaignScreen extends StatefulWidget {
  final String campaignId;
  const CampaignScreen({super.key, required this.campaignId});

  @override
  State<CampaignScreen> createState() => _CampaignScreenState();
}

class _CampaignScreenState extends State<CampaignScreen> {
  late final Stream<Campaign?> _campaign = Repo.instance.watchCampaign(widget.campaignId);
  late final Stream<List<Contribution>> _contributions =
      Repo.instance.watchContributions(widget.campaignId);

  Future<void> _share(Campaign c) async {
    await Clipboard.setData(ClipboardData(text: c.shareLink));
    if (!mounted) return;
    showSnack(context, 'Lien de la collecte copié.', color: AppColors.green);
  }

  Future<void> _contribute(Campaign c) async {
    final result = await showModalBottomSheet<(int, String)>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => const _ContributeSheet(),
    );
    if (result == null || !mounted) return;
    final (amount, operator) = result;
    try {
      await Repo.instance.contribute(
        campaign: c,
        amount: amount,
        operator: operator,
        name: shortName(Session.userOf(context).fullName),
      );
      if (!mounted) return;
      showSnack(context, 'Merci ! ${fcfa(amount)} FCFA versés à la collecte.',
        color: AppColors.green);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    }
  }

  @override
  Widget build(BuildContext context) => StreamView<Campaign?>(
        stream: _campaign,
        loading: const Scaffold(body: LoadingView()),
        builder: (context, c) => c == null
            ? const Scaffold(
                body: SafeArea(child: Column(children: [
                  ScreenHeader(title: 'Collecte'),
                  EmptyState(
                    icon: Icons.search_off_rounded,
                    title: 'Collecte introuvable',
                    message: 'Elle a peut-être été supprimée.',
                  ),
                ])),
              )
            : _page(c),
      );

  Widget _page(Campaign c) => Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: Column(children: [
            ScreenHeader(title: 'Détails de la collecte', actions: [
              IconButton(
                tooltip: 'Partager',
                onPressed: () => _share(c),
                icon: const Icon(Icons.share_outlined, color: AppColors.navy, size: 28),
              ),
            ]),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
                children: [
                  _summaryCard(c),
                  const SizedBox(height: 18),
                  SizedBox(
                    height: 66,
                    child: FilledButton(
                      onPressed: () => _contribute(c),
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.green,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                      ),
                      child: const Text('Cotiser', style: TextStyle(
                        fontSize: 19, fontWeight: FontWeight.w700,
                      )),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    height: 66,
                    child: OutlinedButton(
                      onPressed: () => _share(c),
                      style: OutlinedButton.styleFrom(
                        backgroundColor: Colors.white,
                        foregroundColor: AppColors.green,
                        side: const BorderSide(color: AppColors.green, width: 1.5),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                      ),
                      child: const Text('Partager le lien', style: TextStyle(
                        fontSize: 19, fontWeight: FontWeight.w700,
                      )),
                    ),
                  ),
                  const SizedBox(height: 18),
                  _withdrawalCard(c),
                  const SizedBox(height: 18),
                  StreamView<List<Contribution>>(
                    stream: _contributions,
                    builder: (context, list) => _latestCard(list),
                  ),
                ],
              ),
            ),
          ]),
        ),
      );

  Widget _whiteCard(Widget child, {EdgeInsets? padding}) => Container(
        padding: padding ?? const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(22),
        ),
        child: child,
      );

  // ---------- Carte récapitulative ----------
  Widget _summaryCard(Campaign c) => _whiteCard(Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Container(
              width: 74, height: 74,
              decoration: BoxDecoration(
                color: AppColors.greenSoft, borderRadius: BorderRadius.circular(18),
              ),
              child: const Icon(Icons.favorite_border_rounded,
                color: AppColors.green, size: 32),
            ),
            const SizedBox(width: 18),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(c.title, style: const TextStyle(
                  fontSize: 20, fontWeight: FontWeight.w700, color: AppColors.navy,
                )),
                const SizedBox(height: 4),
                Text([if (c.description.isNotEmpty) c.description, 'Catégorie ${c.category}']
                    .join(' · '),
                  style: const TextStyle(fontSize: 15, color: AppColors.muted)),
              ]),
            ),
          ]),
          const SizedBox(height: 24),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text('${fcfa(c.collected)} FCFA', style: const TextStyle(
                  fontSize: 30, fontWeight: FontWeight.w800, color: AppColors.navy,
                )),
              ),
            ),
            Text('${(c.progress * 100).round()} %', style: const TextStyle(
              fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.green,
            )),
          ]),
          const SizedBox(height: 14),
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: LinearProgressIndicator(
              value: c.progress,
              minHeight: 9,
              color: AppColors.green,
              backgroundColor: AppColors.line,
            ),
          ),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: Text('Objectif : ${fcfa(c.goal)} FCFA',
                style: const TextStyle(fontSize: 15, color: AppColors.muted)),
            ),
            if (c.closingDate != null)
              Text('Clôture : ${dateShort(c.closingDate!)}',
                style: const TextStyle(fontSize: 15, color: AppColors.muted)),
          ]),
          const SizedBox(height: 16),
          Wrap(spacing: 12, runSpacing: 8, children: [
            _chip('${c.contributorIds.length} contributeur${c.contributorIds.length > 1 ? 's' : ''}'),
            _chip('Montant libre'),
          ]),
        ],
      ));

  Widget _chip(String text) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        decoration: BoxDecoration(
          color: AppColors.background, borderRadius: BorderRadius.circular(22),
        ),
        child: Text(text, style: const TextStyle(fontSize: 15, color: AppColors.navy)),
      );

  // ---------- Retrait des fonds ----------
  Widget _withdrawalCard(Campaign c) => _whiteCard(Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Retrait des fonds', style: TextStyle(
            fontSize: 18, fontWeight: FontWeight.w700, color: AppColors.navy,
          )),
          const SizedBox(height: 4),
          const Text('Double validation obligatoire',
            style: TextStyle(fontSize: 15, color: AppColors.muted)),
          const SizedBox(height: 16),
          Row(children: [
            _approverBox('Trésorier', c.treasurer),
            const SizedBox(width: 12),
            _approverBox('Validateur', c.validator),
          ]),
        ],
      ), padding: const EdgeInsets.fromLTRB(24, 22, 24, 18));

  Widget _approverBox(String role, Approver a) {
    final name = a.name.isEmpty ? 'Non désigné' : a.name;
    return a.validated
        ? _approver(role, '$name · validé', AppColors.green, AppColors.greenSoft)
        : _approver(role, '$name · en attente', const Color(0xFFB8650E), AppColors.orangeSoft);
  }

  Widget _approver(String role, String status, Color color, Color bg) => Expanded(
        child: Container(
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(14)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(role, style: TextStyle(
              fontSize: 15, fontWeight: FontWeight.w800, color: color,
            )),
            const SizedBox(height: 4),
            Text(status, style: TextStyle(fontSize: 15, color: color)),
          ]),
        ),
      );

  // ---------- Dernières contributions ----------
  Widget _latestCard(List<Contribution> list) => _whiteCard(Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Dernières contributions', style: TextStyle(
            fontSize: 18, fontWeight: FontWeight.w700, color: AppColors.navy,
          )),
          const SizedBox(height: 6),
          if (list.isEmpty)
            const EmptyState(
              icon: Icons.volunteer_activism_outlined,
              title: 'Aucune contribution',
              message: 'Soyez le premier à cotiser.',
            ),
          for (final c in list)
            Container(
              padding: const EdgeInsets.symmetric(vertical: 14),
              decoration: const BoxDecoration(
                border: Border(bottom: BorderSide(color: AppColors.line)),
              ),
              child: Row(children: [
                CircleAvatar(
                  radius: 27,
                  backgroundColor: AppColors.blueSoft,
                  child: Text(initials(c.name), style: const TextStyle(
                    color: AppColors.blue, fontSize: 16, fontWeight: FontWeight.w700,
                  )),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(c.uid == Session.userOf(context).uid ? '${c.name} (vous)' : c.name,
                      style: const TextStyle(
                      fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
                    )),
                    const SizedBox(height: 2),
                    Text('${relativeDay(c.createdAt)} · ${c.operator}',
                      style: const TextStyle(fontSize: 14, color: AppColors.muted)),
                  ]),
                ),
                Text('+ ${fcfa(c.amount)} FCFA', style: const TextStyle(
                  fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.green,
                )),
              ]),
            ),
        ],
      ), padding: const EdgeInsets.fromLTRB(24, 22, 24, 0));
}

// ---------- Feuille « Cotiser » : montant libre + opérateur ----------
class _ContributeSheet extends StatefulWidget {
  const _ContributeSheet();

  @override
  State<_ContributeSheet> createState() => _ContributeSheetState();
}

class _ContributeSheetState extends State<_ContributeSheet> {
  final _amountCtrl = TextEditingController();
  String _operator = 'MTN MoMo';

  @override
  void dispose() {
    _amountCtrl.dispose();
    super.dispose();
  }

  void _confirm() {
    final amount = parseAmount(_amountCtrl.text);
    if (amount <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Saisissez un montant valide.')));
      return;
    }
    Navigator.pop(context, (amount, _operator));
  }

  @override
  Widget build(BuildContext context) {
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: const BorderSide(color: Color(0xFFD5DCE8)),
    );
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 0, 24,
        24 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Cotiser à la collecte', style: TextStyle(
          fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.navy,
        )),
        const SizedBox(height: 18),
        const Text('Montant (FCFA)',
          style: TextStyle(fontSize: 15, color: AppColors.muted)),
        const SizedBox(height: 10),
        TextField(
          controller: _amountCtrl,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: [AmountInputFormatter()],
          style: const TextStyle(fontSize: 17),
          decoration: InputDecoration(
            hintText: '25 000',
            contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 20),
            border: border,
            enabledBorder: border,
            focusedBorder: border.copyWith(
              borderSide: const BorderSide(color: AppColors.green, width: 1.5)),
          ),
        ),
        const SizedBox(height: 18),
        const Text('Payer avec',
          style: TextStyle(fontSize: 15, color: AppColors.muted)),
        const SizedBox(height: 10),
        Row(children: [
          for (final op in const ['MTN MoMo', 'Airtel Money']) ...[
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() => _operator = op),
                child: Container(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: _operator == op ? AppColors.greenSoft : Colors.white,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: _operator == op ? AppColors.green : const Color(0xFFD5DCE8),
                      width: 1.5,
                    ),
                  ),
                  child: Text(op, style: TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w700,
                    color: _operator == op ? AppColors.green : AppColors.navy,
                  )),
                ),
              ),
            ),
            if (op == 'MTN MoMo') const SizedBox(width: 12),
          ],
        ]),
        const SizedBox(height: 22),
        SizedBox(
          width: double.infinity,
          height: 62,
          child: FilledButton(
            onPressed: _confirm,
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.green,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            ),
            child: const Text('Confirmer', style: TextStyle(
              fontSize: 18, fontWeight: FontWeight.w700,
            )),
          ),
        ),
      ]),
    );
  }
}

// ---------- Création d'une collecte ----------
class _CreateCampaignSheet extends StatefulWidget {
  const _CreateCampaignSheet();
  @override
  State<_CreateCampaignSheet> createState() => _CreateCampaignSheetState();
}

class _CreateCampaignSheetState extends State<_CreateCampaignSheet> {
  static const _categories = ['Mariage', 'Deuil', 'Naissance', 'Santé', 'Projet', 'Autre'];
  final _title = TextEditingController();
  final _description = TextEditingController();
  final _goal = TextEditingController();
  final _date = TextEditingController();
  String _category = _categories.first;
  DateTime? _closing;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_title, _description, _goal, _date]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _closing ?? now.add(const Duration(days: 30)),
      firstDate: now,
      lastDate: DateTime(now.year + 3),
      helpText: 'Date de clôture',
      cancelText: 'Annuler',
      confirmText: 'Valider',
    );
    if (picked == null) return;
    setState(() {
      _closing = picked;
      _date.text = dateShort(picked);
    });
  }

  Future<void> _submit() async {
    final title = _title.text.trim();
    final goal = parseAmount(_goal.text);
    if (title.isEmpty || goal <= 0) {
      showSnack(context, 'Renseignez le titre et l’objectif.');
      return;
    }
    setState(() => _busy = true);
    try {
      final id = await Repo.instance.createCampaign(
        title: title,
        description: _description.text.trim(),
        category: _category,
        goal: goal,
        closingDate: _closing,
        treasurerName: shortName(Session.userOf(context).fullName),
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
            const Text('Nouvelle collecte', style: TextStyle(
              fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.navy,
            )),
            const SizedBox(height: 18),
            formLabel('Titre'),
            FormInput(_title, 'Ex. Mariage de la famille'),
            const SizedBox(height: 14),
            formLabel('Description (facultatif)'),
            FormInput(_description, 'Ensemble pour célébrer'),
            const SizedBox(height: 14),
            formLabel('Catégorie'),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final c in _categories)
                ChoiceChip(
                  label: Text(c),
                  selected: c == _category,
                  selectedColor: AppColors.greenSoft,
                  onSelected: (_) => setState(() => _category = c),
                ),
            ]),
            const SizedBox(height: 14),
            Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                formLabel('Objectif (FCFA)'),
                FormInput(_goal, '2 000 000',
                  type: TextInputType.number, formatters: [AmountInputFormatter()]),
              ])),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                formLabel('Clôture'),
                FormInput(_date, 'JJ/MM/AAAA', readOnly: true, onTap: _pickDate),
              ])),
            ]),
            const SizedBox(height: 22),
            PrimaryButton(label: 'Créer la collecte', height: 62, busy: _busy, onPressed: _submit),
          ]),
        ),
      );
}
