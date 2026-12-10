import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

class AgentScreen extends StatefulWidget {
  const AgentScreen({super.key});

  @override
  State<AgentScreen> createState() => _AgentScreenState();
}

class _AgentScreenState extends State<AgentScreen> {
  bool _online = true;
  final _clientCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  late final Stream<AgentProfile?> _profile = Repo.instance.watchAgent();
  late final Stream<List<AgentCollect>> _collects = Repo.instance.watchCollects();

  @override
  void dispose() {
    _clientCtrl.dispose();
    _amountCtrl.dispose();
    // Ne jamais laisser Firestore hors ligne en quittant l'écran.
    if (!_online) Repo.instance.setNetworkEnabled(true);
    super.dispose();
  }

  void _snack(String text, {Color? color}) => showSnack(context, text, color: color);

  Future<void> _toggleNetwork() async {
    final online = !_online;
    setState(() => _online = online);
    try {
      await Repo.instance.setNetworkEnabled(online);
      if (mounted) {
        _snack(online ? 'Connexion rétablie : synchronisation des collectes.' : 'Mode hors ligne.',
          color: online ? AppColors.green : null);
      }
    } catch (e) {
      if (mounted) _snack(errorMessage(e), color: AppColors.red);
    }
  }

  void _collect(int cash, int ceiling) {
    final client = _clientCtrl.text.trim();
    final amount = parseAmount(_amountCtrl.text);
    if (client.isEmpty || amount <= 0) {
      _snack('Renseignez le client et le montant.');
      return;
    }
    if (cash + amount > ceiling) {
      _snack('Plafond de caisse atteint : faites une remise de caisse.', color: AppColors.red);
      return;
    }
    Repo.instance.addCollect(client, amount);
    _clientCtrl.clear();
    _amountCtrl.clear();
    FocusScope.of(context).unfocus();
    _snack('${fcfa(amount)} FCFA encaissés pour $client.', color: AppColors.green);
  }

