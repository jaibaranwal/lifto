import type {
  AssetRecord,
  AuditLogRecord,
  CoverageRecord,
  DocumentRecord,
  LocationRecord,
  MaintenancePlanRecord,
  PlannedPurchaseRecord,
  PropertyRecord,
  PurchaseRecord,
  ServiceLogRecord,
  TimelineEventRecord,
  WorkspaceRecord,
} from '@lifto/shared';
import { apiClient, getApiErrorMessage } from '../../api/client';
import type {
  AssetWithHealth,
  CreateDocumentInput,
  GlobalSearchResult,
  LocalDataStore,
} from '../local/LocalRepository';

export class CloudDataStore {
  async listWorkspaces(): Promise<WorkspaceRecord[]> {
    const res = await apiClient.get<{ data: WorkspaceRecord[] }>('/workspaces');
    return res.data.data;
  }

  async ensureDefaultWorkspace(): Promise<WorkspaceRecord> {
    const list = await this.listWorkspaces();
    if (list.length > 0) return list[0];
    return this.createWorkspace({
      name: 'My Cloud Household',
      type: 'household',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    });
  }

  async createWorkspace(input: {
    clientId?: string;
    name: string;
    type?: 'personal' | 'household';
    currency?: string;
    locale?: string;
    timezone?: string;
  }): Promise<WorkspaceRecord> {
    const res = await apiClient.post<{ data: WorkspaceRecord }>('/workspaces', input);
    return res.data.data;
  }

  async updateWorkspace(
    clientId: string,
    patch: Partial<Pick<WorkspaceRecord, 'name' | 'type' | 'currency' | 'locale' | 'timezone' | 'settings'>>
  ): Promise<WorkspaceRecord> {
    const res = await apiClient.patch<{ data: WorkspaceRecord }>(`/workspaces/${clientId}`, patch);
    return res.data.data;
  }

  async listProperties(workspaceId: string): Promise<PropertyRecord[]> {
    const res = await apiClient.get<{ data: PropertyRecord[] }>(
      `/workspaces/${workspaceId}/properties`
    );
    return res.data.data;
  }

  async getProperty(workspaceId: string, clientId: string): Promise<PropertyRecord | null> {
    const list = await this.listProperties(workspaceId);
    return list.find((p) => p.clientId === clientId) ?? null;
  }

  async createProperty(input: Parameters<LocalDataStore['createProperty']>[0]): Promise<PropertyRecord> {
    const res = await apiClient.post<{ data: PropertyRecord }>(
      `/workspaces/${input.workspaceId}/properties`,
      input
    );
    return res.data.data;
  }

  async updateProperty(
    workspaceId: string,
    clientId: string,
    patch: Partial<Pick<PropertyRecord, 'name' | 'type' | 'address' | 'notes'>>
  ): Promise<PropertyRecord> {
    const res = await apiClient.patch<{ data: PropertyRecord }>(
      `/workspaces/${workspaceId}/properties/${clientId}`,
      patch
    );
    return res.data.data;
  }

