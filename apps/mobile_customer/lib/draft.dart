import 'dart:convert';
import 'dart:math';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

/// Starting price per errand type, in pesewas. The customer can change it.
const suggestedPricePesewas = {'pickup': 2500, 'delivery': 3000, 'shopping': 4000, 'custom': 3000};

/// Matches TSUMI_MAX_ERRAND_STOPS on the API.
const maxStops = 8;

/// One place on the route. [id] keeps its text fields with it when stops are reordered.
class DraftStop {
  DraftStop({String? id, required this.kind, this.address = '', this.note = '', this.added = false})
      : id = id ?? _uuidV4();

  factory DraftStop.fromJson(Json j) => DraftStop(
        id: j['id'] as String,
        kind: j['kind'] as String,
        address: j['address'] as String,
        note: j['note'] as String,
        added: j['added'] as bool,
      );

  final String id;
  String kind; // pickup or dropoff
  String address;
  String note;
  final bool added; // added by the customer, so its kind can be switched

  Json toJson() => {'id': id, 'kind': kind, 'address': address, 'note': note, 'added': added};
}

/// The errand being written. Survives the app closing; the client request id
/// makes posting it idempotent, so a double tap or a retry creates one errand.
class ErrandDraft {
  ErrandDraft({
    required this.clientRequestId,
    required this.errandType,
    this.title = '',
    this.description = '',
    required this.stops,
    required this.price,
  });

  factory ErrandDraft.fresh(String errandType, {String lastDropoff = ''}) => ErrandDraft(
        clientRequestId: _uuidV4(),
        errandType: errandType,
        stops: [DraftStop(kind: 'pickup'), DraftStop(kind: 'dropoff', address: lastDropoff)],
        price: pesewasToInput(suggestedPricePesewas[errandType]!),
      );

  factory ErrandDraft.fromJson(Json j) => ErrandDraft(
        clientRequestId: j['clientRequestId'] as String,
        errandType: j['errandType'] as String,
        title: j['title'] as String,
        description: j['description'] as String,
        // A draft without a stop list holds one pickup and one drop-off address.
        stops: j['stops'] != null
            ? (j['stops'] as List).cast<Json>().map(DraftStop.fromJson).toList()
            : [
                DraftStop(kind: 'pickup', address: j['pickupAddress'] as String),
                DraftStop(kind: 'dropoff', address: j['dropoffAddress'] as String),
              ],
        price: j['price'] as String,
      );

  final String clientRequestId;
  String errandType;
  String title;
  String description;
  final List<DraftStop> stops; // in route order
  String price; // GHS text as typed

  /// The stops that get posted: empty ones are left out.
  List<DraftStop> get filledStops => stops.where((s) => s.address.trim().isNotEmpty).toList();

  /// Body of POST /errands/. Addresses are typed text, so stops carry no pin.
  Json toRequest() => {
        'client_request_id': clientRequestId,
        'errand_type': errandType,
        'title': title.trim(),
        'description': description.trim(),
        'stops': [
          for (final s in filledStops)
            {'kind': s.kind, 'address': s.address.trim(), 'lat': null, 'lng': null, 'note': s.note.trim()},
        ],
        'price_pesewas': parseGhsToPesewas(price),
      };

  Json toJson() => {
        'clientRequestId': clientRequestId,
        'errandType': errandType,
        'title': title,
        'description': description,
        'stops': [for (final s in stops) s.toJson()],
        'price': price,
      };
}

class DraftStore {
  static const _draftKey = 'errand_draft';
  static const _lastDropoffKey = 'last_dropoff';

  static Future<ErrandDraft?> load() async {
    final raw = (await SharedPreferences.getInstance()).getString(_draftKey);
    if (raw == null) return null;
    try {
      return ErrandDraft.fromJson(jsonDecode(raw) as Json);
    } catch (_) {
      return null;
    }
  }

  static Future<void> save(ErrandDraft draft) async =>
      (await SharedPreferences.getInstance()).setString(_draftKey, jsonEncode(draft.toJson()));

  static Future<void> clear() async => (await SharedPreferences.getInstance()).remove(_draftKey);

  static Future<String> lastDropoff() async => (await SharedPreferences.getInstance()).getString(_lastDropoffKey) ?? '';

  static Future<void> rememberDropoff(String address) async {
    if (address.isNotEmpty) await (await SharedPreferences.getInstance()).setString(_lastDropoffKey, address);
  }
}

String _uuidV4() {
  final random = Random.secure();
  final bytes = List<int>.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}