  Future<void> _remit(List<AgentCollect> collects) async {
    if (collects.isEmpty) {
      _snack('Aucune collecte à remettre.');
      return;
    }
    final total = collects.fold<int>(0, (s, c) => s + c.amount);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Remise de caisse'),
        content: Text('Confirmer la remise de ${fcfa(total)} FCFA '
          '(${collects.length} collecte${collects.length > 1 ? 's' : ''}) ?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Annuler')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.green),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Confirmer'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    Repo.instance.remitCash(collects);
    _snack('Remise de caisse enregistrée.', color: AppColors.green);
  }

  @override
  Widget build(BuildContext context) => StreamView<AgentProfile?>(
        stream: _profile,
        loading: const Scaffold(body: LoadingView()),
        builder: (context, profile) => profile == null
            ? const Scaffold(
                backgroundColor: AppColors.background,
                body: SafeArea(child: Column(children: [
                  ScreenHeader(title: 'Espace agent'),
                  EmptyState(
                    icon: Icons.point_of_sale_outlined,
                    title: 'Profil agent non configuré',
                    message: 'Votre profil agent (zone, plafond de caisse) doit être créé '
                      'par l’administrateur.',
                  ),
                ])),
              )
            : StreamView<List<AgentCollect>>(
                stream: _collects,
                loading: const Scaffold(body: LoadingView()),
                builder: (context, collects) => _page(profile, collects),
              ),
      );

  Widget _page(AgentProfile profile, List<AgentCollect> collects) {
    final ceiling = profile.ceiling ?? Session.configOf(context).agentCeiling;
    final cash = collects.fold<int>(0, (s, c) => s + c.amount);
    return Scaffold(
        backgroundColor: AppColors.background,
        body: ListView(
          padding: EdgeInsets.zero,
          children: [
            _headerWithCashCard(context, profile, collects, cash, ceiling),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
              child: Column(children: [
                _depositForm(cash, ceiling),
                const SizedBox(height: 18),
                _latestCollects(collects),
              ]),
            ),
          ],
        ),
      );
  }

  // ---------- Bandeau bleu marine + carte de caisse superposée ----------
  Widget _headerWithCashCard(BuildContext context, AgentProfile profile,
      List<AgentCollect> collects, int cash, int ceiling) {
    final name = profile.name.isNotEmpty ? profile.name : Session.userOf(context).fullName;
    final canPop = Navigator.of(context).canPop();
    final topInset = MediaQuery.of(context).padding.top;
    return Stack(children: [
      Container(
        height: 230 + topInset,
        color: AppColors.navy,
      ),
      Padding(
        padding: EdgeInsets.fromLTRB(20, topInset + 24, 20, 0),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (canPop) ...[
                GestureDetector(
                  onTap: () => Navigator.of(context).pop(),
                  child: const Padding(
                    padding: EdgeInsets.only(top: 14, right: 10),
                    child: Icon(Icons.chevron_left_rounded, color: Colors.white, size: 30),
                  ),
                ),
              ],
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('NTEMO Fin Agent · ${Session.configOf(context).emfName}', style: TextStyle(
                    color: Colors.white.withValues(alpha: .85), fontSize: 14,
                  )),
                  const SizedBox(height: 4),
                  Text('Bonjour, Agent $name', style: const TextStyle(
                    color: Colors.white, fontSize: 22, fontWeight: FontWeight.w700,
                  )),
                  const SizedBox(height: 10),
                  Text('Zone : ${profile.zone}', style: TextStyle(
                    color: Colors.white.withValues(alpha: .85), fontSize: 15,
                  )),
                ]),
              ),
              const SizedBox(width: 10),
              _networkPill(),
            ]),
          ),
          const SizedBox(height: 26),
          _cashCard(collects, cash, ceiling),
        ]),
      ),
    ]);
  }

  Widget _networkPill() {
    final color = _online ? AppColors.green : const Color(0xFFB8650E);
    return GestureDetector(
      onTap: _toggleNetwork,
      child: Container(
        margin: const EdgeInsets.only(top: 10),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: _online ? AppColors.greenSoft : AppColors.orangeSoft,
          borderRadius: BorderRadius.circular(24),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(_online ? Icons.wifi_rounded : Icons.wifi_off_rounded, color: color, size: 18),
          const SizedBox(width: 6),
          Text(_online ? 'En ligne' : 'Hors ligne', style: TextStyle(
            color: color, fontSize: 15, fontWeight: FontWeight.w700,
          )),
        ]),
      ),
    );
  }

  Widget _cashCard(List<AgentCollect> collects, int cash, int ceiling) {
    final pending = collects.where((c) => c.pending).length;
    return Container(
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 20),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(24),
          boxShadow: [
            BoxShadow(
              color: AppColors.navy.withValues(alpha: .08),
              blurRadius: 20, offset: const Offset(0, 8),
            ),
          ],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Expanded(
              child: Text('Caisse du jour',
                style: TextStyle(fontSize: 15, color: AppColors.muted)),
            ),
            Text('Plafond : ${fcfa(ceiling)} FCFA',
              style: const TextStyle(fontSize: 14, color: AppColors.muted)),
          ]),
          const SizedBox(height: 6),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text('${fcfa(cash)} FCFA', style: const TextStyle(
              fontSize: 32, fontWeight: FontWeight.w800, color: AppColors.navy,
            )),
          ),
          const SizedBox(height: 14),
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: LinearProgressIndicator(
              value: ceiling <= 0 ? 0 : (cash / ceiling).clamp(0, 1).toDouble(),
              minHeight: 9,
              color: AppColors.blue,
              backgroundColor: AppColors.line,
            ),
          ),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: Text('${collects.length} dépôt${collects.length > 1 ? 's' : ''} collecté${collects.length > 1 ? 's' : ''}',
                style: const TextStyle(fontSize: 15, color: AppColors.muted)),
            ),
            Text(pending == 0 ? 'Tout est synchronisé' : '$pending à synchroniser',
              style: const TextStyle(fontSize: 15, color: AppColors.muted)),
          ]),
        ]),
      );
  }

  // ---------- Nouveau dépôt ----------
  Widget _depositForm(int cash, int ceiling) => Container(
        padding: const EdgeInsets.fromLTRB(24, 24, 24, 22),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(22),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Nouveau dépôt en espèces', style: TextStyle(
            fontSize: 19, fontWeight: FontWeight.w700, color: AppColors.navy,
          )),
          const SizedBox(height: 18),
          _label('Client (nom, téléphone ou carte)'),
          _input(_clientCtrl, 'Nom et téléphone du client'),
          const SizedBox(height: 18),
          _label('Montant (FCFA)'),
          _input(_amountCtrl, '0',
            type: TextInputType.number,
            formatters: [AmountInputFormatter()]),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(
              child: SizedBox(
                height: 66,
                child: FilledButton(
                  onPressed: () => _collect(cash, ceiling),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.green,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                  ),
                  child: const Text('Encaisser', style: TextStyle(
                    fontSize: 19, fontWeight: FontWeight.w700,
                  )),
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: SizedBox(
                height: 66,
                child: OutlinedButton(
                  onPressed: () => _snack(
                    'L’inscription d’un nouveau client se fait depuis son téléphone '
                    '(« Créer un compte »).'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.navy,
                    side: const BorderSide(color: AppColors.navy, width: 1.5),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                  ),
                  child: const FittedBox(
                    child: Text('Nouveau client', style: TextStyle(
                      fontSize: 19, fontWeight: FontWeight.w700,
                    )),
                  ),
                ),
              ),
            ),
          ]),
        ]),
      );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Text(text, style: const TextStyle(fontSize: 15, color: AppColors.muted)),
      );

  Widget _input(TextEditingController ctrl, String hint, {
    TextInputType type = TextInputType.text,
    ValueChanged<String>? onChanged,
    List<TextInputFormatter>? formatters,
  }) {
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: const BorderSide(color: Color(0xFFD5DCE8)),
    );
    return TextField(
      controller: ctrl,
      keyboardType: type,
      onChanged: onChanged,
      inputFormatters: formatters,
      style: const TextStyle(fontSize: 18, color: Colors.black),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: AppColors.muted),
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 20),
        border: border,
        enabledBorder: border,
        focusedBorder: border.copyWith(
          borderSide: const BorderSide(color: AppColors.green, width: 1.5)),
      ),
    );
  }

  // ---------- Dernières collectes ----------
  Widget _latestCollects(List<AgentCollect> collects) => Container(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 0),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(22),
        ),
        child: Column(children: [
          Row(children: [
            const Expanded(
              child: Text('Dernières collectes', style: TextStyle(
                fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
              )),
            ),
            GestureDetector(
              onTap: () => _remit(collects),
              child: const Text('Remise de caisse', style: TextStyle(
                fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.navy,
              )),
            ),
          ]),
          const SizedBox(height: 4),
          if (collects.isEmpty)
            const EmptyState(
              icon: Icons.receipt_long_outlined,
              title: 'Aucune collecte en cours',
              message: 'Les dépôts encaissés apparaîtront ici jusqu’à la remise de caisse.',
            ),
          for (final c in collects.take(5)) _collectRow(c),
        ]),
      );

  Widget _collectRow(AgentCollect c) {
    final synced = !c.pending;
    final color = synced ? AppColors.green : const Color(0xFFB8650E);
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 16),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.line)),
      ),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(c.client, style: const TextStyle(
              fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
            )),
            const SizedBox(height: 4),
            Text('${relativeDay(c.createdAt)} · ${hhmm(c.createdAt)}',
              style: const TextStyle(fontSize: 15, color: AppColors.muted)),
          ]),
        ),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('${fcfa(c.amount)} FCFA', style: const TextStyle(
            fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.navy,
          )),
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            decoration: BoxDecoration(
              color: synced ? AppColors.greenSoft : AppColors.orangeSoft,
              borderRadius: BorderRadius.circular(20),
            ),
            child: Text(synced ? 'Synchronisé' : 'En attente réseau', style: TextStyle(
              fontSize: 13, fontWeight: FontWeight.w700, color: color,
            )),
          ),
        ]),
      ]),
    );
  }
}
