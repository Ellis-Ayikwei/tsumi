import 'package:flutter/material.dart';

import 'controls.dart';
import 'field.dart';

const momoNetworks = [Choice('mtn', 'MTN MoMo'), Choice('telecel', 'Telecel Cash'), Choice('airteltigo', 'AirtelTigo')];

/// The mobile money account that a payout goes to.
class MomoFields extends StatelessWidget {
  const MomoFields({super.key, required this.network, required this.onNetworkChanged, required this.number});

  final String network;
  final ValueChanged<String> onNetworkChanged;
  final TextEditingController number;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ChoicePills<String>(options: momoNetworks, value: network, onChanged: onNetworkChanged),
        const SizedBox(height: 12),
        TsumiField(controller: number, label: 'MoMo number', hint: '024 123 4567', keyboardType: TextInputType.phone),
      ],
    );
  }
}
