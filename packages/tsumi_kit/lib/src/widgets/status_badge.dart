import 'package:flutter/material.dart';

import '../format.dart';
import '../theme/icons.dart';
import '../theme/tokens.dart';

enum _Tone { info, warning, success, danger, neutral }

const _tones = <String, (_Tone, IconData, String?)>{
  'open': (_Tone.info, TsumiIcons.open, 'Finding a runner'),
  'accepted': (_Tone.info, TsumiIcons.clock, 'Runner assigned'),
  'in_progress': (_Tone.info, TsumiIcons.clock, 'In progress'),
  'delivered': (_Tone.warning, TsumiIcons.clock, 'Awaiting confirmation'),
  'completed': (_Tone.success, TsumiIcons.done, null),
  'disputed': (_Tone.danger, TsumiIcons.warning, 'Under review'),
  'cancelled': (_Tone.neutral, TsumiIcons.failed, null),
  'refunded': (_Tone.neutral, TsumiIcons.refunded, null),
  'pending': (_Tone.warning, TsumiIcons.clock, null),
  'succeeded': (_Tone.success, TsumiIcons.done, null),
  'failed': (_Tone.danger, TsumiIcons.failed, null),
  'paid': (_Tone.success, TsumiIcons.done, null),
  'rejected': (_Tone.danger, TsumiIcons.failed, null),
  'approved': (_Tone.success, TsumiIcons.verified, 'Verified'),
  'not_submitted': (_Tone.neutral, TsumiIcons.notStarted, 'Not verified'),
};

/// Status pill. Never color alone: always an icon and a label.
class StatusBadge extends StatelessWidget {
  const StatusBadge(this.status, {super.key, this.labels = const {}, this.onDark = false});

  final String status;
  final Map<String, String> labels;
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final c = TsumiColors.of(context);
    final (tone, icon, label) = _tones[status] ?? (_Tone.neutral, TsumiIcons.notStarted, null);
    final fg = onDark
        ? Colors.white
        : switch (tone) {
            _Tone.info => c.info,
            _Tone.warning => c.warning,
            _Tone.success => c.brand,
            _Tone.danger => c.destructive,
            _Tone.neutral => c.mutedForeground,
          };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: fg.withAlpha(onDark ? 46 : 28), borderRadius: BorderRadius.circular(999)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: fg),
          const SizedBox(width: 4),
          Text(
            labels[status] ?? label ?? humanize(status),
            style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600),
          ),
        ],
      ),
    );
  }
}
