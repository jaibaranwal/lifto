import { cloudStore } from './cloud/CloudRepository';
import { localStore, type CreateDocumentInput } from './local/LocalRepository';

let currentMode: 'local' | 'cloud' = 'local';

export function setStoreMode(mode: 'local' | 'cloud'): void {
  currentMode = mode;
}

export function getStoreMode(): 'local' | 'cloud' {
  return currentMode;
}

function activeStore() {
  return currentMode === 'cloud' ? cloudStore : localStore;
}

export const dataStore = {
  listWorkspaces: () => activeStore().listWorkspaces(),
  ensureDefaultWorkspace: () => activeStore().ensureDefaultWorkspace(),
  createWorkspace: (input: Parameters<typeof localStore.createWorkspace>[0]) =>
    activeStore().createWorkspace(input),
  updateWorkspace: (
    clientId: string,
    patch: Parameters<typeof localStore.updateWorkspace>[1]
  ) => activeStore().updateWorkspace(clientId, patch),

  listProperties: (workspaceId: string) => activeStore().listProperties(workspaceId),
  getProperty: (workspaceId: string, clientId: string) =>
    activeStore().getProperty(workspaceId, clientId),
  createProperty: (input: Parameters<typeof localStore.createProperty>[0]) =>
    activeStore().createProperty(input),
  updateProperty: (
    workspaceId: string,
    clientId: string,
    patch: Parameters<typeof localStore.updateProperty>[2]
  ) => activeStore().updateProperty(workspaceId, clientId, patch),
  deleteProperty: (workspaceId: string, clientId: string) =>
    activeStore().deleteProperty(workspaceId, clientId),

  listLocations: (workspaceId: string, propertyId?: string) =>
    activeStore().listLocations(workspaceId, propertyId),
  createLocation: (input: Parameters<typeof localStore.createLocation>[0]) =>
    activeStore().createLocation(input),
  deleteLocation: (workspaceId: string, clientId: string) =>
    activeStore().deleteLocation(workspaceId, clientId),

  listAssetsWithHealth: (
    workspaceId: string,
    options?: { includePrivate?: boolean }
  ) => activeStore().listAssetsWithHealth(workspaceId, options),
  getAssetWithHealth: (workspaceId: string, clientId: string) =>
    activeStore().getAssetWithHealth(workspaceId, clientId),
  createAsset: (input: Parameters<typeof localStore.createAsset>[0]) =>
    activeStore().createAsset(input),
  updateAsset: (
    workspaceId: string,
    clientId: string,
    patch: Parameters<typeof localStore.updateAsset>[2]
  ) => activeStore().updateAsset(workspaceId, clientId, patch),
  deleteAsset: (workspaceId: string, clientId: string) =>
    activeStore().deleteAsset(workspaceId, clientId),

  listPlannedPurchases: (workspaceId: string) =>
    activeStore().listPlannedPurchases(workspaceId),
  createPlannedPurchase: (input: Parameters<typeof localStore.createPlannedPurchase>[0]) =>
    activeStore().createPlannedPurchase(input),
  updatePlannedPurchase: (
    workspaceId: string,
    clientId: string,
    patch: Parameters<typeof localStore.updatePlannedPurchase>[2]
  ) => activeStore().updatePlannedPurchase(workspaceId, clientId, patch),
  deletePlannedPurchase: (workspaceId: string, clientId: string) =>
    activeStore().deletePlannedPurchase(workspaceId, clientId),

  listPurchases: (workspaceId: string) => activeStore().listPurchases(workspaceId),
  getPurchase: (workspaceId: string, clientId: string) =>
    activeStore().getPurchase(workspaceId, clientId),
  createPurchase: (input: Parameters<typeof localStore.createPurchase>[0]) =>
    activeStore().createPurchase(input),
  updatePurchase: (
    workspaceId: string,
    clientId: string,
    patch: Parameters<typeof localStore.updatePurchase>[2]
  ) => activeStore().updatePurchase(workspaceId, clientId, patch),

  listDocuments: (workspaceId: string) => activeStore().listDocuments(workspaceId),
  getDocument: (workspaceId: string, clientId: string) =>
    activeStore().getDocument(workspaceId, clientId),
  getDocumentBlobs: (documentClientId: string) =>
    currentMode === 'local' ? localStore.getDocumentBlobs(documentClientId) : Promise.resolve(null),
  getDocumentDownloadUrl: (
    workspaceId: string,
    clientId: string,
    variant: 'original' | 'preview' | 'thumbnail' = 'original',
    disposition: 'inline' | 'attachment' = 'inline'
  ) => cloudStore.getDocumentDownloadUrl(workspaceId, clientId, variant, disposition),
  createDocument: (input: CreateDocumentInput) => activeStore().createDocument(input),
  verifyDocumentIntegrity: (workspaceId: string, clientId: string) =>
    activeStore().verifyDocumentIntegrity(workspaceId, clientId),
  clearDocumentExtractedText: (workspaceId: string, clientId: string) =>
    activeStore().clearDocumentExtractedText(workspaceId, clientId),
  updateDocumentLinks: (
    workspaceId: string,
    clientId: string,
    links: Parameters<typeof localStore.updateDocumentLinks>[2]
  ) => activeStore().updateDocumentLinks(workspaceId, clientId, links),
  deleteDocument: (workspaceId: string, clientId: string) =>
    activeStore().deleteDocument(workspaceId, clientId),

  listCoverages: (workspaceId: string, assetId?: string) =>
    activeStore().listCoverages(workspaceId, assetId),
  createCoverage: (input: Parameters<typeof localStore.createCoverage>[0]) =>
    activeStore().createCoverage(input),
  deleteCoverage: (workspaceId: string, clientId: string) =>
    activeStore().deleteCoverage(workspaceId, clientId),

  listMaintenancePlans: (workspaceId: string) =>
    activeStore().listMaintenancePlans(workspaceId),
  createMaintenancePlan: (input: Parameters<typeof localStore.createMaintenancePlan>[0]) =>
    activeStore().createMaintenancePlan(input),
  deleteMaintenancePlan: (workspaceId: string, clientId: string) =>
    activeStore().deleteMaintenancePlan(workspaceId, clientId),

  listServiceLogs: (workspaceId: string) => activeStore().listServiceLogs(workspaceId),
  createServiceLog: (input: Parameters<typeof localStore.createServiceLog>[0]) =>
    activeStore().createServiceLog(input),

  listTimelineEvents: (workspaceId: string, assetId?: string) =>
    activeStore().listTimelineEvents(workspaceId, assetId),
  listAuditLogs: (workspaceId: string, entityId?: string) =>
    activeStore().listAuditLogs(workspaceId, entityId),
  searchWorkspace: (
    workspaceId: string,
    rawQuery: string,
    options?: { includePrivate?: boolean }
  ) =>
    currentMode === 'cloud'
      ? cloudStore.searchWorkspace(workspaceId, rawQuery)
      : localStore.searchWorkspace(workspaceId, rawQuery, options),

  clearAllLocalData: () => localStore.clearAllLocalData(),
};
