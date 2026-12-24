import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../format.dart';
import '../money.dart';
import '../session.dart';
import '../theme/icons.dart';
import 'buttons.dart';
import 'field.dart';
import 'layout.dart';
import 'momo_fields.dart';
import 'quiet_text.dart';
import 'sheets.dart';
import 'states.dart';
import 'status_badge.dart';

final _infoProvider = FutureProvider.autoDispose<AccountDeletionInfo>((ref) async =>
    AccountDeletionInfo.fromJson(await ref.watch(apiProvider).get('/auth/delete-account/') as Json));

/// Deletes the signed-in account. Afterwards the sign-in screen says until when it can be kept.
class DeleteAccountScreen extends ConsumerStatefulWidget {
  const DeleteAccountScreen({super.key, required this.errandPath});

  /// Where an errand that is still running opens, e.g. "/errands" or "/jobs".
  final String errandPath;

  @override
  ConsumerState<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends ConsumerState<DeleteAccountScreen> {
  late final _momo = TextEditingController(text: ref.read(sessionProvider).user?.phoneNumber ?? '');
  final _password = TextEditingController();
  String _network = 'mtn';
  bool _leaveMoney = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _momo.addListener(() => setState(() {}));
    _password.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _momo.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit(int balancePesewas) async {
    final payOut = balancePesewas > 0 && !_leaveMoney;
    final session = ref.read(sessionProvider);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final json = await ref.read(apiProvider).post('/auth/delete-account/', {
        'password': _password.text,
        if (payOut) ...{'network': _network, 'momo_number': _momo.text.trim()},
        if (balancePesewas > 0 && _leaveMoney) 'leave_money': true,
      }) as Json;
      final network = momoNetworks.firstWhere((n) => n.value == _network).label;
      await session.accountDeleted(
        "We'll delete it on ${formatDay(DateTime.parse(json['deletes_at'] as String))}. "
        'To keep it, sign in before then and choose Keep my account.'
        '${payOut ? ' ${formatGhs(balancePesewas)} is on its way to your $network number.' : ''}',
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e is ApiError && e.details.isNotEmpty ? e.details.first['issue'] as String : errorMessage(e));
      // An errand or money may have come in meanwhile, or the account is off already.
      ref.invalidate(_infoProvider);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return TsumiPage(
      title: 'Delete account',
      large: false,
      bottomPadding: 32,
      children: [
        AsyncBody(
          value: ref.watch(_infoProvider),
          onRetry: () => ref.invalidate(_infoProvider),
          data: (info) => info.runningErrands.isEmpty ? _form(info) : _running(info),
        ),
      ],
    );
  }

  Widget _running(AccountDeletionInfo info) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionTitle('Errands still running'),
        const SizedBox(height: 4),
        QuietText([
          TextSpan(
            text: ref.read(sessionProvider).requiredType == 'agent'
                ? "Finish an errand, or release it if you haven't started. Then come back here."
                : "Cancel an errand, or confirm it once it's done. Then come back here.",
          ),
        ]),
        const SizedBox(height: 14),
        for (final errand in info.runningErrands)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: TsumiCard(
              onTap: () async {
                await context.push('${widget.errandPath}/${errand.id}');
                if (mounted) ref.invalidate(_infoProvider);
              },
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(errand.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                        const SizedBox(height: 6),
                        StatusBadge(errand.status),
                      ],
                    ),
                  ),
                  const Icon(TsumiIcons.chevron, size: 18),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _form(AccountDeletionInfo info) {
    final balance = formatGhs(info.balancePesewas);
    final hasMoney = info.balancePesewas > 0;
    final erased = ref.read(sessionProvider).requiredType == 'agent'
        ? 'your name, contact details, ID photos and chats'
        : 'your name, contact details, addresses, chats and photos';
    final steps = <(String, List<InlineSpan>)>[
      ('Today', const [TextSpan(text: 'We switch your account off and sign you out on all your devices.')]),
      (
        'Until ${formatDay(info.deletesAt)}',
        [
          TextSpan(
            text: 'You have ${info.recoveryDays} days to change your mind. Sign in and choose Keep my account.',
          ),
        ],
      ),
      (
        'After that',
        [
          TextSpan(
            text: 'We erase $erased for good. The law asks us to keep the amount, date and reference of each '
                'payment. They stay without your name. Read our ',
          ),
          siteLink('Privacy policy', 'privacy'),
          const TextSpan(text: '.'),
        ],
      ),
    ];
    final ready = _password.text.isNotEmpty && (!hasMoney || _leaveMoney || _momo.text.trim().isNotEmpty);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (i, (title, text)) in steps.indexed)
          StopRow(
            isPickup: i < steps.length - 1,
            first: i == 0,
            last: i == steps.length - 1,
            center: 10,
            child: Padding(
              padding: EdgeInsets.only(bottom: i < steps.length - 1 ? 20 : 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  QuietText(text),
                ],
              ),
            ),
          ),
        const SizedBox(height: 28),
        if (hasMoney) ...[
          SectionTitle('Where should your $balance go?'),
          const SizedBox(height: 12),
          if (_leaveMoney)
            Text("Tsumi keeps the $balance. You can't get it back after your account is deleted.")
          else
            MomoFields(network: _network, onNetworkChanged: (n) => setState(() => _network = n), number: _momo),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => setState(() => _leaveMoney = !_leaveMoney),
              child: Text(_leaveMoney ? 'Send it to my MoMo instead' : "I can't receive money on MoMo"),
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (info.pendingWithdrawalsPesewas > 0) ...[
          QuietText([TextSpan(text: '${formatGhs(info.pendingWithdrawalsPesewas)} is already on its way to your MoMo.')]),
          const SizedBox(height: 20),
        ],
        TsumiField(
          controller: _password,
          label: 'Your password',
          obscure: true,
          autofillHints: const [AutofillHints.password],
        ),
        InlineError(_error),
        const SizedBox(height: 24),
        TsumiButton(
          label: 'Delete account',
          variant: TsumiButtonVariant.destructive,
          busy: _busy,
          onPressed: ready ? () => _submit(info.balancePesewas) : null,
        ),
        const SizedBox(height: 8),
        TsumiButton(label: 'Keep my account', variant: TsumiButtonVariant.ghost, onPressed: () => context.pop()),
      ],
    );
  }
}