  async deleteProperty(workspaceId: string, clientId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/properties/${clientId}`);
  }

  async listLocations(workspaceId: string, propertyId?: string): Promise<LocationRecord[]> {
    const res = await apiClient.get<{ data: LocationRecord[] }>(
      `/workspaces/${workspaceId}/locations`,
      { params: propertyId ? { propertyId } : undefined }
    );
    return res.data.data;
  }

  async createLocation(input: Parameters<LocalDataStore['createLocation']>[0]): Promise<LocationRecord> {
    const res = await apiClient.post<{ data: LocationRecord }>(
      `/workspaces/${input.workspaceId}/properties/${input.propertyId}/locations`,
      input
    );
    return res.data.data;
  }

  async deleteLocation(workspaceId: string, clientId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/locations/${clientId}`);
  }

  async listAssetsWithHealth(
    workspaceId: string,
    options?: { includePrivate?: boolean }
  ): Promise<AssetWithHealth[]> {
    const res = await apiClient.get<{ data: AssetWithHealth[] }>(
      `/workspaces/${workspaceId}/assets`,
      {
        params: {
          limit: 100,
          includePrivate: options?.includePrivate === false ? 'false' : 'true',
        },
      }
    );
    return res.data.data;
  }

  async getAssetWithHealth(workspaceId: string, clientId: string): Promise<AssetWithHealth | null> {
    try {
      const res = await apiClient.get<{ data: AssetWithHealth }>(
        `/workspaces/${workspaceId}/assets/${clientId}`
      );
      return res.data.data;
    } catch {
      return null;
    }
  }

  async createAsset(
    input: Omit<
      AssetRecord,
      'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'version' | 'syncState' | 'locationHistory'
    > & { clientId?: string }
  ): Promise<AssetRecord> {
    const res = await apiClient.post<{ data: { asset: AssetRecord } }>(
      `/workspaces/${input.workspaceId}/assets`,
      input
    );
    return res.data.data.asset;
  }

  async updateAsset(
    workspaceId: string,
    clientId: string,
    patch: Partial<AssetRecord>
  ): Promise<AssetRecord> {
    const res = await apiClient.patch<{ data: { asset: AssetRecord } }>(
      `/workspaces/${workspaceId}/assets/${clientId}`,
      patch
    );
    return res.data.data.asset;
  }

  async deleteAsset(workspaceId: string, clientId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/assets/${clientId}`);
  }

  async listPlannedPurchases(workspaceId: string): Promise<PlannedPurchaseRecord[]> {
    const res = await apiClient.get<{ data: PlannedPurchaseRecord[] }>(
      `/workspaces/${workspaceId}/planned`
    );
    return res.data.data;
  }

  async createPlannedPurchase(
    input: Parameters<LocalDataStore['createPlannedPurchase']>[0]
  ): Promise<PlannedPurchaseRecord> {
    const res = await apiClient.post<{ data: PlannedPurchaseRecord }>(
      `/workspaces/${input.workspaceId}/planned`,
      input
    );
    return res.data.data;
  }

  async updatePlannedPurchase(
    workspaceId: string,
    clientId: string,
    patch: Partial<PlannedPurchaseRecord>
  ): Promise<PlannedPurchaseRecord> {
    const res = await apiClient.patch<{ data: PlannedPurchaseRecord }>(
      `/workspaces/${workspaceId}/planned/${clientId}`,
      patch
    );
    return res.data.data;
  }

  async deletePlannedPurchase(workspaceId: string, clientId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/planned/${clientId}`);
  }

  async listPurchases(workspaceId: string): Promise<PurchaseRecord[]> {
    const res = await apiClient.get<{ data: PurchaseRecord[] }>(
      `/workspaces/${workspaceId}/purchases`
    );
    return res.data.data;
  }

  async getPurchase(workspaceId: string, clientId: string): Promise<PurchaseRecord | null> {
    const list = await this.listPurchases(workspaceId);
    return list.find((p) => p.clientId === clientId) ?? null;
  }

  async updatePurchase(
    workspaceId: string,
    clientId: string,
    patch: Partial<PurchaseRecord>
  ): Promise<PurchaseRecord> {
    const res = await apiClient.patch<{ data: PurchaseRecord }>(
      `/workspaces/${workspaceId}/purchases/${clientId}`,
      patch
    );
    return res.data.data;
  }

  async createPurchase(
    input: Omit<PurchaseRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'version'> & {
      clientId?: string;
    }
  ): Promise<PurchaseRecord> {
    const res = await apiClient.post<{ data: PurchaseRecord }>(
      `/workspaces/${input.workspaceId}/purchases`,
      input
    );
    return res.data.data;
  }

  async listDocuments(workspaceId: string): Promise<DocumentRecord[]> {
    const res = await apiClient.get<{ data: DocumentRecord[] }>(
      `/workspaces/${workspaceId}/documents`
    );
    return res.data.data;
  }

  async getDocument(workspaceId: string, clientId: string): Promise<DocumentRecord | null> {
    const list = await this.listDocuments(workspaceId);
    return list.find((d) => d.clientId === clientId) ?? null;
  }

  async getDocumentDownloadUrl(
    workspaceId: string,
    clientId: string,
    variant: 'original' | 'preview' | 'thumbnail' = 'original',
    disposition: 'inline' | 'attachment' = 'inline'
  ): Promise<{ url: string; expiresAt: string }> {
    const res = await apiClient.get<{ url: string; expiresAt: string }>(
      `/workspaces/${workspaceId}/documents/${clientId}/download-url`,
      { params: { variant, disposition } }
    );
    return res.data;
  }

  async createDocument(input: CreateDocumentInput): Promise<DocumentRecord> {
    const fd = new FormData();
    if (input.clientId) fd.append('clientId', input.clientId);
    fd.append('documentType', input.documentType);
    if (input.sha256) fd.append('sha256', input.sha256);
    if (input.assetIds?.length) fd.append('assetIds', JSON.stringify(input.assetIds));
    if (input.purchaseIds?.length) fd.append('purchaseIds', JSON.stringify(input.purchaseIds));
    if (input.propertyIds?.length) fd.append('propertyIds', JSON.stringify(input.propertyIds));
    if (input.extraction) fd.append('extraction', JSON.stringify(input.extraction));
    fd.append('file', input.originalBlob, input.originalFilename);
    if (input.previewBlob) fd.append('preview', input.previewBlob, 'preview.jpg');
    if (input.thumbnailBlob) fd.append('thumbnail', input.thumbnailBlob, 'thumb.jpg');

    try {
      const res = await apiClient.post<{ data: DocumentRecord }>(
        `/workspaces/${input.workspaceId}/documents`,
        fd,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      return res.data.data;
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Document upload failed'));
    }
  }

  async verifyDocumentIntegrity(workspaceId: string, clientId: string): Promise<DocumentRecord> {
    await apiClient.post(`/workspaces/${workspaceId}/documents/${clientId}/verify-integrity`);
    const doc = await this.getDocument(workspaceId, clientId);
    if (!doc) throw new Error('Document not found');
    return doc;
  }

  async clearDocumentExtractedText(workspaceId: string, clientId: string): Promise<DocumentRecord> {
    const res = await apiClient.delete<{ data: DocumentRecord }>(
      `/workspaces/${workspaceId}/documents/${clientId}/extracted-text`
    );
    return res.data.data;
  }

  async updateDocumentLinks(
    workspaceId: string,
    clientId: string,
    links: { assetIds?: string[]; purchaseIds?: string[]; propertyIds?: string[] }
  ): Promise<DocumentRecord> {
    const res = await apiClient.patch<{ data: DocumentRecord }>(
      `/workspaces/${workspaceId}/documents/${clientId}/links`,
      {
        linkAssetIds: links.assetIds,
        linkPurchaseIds: links.purchaseIds,
      }
    );
    return res.data.data;
  }

  async linkDocument(
    workspaceId: string,
    clientId: string,
    links: { assetIds?: string[]; purchaseIds?: string[]; propertyIds?: string[] }
  ): Promise<DocumentRecord> {
    const res = await apiClient.patch<{ data: DocumentRecord }>(
      `/workspaces/${workspaceId}/documents/${clientId}/links`,
      {
        linkAssetIds: links.assetIds,
        linkPurchaseIds: links.purchaseIds,
      }
    );
    return res.data.data;
  }

  async deleteDocument(workspaceId: string, clientId: string, force = false): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/documents/${clientId}`, {
      params: force ? { force: 'true' } : undefined,
    });
  }

  async listCoverages(workspaceId: string, assetId?: string): Promise<CoverageRecord[]> {
    const res = await apiClient.get<{ data: CoverageRecord[] }>(
      `/workspaces/${workspaceId}/coverages`,
      { params: assetId ? { assetId } : undefined }
    );
    return res.data.data;
  }

  async createCoverage(
    input: Omit<CoverageRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      clientId?: string;
    }
  ): Promise<CoverageRecord> {
    const res = await apiClient.post<{ data: CoverageRecord }>(
      `/workspaces/${input.workspaceId}/coverages`,
      input
    );
    return res.data.data;
  }

  async deleteCoverage(workspaceId: string, clientId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/coverages/${clientId}`);
  }

  async listMaintenancePlans(workspaceId: string): Promise<MaintenancePlanRecord[]> {
    const res = await apiClient.get<{ data: MaintenancePlanRecord[] }>(
      `/workspaces/${workspaceId}/maintenance-plans`
    );
    return res.data.data;
  }

  async createMaintenancePlan(
    input: Omit<MaintenancePlanRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      clientId?: string;
    }
  ): Promise<MaintenancePlanRecord> {
    const res = await apiClient.post<{ data: MaintenancePlanRecord }>(
      `/workspaces/${input.workspaceId}/maintenance-plans`,
      input
    );
    return res.data.data;
  }

  async deleteMaintenancePlan(workspaceId: string, clientId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/maintenance-plans/${clientId}`);
  }

  async listServiceLogs(workspaceId: string): Promise<ServiceLogRecord[]> {
    const res = await apiClient.get<{ data: ServiceLogRecord[] }>(
      `/workspaces/${workspaceId}/service-logs`
    );
    return res.data.data;
  }

  async createServiceLog(
    input: Omit<ServiceLogRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      clientId?: string;
    }
  ): Promise<ServiceLogRecord> {
    const res = await apiClient.post<{ data: ServiceLogRecord }>(
      `/workspaces/${input.workspaceId}/service-logs`,
      input
    );
    return res.data.data;
  }

  async listTimelineEvents(workspaceId: string, assetId?: string): Promise<TimelineEventRecord[]> {
    if (!assetId) return [];
    const res = await apiClient.get<{ data: TimelineEventRecord[] }>(
      `/workspaces/${workspaceId}/assets/${assetId}/timeline`
    );
    return res.data.data;
  }

  async listAuditLogs(workspaceId: string, entityId?: string): Promise<AuditLogRecord[]> {
    const res = await apiClient.get<{ data: AuditLogRecord[] }>(
      `/workspaces/${workspaceId}/audit`
    );
    return entityId ? res.data.data.filter((a) => a.entityId === entityId) : res.data.data;
  }

  async searchWorkspace(
    workspaceId: string,
    rawQuery: string
  ): Promise<GlobalSearchResult> {
    const res = await apiClient.get<{ data: GlobalSearchResult }>(
      `/workspaces/${workspaceId}/search`,
      { params: { q: rawQuery } }
    );
    return res.data.data;
  }
}

export const cloudStore = new CloudDataStore();
