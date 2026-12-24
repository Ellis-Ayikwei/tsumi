import 'package:flutter/material.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

import '../jobs.dart';

/// Payout first: it's what an agent scans for.
class JobCard extends StatelessWidget {
  const JobCard({super.key, required this.job, this.onTap, this.showStatus = false});

  final Errand job;
  final VoidCallback? onTap;
  final bool showStatus;

  @override
  Widget build(BuildContext context) {
    final c = TsumiColors.of(context);
    return TsumiCard(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(humanize(job.errandType).toUpperCase(),
                        style: TextStyle(fontSize: 11, letterSpacing: 0.8, color: c.mutedForeground)),
                    Text(job.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(formatGhs(job.agentPayoutPesewas),
                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: c.brand)),
                  Text('you earn', style: TextStyle(fontSize: 11, color: c.mutedForeground)),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (job.pickupAddress.isNotEmpty) _Stop(job.pickupAddress, isPickup: true, alone: job.dropoffAddress.isEmpty),
          if (job.dropoffAddress.isNotEmpty) _Stop(job.dropoffAddress, isPickup: false, alone: job.pickupAddress.isEmpty),
          if (job.stops.length > 2)
            Padding(
              padding: const EdgeInsets.only(left: 24),
              child: Text(
                '+${job.stops.length - 2} more ${job.stops.length - 2 == 1 ? 'stop' : 'stops'} on the way',
                style: TextStyle(color: c.mutedForeground, fontSize: 12),
              ),
            ),
          const SizedBox(height: 6),
          Row(
            children: [
              if (showStatus)
                StatusBadge(job.status, labels: agentStatusLabels)
              else
                Text('Posted ${formatDateTime(job.createdAt)}', style: TextStyle(fontSize: 12, color: c.mutedForeground)),
              const Spacer(),
              Text(job.customer.displayName, style: TextStyle(fontSize: 12, color: c.mutedForeground)),
            ],
          ),
        ],
      ),
    );
  }
}

class _Stop extends StatelessWidget {
  const _Stop(this.address, {required this.isPickup, required this.alone});

  final String address;
  final bool isPickup;
  final bool alone;

  @override
  Widget build(BuildContext context) => StopRow(
        isPickup: isPickup,
        first: isPickup || alone,
        last: !isPickup || alone,
        center: 14,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Text(address, maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
      );
}
