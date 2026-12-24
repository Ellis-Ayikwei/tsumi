export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type UserType = "customer" | "agent" | "admin";
export type VehicleType = "walking" | "bicycle" | "motorbike" | "car";
export type KycStatus = "not_submitted" | "pending" | "approved" | "rejected";
export type ErrandStatus =
  | "open"
  | "accepted"
  | "in_progress"
  | "delivered"
  | "completed"
  | "disputed"
  | "cancelled"
  | "refunded";

export type Area =
  | "errands"
  | "disputes"
  | "runners"
  | "users"
  | "money"
  | "balances"
  | "service_areas"
  | "announcements";
export type Level = "see" | "manage";
/** What a staff member may do. An area that is missing is closed to them. */
export type Access = Partial<Record<Area, Level>>;

export interface Staff {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  is_owner: boolean;
  access: Access;
  is_active: boolean;
  // False until they open their link and choose a password.
  has_joined: boolean;
  date_joined: string;
}

export type Queue = "errands" | "disputes" | "runners" | "withdrawals" | "topups";

export interface Me extends Staff {
  // How much needs a person. Only the queues this person may open.
  waiting: Partial<Record<Queue, number>>;
  unread_notifications: number;
  // What customers are told while no new errands are taken. Null when they are.
  errands_paused: string | null;
}

export interface SignInLink {
  uid: string;
  token: string;
}

export interface SessionUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  user_type: UserType;
  is_staff: boolean;
}

export interface AgentProfile {
  kyc_status: KycStatus;
  kyc_rejection_reason: string;
  kyc_submitted_at: string | null;
  kyc_reviewed_at: string | null;
  id_type: string;
  id_number: string;
  vehicle_type: VehicleType;
  is_available: boolean;
  has_id_document: boolean;
  has_selfie: boolean;
}

export type AccountState = "active" | "suspended" | "leaving" | "deleted";

export interface AccountDeletion {
  created_at: string;
  due_at: string;
  // Null until everything personal is erased.
  done_at: string | null;
  // Staff started it, so only staff can take it back.
  by_staff: boolean;
  // On the person's own page: what has to be settled first, once the time is up.
  held_up_by?: string;
}

export interface AdminUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone_number: string | null;
  user_type: UserType;
  state: AccountState;
  deletion: AccountDeletion | null;
  is_staff: boolean;
  date_joined: string;
  last_login: string | null;
  agent_profile: AgentProfile | null;
  // Null for staff who may not see it.
  balance_pesewas: number | null;
  completed_errands: number;
  active_errands: number;
  avg_rating_centi: number | null;
}

export interface RunnerOption {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone_number: string | null;
  vehicle_type: VehicleType;
  is_available: boolean;
  active_errands: number;
  completed_errands: number;
  avg_rating_centi: number | null;
}

export interface AdminUserDetail extends AdminUser {
  badges: string[];
  stats?: { completed_errands: number; ratings_count: number; avg_rating_centi: number };
  as_customer: { posted: number; completed: number; spent_pesewas: number };
}

export interface UserRef {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone_number: string | null;
  user_type: UserType;
}

export type ErrandType = "pickup" | "delivery" | "shopping" | "custom";
export type StopKind = "pickup" | "dropoff";

export interface AdminErrand {
  id: string;
  title: string;
  errand_type: ErrandType;
  status: ErrandStatus;
  price_pesewas: number;
  commission_pesewas: number;
  agent_payout_pesewas: number;
  commission_bps: number;
  customer: UserRef;
  agent: UserRef | null;
  escrow_status: "held" | "released" | "refunded" | null;
  pickup_address: string;
  dropoff_address: string;
  // In route order. Empty on errands posted before stops existed.
  stops: { position: number; kind: StopKind; address: string; lat: string | null; lng: string | null; note: string }[];
  scheduled_for: string | null;
  created_at: string;
  // Sent back with an edit, so nobody overwrites a change they haven't seen.
  updated_at: string;
  accepted_at: string | null;
  started_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}

export interface LedgerEntry {
  id: string;
  transfer_id: string;
  entry_type: string;
  amount_pesewas: number;
  balance_after_pesewas: number;
  wallet_kind: string;
  wallet_owner_email: string | null;
  // Null when the system did it, such as a top-up Paystack confirmed.
  actor_email: string | null;
  errand: string | null;
  memo: string;
  created_at: string;
}

export interface AdminErrandDetail extends AdminErrand {
  description: string;
  events: { from_status: string; to_status: string; note: string; actor_email: string | null; created_at: string }[];
  escrow: { amount_pesewas: number; status: string; settled_at: string | null } | null;
  ledger: LedgerEntry[];
  // Null until the customer leaves one, and for staff who may not see users.
  review: Review | null;
  // These three are null without a dispute, and for staff who may not see disputes.
  dispute: DisputeDetail | null;
  chat: ChatLine[] | null;
  track_record: { customer: TrackRecord; runner: TrackRecord & { avg_rating_centi: number } } | null;
}

export interface TrackRecord {
  completed: number;
  disputes: number;
}

export interface ChatLine {
  id: string;
  from_runner: boolean;
  kind: "text" | "photo" | "voice" | "call";
  body: string;
  file_url: string | null; // Works for one to two hours.
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  call_status: "" | "ringing" | "active" | "ended" | "missed" | "declined" | "busy";
  created_at: string;
  answered_at: string | null;
  ended_at: string | null;
}

