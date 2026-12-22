import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tsumi_customer/draft.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('a saved pickup and drop-off draft loads as two stops with the same request id', () async {
    SharedPreferences.setMockInitialValues({
      'errand_draft': jsonEncode({
        'clientRequestId': 'abc',
        'errandType': 'delivery',
        'title': 'Parcel',
        'description': '',
        'pickupAddress': 'Osu',
        'dropoffAddress': 'East Legon',
        'price': '30',
      }),
    });
    final draft = (await DraftStore.load())!;
    expect(draft.clientRequestId, 'abc');
    expect([for (final s in draft.stops) '${s.kind}:${s.address}:${s.added}'], ['pickup:Osu:false', 'dropoff:East Legon:false']);

    await DraftStore.save(draft);
    final again = (await DraftStore.load())!;
    expect([for (final s in again.stops) s.id], [for (final s in draft.stops) s.id]);
  });

  test('request body keeps route order, drops empty stops and sends no flat fields', () {
    final draft = ErrandDraft(
      clientRequestId: 'abc',
      errandType: 'custom',
      title: ' Errand ',
      price: '45.50',
      stops: [
        DraftStop(kind: 'dropoff', address: ' First ', note: ' gate '),
        DraftStop(kind: 'pickup', address: '   ', added: true),
        DraftStop(kind: 'pickup', address: 'Second'),
      ],
    );
    expect(draft.toRequest(), {
      'client_request_id': 'abc',
      'errand_type': 'custom',
      'title': 'Errand',
      'description': '',
      'stops': [
        {'kind': 'dropoff', 'address': 'First', 'lat': null, 'lng': null, 'note': 'gate'},
        {'kind': 'pickup', 'address': 'Second', 'lat': null, 'lng': null, 'note': ''},
      ],
      'price_pesewas': 4550,
    });
  });

  test('a fresh draft pre-fills the last drop-off', () {
    final draft = ErrandDraft.fresh('delivery', lastDropoff: 'East Legon');
    expect([for (final s in draft.filledStops) '${s.kind}:${s.address}'], ['dropoff:East Legon']);
  });
}
