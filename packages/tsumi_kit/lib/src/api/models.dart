/// Response shapes of apps/Tsumi-BE. Money is always integer pesewas.
library;

typedef Json = Map<String, dynamic>;

DateTime? _date(Object? v) => v == null ? null : DateTime.parse(v as String);
int _int(Object? v) => v == null ? 0 : (v as num).toInt();

/// A pinned stop. The API sends coordinates as 6dp decimal strings; null unless both parse.
typedef GeoPoint = ({double lat, double lng});

GeoPoint? _point(Object? lat, Object? lng) {
  final la = double.tryParse('${lat ?? ''}'), ln = double.tryParse('${lng ?? ''}');
  return la == null || ln == null ? null : (lat: la, lng: ln);
}

class Paged<T> {
  Paged({required this.count, required this.hasNext, required this.results});

  factory Paged.fromJson(Json json, T Function(Json) item) => Paged(
        count: _int(json['count']),
        hasNext: json['next'] != null,
        results: (json['results'] as List).cast<Json>().map(item).toList(),
      );

  final int count;
  final bool hasNext;
  final List<T> results;
}

class AgentProfile {
  AgentProfile.fromJson(Json j)
      : kycStatus = j['kyc_status'] as String,
        kycRejectionReason = (j['kyc_rejection_reason'] as String?) ?? '',
        vehicleType = (j['vehicle_type'] as String?) ?? 'motorbike',
        isAvailable = (j['is_available'] as bool?) ?? false;

  final String kycStatus; // not_submitted | pending | approved | rejected
  final String kycRejectionReason;
  final String vehicleType;
  final bool isAvailable;

  bool get isVerified => kycStatus == 'approved';
}

class AgentStats {
  AgentStats.fromJson(Json j)
      : completedErrands = _int(j['completed_errands']),
        ratingsCount = _int(j['ratings_count']),
        avgRatingCenti = _int(j['avg_rating_centi']);

  final int completedErrands;
  final int ratingsCount;
  final int avgRatingCenti;
}

class AgentMe extends AgentProfile {
  AgentMe.fromJson(super.j)
      : stats = AgentStats.fromJson(j['stats'] as Json),
        super.fromJson();

  final AgentStats stats;
}

class SessionUser {
  SessionUser.fromJson(Json j)
      : id = j['id'] as String,
        email = j['email'] as String,
        firstName = (j['first_name'] as String?) ?? '',
        lastName = (j['last_name'] as String?) ?? '',
        phoneNumber = j['phone_number'] as String?,
        userType = j['user_type'] as String,
        agentProfile = j['agent_profile'] == null ? null : AgentProfile.fromJson(j['agent_profile'] as Json);

  final String id;
  final String email;
  final String firstName;
  final String lastName;
  final String? phoneNumber;
  final String userType; // customer | agent | admin
  final AgentProfile? agentProfile;

  String get initials =>
      '${firstName.isEmpty ? '' : firstName[0]}${lastName.isEmpty ? '' : lastName[0]}'.toUpperCase();
}

/// What deleting the account would mean right now.
class AccountDeletionInfo {
  AccountDeletionInfo.fromJson(Json j)
      : recoveryDays = _int(j['recovery_days']),
        deletesAt = _date(j['deletes_at'])!,
        balancePesewas = _int(j['balance_pesewas']),
        pendingWithdrawalsPesewas = _int(j['pending_withdrawals_pesewas']),
        runningErrands = [
          for (final e in (j['running_errands'] as List).cast<Json>())
            (id: e['id'] as String, title: e['title'] as String, status: e['status'] as String),
        ];

  final int recoveryDays;

  /// When it would be erased, if the person asks for it now.
  final DateTime deletesAt;
  final int balancePesewas;
  final int pendingWithdrawalsPesewas;
  final List<({String id, String title, String status})> runningErrands;
}

class PublicUser {
  PublicUser.fromJson(Json j)
      : id = j['id'] as String,
        displayName = j['display_name'] as String,
        isDeleted = (j['is_deleted'] as bool?) ?? false;

  final String id;
  final String displayName;

  /// Their account was deleted, so they can't be rated anymore.
  final bool isDeleted;
}

class ErrandEvent {
  ErrandEvent.fromJson(Json j)
      : toStatus = j['to_status'] as String,
        note = (j['note'] as String?) ?? '',
        createdAt = _date(j['created_at'])!;

  final String toStatus;
  final String note;
  final DateTime createdAt;
}

/// One place the runner goes. [position] 0 is first.
class ErrandStop {
  ErrandStop({required this.position, required this.kind, required this.address, this.point, this.note = ''});

  ErrandStop.fromJson(Json j)
      : position = _int(j['position']),
        kind = j['kind'] as String,
        address = (j['address'] as String?) ?? '',
        point = _point(j['lat'], j['lng']),
        note = (j['note'] as String?) ?? '';

  final int position;
  final String kind; // pickup | dropoff
  final String address;
  final GeoPoint? point;
  final String note;

  bool get isPickup => kind == 'pickup';
}

class Errand {
  Errand.fromJson(Json j)
      : id = j['id'] as String,
        title = j['title'] as String,
        description = (j['description'] as String?) ?? '',
        errandType = j['errand_type'] as String,
        pickupAddress = (j['pickup_address'] as String?) ?? '',
        pickupPoint = _point(j['pickup_lat'], j['pickup_lng']),
        dropoffAddress = (j['dropoff_address'] as String?) ?? '',
        dropoffPoint = _point(j['dropoff_lat'], j['dropoff_lng']),
        stops = ((j['stops'] as List?) ?? const []).cast<Json>().map(ErrandStop.fromJson).toList(),
        pricePesewas = _int(j['price_pesewas']),
        commissionPesewas = _int(j['commission_pesewas']),
        agentPayoutPesewas = _int(j['agent_payout_pesewas']),
        status = j['status'] as String,
        customer = PublicUser.fromJson(j['customer'] as Json),
        agent = j['agent'] == null ? null : PublicUser.fromJson(j['agent'] as Json),
        contactPhone = j['contact_phone'] as String?,
        isRated = (j['is_rated'] as bool?) ?? false,
        createdAt = _date(j['created_at'])!,
        acceptedAt = _date(j['accepted_at']),
        cancelReason = (j['cancel_reason'] as String?) ?? '',
        events = ((j['events'] as List?) ?? const []).cast<Json>().map(ErrandEvent.fromJson).toList();