export interface Review {
  id: string;
  stars: number;
  comment: string;
  runner: UserRef;
  customer: UserRef;
  errand: string;
  errand_title: string;
  created_at: string;
  // Set when staff took it out: it no longer counts in the runner's rating.
  removed_at: string | null;
}

/** One thing a staff member did, or a note they left for the others. */
export interface StaffAction {
  id: string;
  staff: UserRef | null;
  action: string;
  label: string;
  user: UserRef | null;
  errand: string | null;
  errand_title: string | null;
  text: string;
  created_at: string;
}

export type DisputeReason = "not_delivered" | "damaged" | "agent_no_show" | "overcharged" | "other";
export type Resolution = "refund_customer" | "release_agent" | "split";

export interface DisputeDetail {
  id: string;
  opened_by: UserRef;
  reason: DisputeReason;
  description: string;
  status: "open" | "resolved";
  resolution: "" | Resolution;
  // What the customer got back in a split.
  refund_pesewas: number | null;
  resolution_note: string;
  resolved_by_email: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface AdminDispute extends DisputeDetail {
  errand: AdminErrand;
}

export interface AdminDeposit {
  id: string;
  user: UserRef;
  reference: string;
  amount_pesewas: number;
  status: "pending" | "succeeded" | "failed";
  failure_reason: string;
  created_at: string;
  paid_at: string | null;
}

export interface DepositCheck {
  deposit: AdminDeposit;
  // Paystack's own words. The amount is in the smallest unit of the currency.
  paystack: { status: string | null; amount: number | null; currency: string | null };
}

export interface BooksCheck {
  wallets_off: number;
  escrow: { balance_pesewas: number; owed: number };
  payouts: { balance_pesewas: number; owed: number };
}

export interface AdminWithdrawal {
  id: string;
  user: UserRef;
  balance_pesewas: number;
  amount_pesewas: number;
  network: string;
  momo_number: string;
  status: "pending" | "paid" | "rejected";
  payout_reference: string;
  rejection_reason: string;
  reviewed_by_email: string | null;
  // When staff last changed the person's name, email or phone, if that was in the past week.
  details_changed_at: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface TrustBadge {
  id: string;
  code: string;
  name: string;
  description: string;
  icon: string;
  is_manual: boolean;
}

/** A part is null for staff who may not see its area. */
export interface AdminStats {
  errands_by_status: Partial<Record<ErrandStatus, number>> | null;
  money: {
    escrow_held_pesewas: number;
    platform_balance_pesewas: number;
    payout_clearing_pesewas: number;
    last_30_days: { completed_errands: number; gmv_pesewas: number; commission_pesewas: number };
    all_time: {
      completed_errands: number;
      earned_by_runners_pesewas: number;
      active_runners: number;
      verified_runners: number;
      // Hundredths of a star; null until the first rating.
      avg_rating_centi: number | null;
      ratings_count: number;
    };
  } | null;
  people: { customers: number; agents: number; suspended: number; leaving: number; new_last_30d: number } | null;
}

/** A part is null for staff who may not see its area. Each holds the first few that match. */
export interface SearchResults {
  people: UserRef[] | null;
  errands: AdminErrand[] | null;
  topups: AdminDeposit[] | null;
  withdrawals: AdminWithdrawal[] | null;
}

export type FigureName =
  | "posted"
  | "completed"
  | "cancelled"
  | "sales_pesewas"
  | "fees_pesewas"
  | "topups_pesewas"
  | "withdrawals_pesewas"
  | "new_customers"
  | "new_runners";

/** Whatever the viewer may not see is left out. */
export interface Report {
  from: string;
  to: string;
  step: "day" | "week" | "month";
  // The first day of each step. Every series has one number per step.
  steps: string[];
  // `before` is the total of the same number of days before.
  figures: Partial<Record<FigureName, { series: number[]; total: number; before: number }>>;
  // How long half of the errands took at most. Null when there were none.
  minutes?: { waited: number | null; worked: number | null };
  by_type?: Partial<Record<ErrandType, number>>;
  reviews?: { count: number; avg_centi: number | null };
  top_runners?: Ranked[];
  top_customers?: Ranked[];
}

export interface Ranked {
  user: UserRef;
  errands: number;
  amount_pesewas: number;
}

export interface StaffNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  errand: string | null;
  read_at: string | null;
  created_at: string;
}

export interface Rules {
  // 0 until an owner saves a change for the first time.
  version: number;
  commission_bps: number;
  min_errand_price_pesewas: number;
  max_errand_price_pesewas: number;
  min_deposit_pesewas: number;
  max_deposit_pesewas: number;
  min_withdrawal_pesewas: number;
  max_active_errands: number;
  accepting_errands: boolean;
  pause_note: string;
  changed_by_email: string | null;
  created_at: string | null;
}

export interface PlatformSettings {
  rules: Rules;
  history: Rules[];
  services: { payments: boolean; email: boolean; calls: boolean; files: boolean };
}

export type ServiceAreaKind = "region" | "city" | "zone";
export type ServiceAreaStatus = "active" | "inactive" | "no_service";

export interface ServiceArea {
  id: string;
  name: string;
  kind: ServiceAreaKind;
  status: ServiceAreaStatus;
  note: string;
  // GeoJSON MultiPolygon, simplified to 5 decimal places (about 1 m).
  geometry: { type: "MultiPolygon"; coordinates: number[][][][] } | null;
  created_at: string;
  updated_at: string;
}
