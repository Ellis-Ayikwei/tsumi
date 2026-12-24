"use client";

import {
  ArrowCounterClockwise as ArrowCounterClockwiseBase,
  ArrowDownLeft as ArrowDownLeftBase,
  ArrowLeft as ArrowLeftBase,
  ArrowUpRight as ArrowUpRightBase,
  Bag as BagBase,
  Bell as BellBase,
  Briefcase as BriefcaseBase,
  Camera as CameraBase,
  CaretDown as CaretDownBase,
  CaretLeft as CaretLeftBase,
  CaretRight as CaretRightBase,
  CaretUp as CaretUpBase,
  ChatCircle as ChatCircleBase,
  Check as CheckBase,
  CheckCircle as CheckCircleBase,
  CircleNotch as CircleNotchBase,
  Clock as ClockBase,
  ClockCounterClockwise as ClockCounterClockwiseBase,
  Crosshair as CrosshairBase,
  EnvelopeSimple as EnvelopeSimpleBase,
  Eye as EyeBase,
  EyeSlash as EyeSlashBase,
  Headset as HeadsetBase,
  Heart as HeartBase,
  Hourglass as HourglassBase,
  House as HouseBase,
  Image as ImageBase,
  ListChecks as ListChecksBase,
  LockSimple as LockSimpleBase,
  MagnifyingGlass as MagnifyingGlassBase,
  MapPin as MapPinBase,
  MapTrifold as MapTrifoldBase,
  Medal as MedalBase,
  Microphone as MicrophoneBase,
  MicrophoneSlash as MicrophoneSlashBase,
  Moon as MoonBase,
  Moped as MopedBase,
  NavigationArrow as NavigationArrowBase,
  Package as PackageBase,
  PaperPlaneTilt as PaperPlaneTiltBase,
  Path as PathBase,
  Pause as PauseBase,
  PencilSimple as PencilSimpleBase,
  Phone as PhoneBase,
  PhoneDisconnect as PhoneDisconnectBase,
  Play as PlayBase,
  Plus as PlusBase,
  RadioButton as RadioButtonBase,
  SealCheck as SealCheckBase,
  Shield as ShieldBase,
  ShieldCheck as ShieldCheckBase,
  ShieldWarning as ShieldWarningBase,
  SignOut as SignOutBase,
  SquaresFour as SquaresFourBase,
  Star as StarBase,
  Stop as StopBase,
  Sun as SunBase,
  Target as TargetBase,
  Trash as TrashBase,
  Tray as TrayBase,
  TrendUp as TrendUpBase,
  User as UserBase,
  Users as UsersBase,
  Wallet as WalletBase,
  Warning as WarningBase,
  WarningCircle as WarningCircleBase,
  WifiHigh as WifiHighBase,
  WifiSlash as WifiSlashBase,
  X as XBase,
  XCircle as XCircleBase,
  type Icon,
  type IconProps,
  type IconWeight,
} from "@phosphor-icons/react";

// Every icon in the customer, agent and marketing apps comes from here, so weight and set stay
// consistent. Objects and states are solid; arrows and marks are heavy lines.
const withWeight = (Base: Icon, weight: IconWeight) =>
  function TsumiIcon(props: IconProps) {
    return <Base weight={weight} {...props} />;
  };

export const AlertCircle = withWeight(WarningCircleBase, "fill");
export const AlertTriangle = withWeight(WarningBase, "fill");
export const Award = withWeight(MedalBase, "fill");
export const BadgeCheck = withWeight(SealCheckBase, "fill");
export const Bell = withWeight(BellBase, "fill");
export const Bike = withWeight(MopedBase, "fill");
export const Briefcase = withWeight(BriefcaseBase, "fill");
export const Camera = withWeight(CameraBase, "fill");
export const CheckCircle2 = withWeight(CheckCircleBase, "fill");
export const CircleDot = withWeight(RadioButtonBase, "fill");
export const Clock = withWeight(ClockBase, "fill");
export const Eye = withWeight(EyeBase, "fill");
export const EyeOff = withWeight(EyeSlashBase, "fill");
export const Headset = withWeight(HeadsetBase, "fill");
export const Heart = withWeight(HeartBase, "fill");
export const Home = withWeight(HouseBase, "fill");
export const Hourglass = withWeight(HourglassBase, "fill");
export const ImageIcon = withWeight(ImageBase, "fill");
export const Inbox = withWeight(TrayBase, "fill");
export const Lock = withWeight(LockSimpleBase, "fill");
export const Mail = withWeight(EnvelopeSimpleBase, "fill");
export const Map = withWeight(MapTrifoldBase, "fill");
export const MapPin = withWeight(MapPinBase, "fill");
export const MessageCircle = withWeight(ChatCircleBase, "fill");
export const Mic = withWeight(MicrophoneBase, "fill");
export const MicOff = withWeight(MicrophoneSlashBase, "fill");
export const Moon = withWeight(MoonBase, "fill");
export const Navigation = withWeight(NavigationArrowBase, "fill");
export const Package = withWeight(PackageBase, "fill");
export const Pause = withWeight(PauseBase, "fill");
export const Pencil = withWeight(PencilSimpleBase, "fill");
export const Phone = withWeight(PhoneBase, "fill");
export const PhoneOff = withWeight(PhoneDisconnectBase, "fill");
export const Play = withWeight(PlayBase, "fill");
export const Send = withWeight(PaperPlaneTiltBase, "fill");
export const Shield = withWeight(ShieldBase, "fill");
export const ShieldAlert = withWeight(ShieldWarningBase, "fill");
export const ShieldCheck = withWeight(ShieldCheckBase, "fill");
export const ShoppingBag = withWeight(BagBase, "fill");
export const SquaresFour = withWeight(SquaresFourBase, "fill");
export const Star = withWeight(StarBase, "fill");
export const Stop = withWeight(StopBase, "fill");
export const Sun = withWeight(SunBase, "fill");
export const Trash = withWeight(TrashBase, "fill");
export const User = withWeight(UserBase, "fill");
export const Users = withWeight(UsersBase, "fill");
export const Wallet = withWeight(WalletBase, "fill");
export const XCircle = withWeight(XCircleBase, "fill");

export const ArrowDownLeft = withWeight(ArrowDownLeftBase, "bold");
export const ArrowLeft = withWeight(ArrowLeftBase, "bold");
export const ArrowUpRight = withWeight(ArrowUpRightBase, "bold");
export const Check = withWeight(CheckBase, "bold");
export const ChevronDown = withWeight(CaretDownBase, "bold");
export const ChevronLeft = withWeight(CaretLeftBase, "bold");
export const ChevronRight = withWeight(CaretRightBase, "bold");
export const ChevronUp = withWeight(CaretUpBase, "bold");
export const Crosshair = withWeight(CrosshairBase, "bold");
export const History = withWeight(ClockCounterClockwiseBase, "bold");
export const ListChecks = withWeight(ListChecksBase, "bold");
export const Loader2 = withWeight(CircleNotchBase, "bold");
export const LogOut = withWeight(SignOutBase, "bold");
export const Plus = withWeight(PlusBase, "bold");
export const RotateCcw = withWeight(ArrowCounterClockwiseBase, "bold");
export const Route = withWeight(PathBase, "bold");
export const Search = withWeight(MagnifyingGlassBase, "bold");
export const Target = withWeight(TargetBase, "bold");
export const TrendingUp = withWeight(TrendUpBase, "bold");
export const Wifi = withWeight(WifiHighBase, "bold");
export const WifiOff = withWeight(WifiSlashBase, "bold");
export const X = withWeight(XBase, "bold");
