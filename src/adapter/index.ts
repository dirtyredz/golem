/**
 * Agent-facing barrel. Everything above the adapter imports from HERE and only here.
 *
 * Deliberately NOT re-exported: `labels.ts` (the forward minter — takes real names as input) and
 * `groundtruth.ts` (the reverse view — returns real names). Those are imported by explicit path
 * from `src/mc/`, `src/probe/`, `src/watch/`, and the composition root, and the lint config blocks
 * every other module from doing so.
 */

export type { GameAdapter, InspectTarget } from "./adapter.js";
export type {
  ActionKind,
  ActionOptions,
  ActionRequest,
  ActionResult,
  FailureReason,
  InteractTarget,
  MoveControls,
  NavTarget,
  ObservedEffect,
} from "./actions.js";
export type {
  CapabilityDeclaration,
  ObservationCapabilities,
  StatDeclaration,
  TeachingCapabilities,
} from "./capabilities.js";
export type {
  AdapterEvent,
  DamageSource,
  EventKind,
  EventListener,
  Unsubscribe,
} from "./events.js";
export type { BlockFace, BlockPos, LocalVolume, Orientation, Vec3 } from "./geometry.js";
export type {
  ActionHandle,
  AttributeId,
  AttributeReading,
  BlockTypeId,
  CauseId,
  ContainerHandle,
  EntityHandle,
  EntityTypeId,
  EquipSlotId,
  ItemTypeId,
  OpaqueId,
  OpaqueKind,
  SignalId,
  StatId,
  StatReading,
  TeachingId,
} from "./ids.js";
export type { NavigationCosts, NavigationPenalty } from "./navigation.js";
export { EMPTY_NAVIGATION_COSTS } from "./navigation.js";
export type {
  BlockObservation,
  CombineSurface,
  ContainerView,
  EntityObservation,
  EquipmentSlot,
  HudState,
  Inspection,
  InventorySlot,
  InventoryState,
  ItemStack,
  ObservationBounds,
  ObservationQuery,
  SelfState,
  Snapshot,
} from "./observation.js";
export type { BlockLayout, ItemPattern, TeachingContent, TeachingItem } from "./teaching.js";
