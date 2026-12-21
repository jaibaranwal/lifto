export const ASSET_CATEGORIES = [
  'electronics',
  'appliance',
  'furniture',
  'vehicle',
  'tools',
  'camera-personal',
  'collectible',
  'other',
] as const;

export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  electronics: 'Electronics & Devices',
  appliance: 'Home Appliances',
  furniture: 'Furniture & Decor',
  vehicle: 'Vehicles',
  tools: 'Tools & Hardware',
  'camera-personal': 'Cameras & Personal Gear',
  collectible: 'Collectibles & Valuables',
  other: 'Other',
};

export const ASSET_LIFECYCLE_STATES = [
  'owned',
  'in-maintenance',
  'in-repair',
  'transferred',
  'sold',
  'disposed',
  'returned',
  'replaced',
] as const;

export type AssetLifecycleState = (typeof ASSET_LIFECYCLE_STATES)[number];

export const TERMINAL_LIFECYCLE_STATES: ReadonlySet<AssetLifecycleState> = new Set([
  'transferred',
  'sold',
  'disposed',
  'returned',
  'replaced',
]);

export const LIFECYCLE_LABELS: Record<AssetLifecycleState, string> = {
  owned: 'Owned',
  'in-maintenance': 'In Maintenance',
  'in-repair': 'In Repair',
  transferred: 'Transferred',
  sold: 'Sold',
  disposed: 'Disposed',
  returned: 'Returned',
  replaced: 'Replaced',
};

export const PROPERTY_TYPES = [
  'primary-home',
  'second-home',
  'rental',
  'office',
  'vehicle-garage',
  'other',
] as const;

export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  'primary-home': 'Primary Home',
  'second-home': 'Second Home',
  rental: 'Rental Property',
  office: 'Home Office / Studio',
  'vehicle-garage': 'Garage / Fleet',
  other: 'Other',
};

export const LOCATION_KINDS = [
  'floor',
  'room',
  'zone',
  'storage',
  'outdoor',
  'custom',
] as const;

export type LocationKind = (typeof LOCATION_KINDS)[number];

export const LOCATION_KIND_LABELS: Record<LocationKind, string> = {
  floor: 'Floor',
  room: 'Room',
  zone: 'Zone',
  storage: 'Storage / Closet',
  outdoor: 'Balcony / Garden',
  custom: 'Custom Space',
};

export const DOCUMENT_TYPES = [
  'invoice',
  'warranty-card',
  'manual',
  'insurance',
  'service-receipt',
  'condition-photo',
  'other',
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  invoice: 'Invoice / Receipt',
  'warranty-card': 'Warranty Card',
  manual: 'User Manual',
  insurance: 'Insurance Policy',
  'service-receipt': 'Service Receipt',
  'condition-photo': 'Condition Photo',
  other: 'Other Document',
};

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
] as const;

export type AllowedDocumentMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_RAW_TEXT_CHARS = 65_536; // 64 KB

export const COVERAGE_KINDS = [
  'manufacturer-warranty',
  'extended-warranty',
  'return-window',
  'insurance-policy',
  'service-contract',
] as const;

export type CoverageKind = (typeof COVERAGE_KINDS)[number];

export const COVERAGE_KIND_LABELS: Record<CoverageKind, string> = {
  'manufacturer-warranty': 'Manufacturer Warranty',
  'extended-warranty': 'Extended Warranty',
  'return-window': 'Return Window',
  'insurance-policy': 'Insurance Coverage',
  'service-contract': 'Service Contract / AMC',
};

export const SERVICE_LOG_TYPES = [
  'maintenance',
  'repair',
  'warranty-claim',
  'inspection',
  'upgrade',
  'renovation',
] as const;

export type ServiceLogType = (typeof SERVICE_LOG_TYPES)[number];

export const SERVICE_LOG_TYPE_LABELS: Record<ServiceLogType, string> = {
  maintenance: 'Scheduled Maintenance',
  repair: 'Repair',
  'warranty-claim': 'Warranty Claim',
  inspection: 'Inspection',
  upgrade: 'Upgrade / Parts',
  renovation: 'Property Renovation',
};

export const DEFAULT_HEALTH_THRESHOLDS = {
  warrantyExpiringDays: 30,
  returnWindowAlertDays: 7,
  serviceDueSoonDays: 14,
} as const;

export const SUPPORTED_CURRENCIES = [
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', minorDigits: 2 },
  { code: 'USD', symbol: '$', name: 'US Dollar', minorDigits: 2 },
  { code: 'EUR', symbol: '€', name: 'Euro', minorDigits: 2 },
  { code: 'GBP', symbol: '£', name: 'British Pound', minorDigits: 2 },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', minorDigits: 2 },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', minorDigits: 2 },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', minorDigits: 2 },
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number]['code'];

export const WORKSPACE_ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

export function hasMinRole(actual: WorkspaceRole, required: WorkspaceRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

export const PLAN_TIERS = ['local-free', 'cloud-individual', 'household-plus'] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export const REMINDER_KINDS = [
  'warranty-ending',
  'return-window-ending',
  'service-due',
  'repair-followup',
  'document-attention',
  'household-task',
] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

