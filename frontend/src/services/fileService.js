import { apiRequest, resolveApiHostUrl } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

function normalizeAttachment(att) {
  if (!att) return null;
  return {
    ...att,
    attachmentId: att.id,
    name: att.originalName || att.name || 'attachment',
    size: att.sizeBytes ?? att.size ?? 0,
    type: att.mimeType || att.type || 'application/octet-stream',
    uploadedAt: att.createdAt || att.uploadedAt,
    isServerFile: true,
  };
}

export const fileService = {
  async uploadFile({ file, ownerType = 'general', ownerId = 'unassigned', kind = 'other' }) {
    const formData = new FormData();
    formData.append('file', file);
    if (ownerType) formData.append('ownerType', ownerType);
    if (ownerId) formData.append('ownerId', String(ownerId));
    if (kind) formData.append('kind', kind);

    const created = await apiRequest(API_ENDPOINTS.FILES, {
      method: 'POST',
      body: formData,
    });
    return normalizeAttachment(created);
  },

  async getFile(id) {
    const data = await apiRequest(`${API_ENDPOINTS.FILES}/${id}`, { method: 'GET' });
    return normalizeAttachment(data);
  },

  async getFileSignedUrl(id) {
    const data = await apiRequest(`${API_ENDPOINTS.FILES}/${id}/url`, { method: 'GET' });
    return {
      ...data,
      absoluteUrl: resolveApiHostUrl(data?.url),
    };
  },

  async deleteFile(id) {
    return apiRequest(`${API_ENDPOINTS.FILES}/${id}`, { method: 'DELETE' });
  },
};