  final String id;
  final String title;
  final String description;
  final String errandType; // pickup | delivery | shopping | custom
  final String pickupAddress;
  final GeoPoint? pickupPoint;
  final String dropoffAddress;
  final GeoPoint? dropoffPoint;
  final List<ErrandStop> stops;
  final int pricePesewas;
  final int commissionPesewas;
  final int agentPayoutPesewas;
  final String status;
  final PublicUser customer;
  final PublicUser? agent;
  final String? contactPhone;
  final bool isRated;
  final DateTime createdAt;
  final DateTime? acceptedAt;
  final String cancelReason;
  final List<ErrandEvent> events;

  String get where => dropoffAddress.isNotEmpty ? dropoffAddress : pickupAddress;

  /// Stops in route order. Errands posted before stops existed fall back to
  /// their pickup and drop-off, so every screen reads one list.
  List<ErrandStop> get route => stops.isNotEmpty
      ? stops
      : [
          if (pickupAddress.isNotEmpty) ErrandStop(position: 0, kind: 'pickup', address: pickupAddress, point: pickupPoint),
          if (dropoffAddress.isNotEmpty) ErrandStop(position: 1, kind: 'dropoff', address: dropoffAddress, point: dropoffPoint),
        ];
}

class WalletSummary {
  WalletSummary.fromJson(Json j)
      : balancePesewas = _int(j['balance_pesewas']),
        heldInEscrowPesewas = _int(j['held_in_escrow_pesewas']),
        pendingWithdrawalsPesewas = _int(j['pending_withdrawals_pesewas']),
        minDepositPesewas = _int(j['min_deposit_pesewas']),
        minWithdrawalPesewas = _int(j['min_withdrawal_pesewas']),
        errandsPaused = j['errands_paused'] as String?;

  final int balancePesewas;
  final int heldInEscrowPesewas;
  final int pendingWithdrawalsPesewas;

  /// What the API accepts now. Owners change these in the admin.
  final int minDepositPesewas;
  final int minWithdrawalPesewas;

  /// Why no errand can be posted right now. Null when it can.
  final String? errandsPaused;
}

class LedgerEntry {
  LedgerEntry.fromJson(Json j)
      : id = j['id'] as String,
        entryType = j['entry_type'] as String,
        amountPesewas = _int(j['amount_pesewas']),
        errandId = j['errand'] as String?,
        createdAt = _date(j['created_at'])!;

  final String id;
  final String entryType;
  final int amountPesewas;
  final String? errandId;
  final DateTime createdAt;
}

const entryLabels = <String, String>{
  'deposit': 'Top up',
  'escrow_hold': 'Held for errand',
  'escrow_release': 'Errand payout',
  'commission': 'Tsumi fee',
  'escrow_refund': 'Refund',
  'withdrawal_hold': 'Withdrawal',
  'withdrawal_reversal': 'Withdrawal returned',
  'payout': 'Paid out',
  'adjustment': 'Adjustment',
};

class Deposit {
  Deposit.fromJson(Json j)
      : reference = j['reference'] as String,
        amountPesewas = _int(j['amount_pesewas']),
        status = j['status'] as String,
        authorizationUrl = (j['authorization_url'] as String?) ?? '';

  final String reference;
  final int amountPesewas;
  final String status; // pending | succeeded | failed
  final String authorizationUrl;
}

class Withdrawal {
  Withdrawal.fromJson(Json j)
      : id = j['id'] as String,
        amountPesewas = _int(j['amount_pesewas']),
        network = j['network'] as String,
        momoNumber = j['momo_number'] as String,
        status = j['status'] as String,
        rejectionReason = (j['rejection_reason'] as String?) ?? '',
        createdAt = _date(j['created_at'])!;

  final String id;
  final int amountPesewas;
  final String network;
  final String momoNumber;
  final String status;
  final String rejectionReason;
  final DateTime createdAt;
}

class AppNotification {
  AppNotification.fromJson(Json j)
      : id = j['id'] as String,
        title = j['title'] as String,
        body = (j['body'] as String?) ?? '',
        errandId = j['errand'] as String?,
        readAt = _date(j['read_at']),
        createdAt = _date(j['created_at'])!;

  final String id;
  final String title;
  final String body;
  final String? errandId;
  final DateTime? readAt;
  final DateTime createdAt;
}

class NotificationPage extends Paged<AppNotification> {
  NotificationPage.fromJson(Json json)
      : unreadCount = _int(json['unread_count']),
        super(
          count: _int(json['count']),
          hasNext: json['next'] != null,
          results: (json['results'] as List).cast<Json>().map(AppNotification.fromJson).toList(),
        );

  final int unreadCount;
}

class TrustBadge {
  TrustBadge.fromJson(Json j)
      : code = j['code'] as String,
        name = j['name'] as String,
        description = (j['description'] as String?) ?? '';

  final String code;
  final String name;
  final String description;
}

List<TrustBadge> badgesFromUserBadges(List<dynamic> json) =>
    json.cast<Json>().map((ub) => TrustBadge.fromJson(ub['badge'] as Json)).toList();
