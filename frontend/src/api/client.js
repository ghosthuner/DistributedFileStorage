import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api';
const TOKEN_KEY = 'dfs_token';
const USER_KEY = 'dfs_user';

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuthStorage(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthStorage() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 65000,
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/register');

    if (status === 401 && !isAuthEndpoint) {
      clearAuthStorage();
      if (unauthorizedHandler) {
        unauthorizedHandler('Your session has expired. Please sign in again.');
      }
    }

    if (error.response?.data instanceof Blob) {
      try {
        const text = await error.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.error) {
          error.userMessage = parsed.error;
        }
      } catch {
        // ignore non-JSON blob
      }
    }

    if (!error.userMessage) {
      if (error.response?.data?.error) {
        error.userMessage = error.response.data.error;
      } else if (error.code === 'ECONNABORTED') {
        error.userMessage = 'Request timed out. Please try again.';
      } else if (!error.response) {
        error.userMessage = 'Unable to reach the backend server. Check that it is running on port 4000.';
      } else {
        error.userMessage = `Request failed with status ${error.response.status}.`;
      }
    }

    return Promise.reject(error);
  }
);

export const authApi = {
  async login(email, password) {
    const { data } = await api.post('/auth/login', { email, password });
    return data;
  },
  async register({ fullName, email, password, role }) {
    const { data } = await api.post('/auth/register', { fullName, email, password, role });
    return data;
  },
  async logout() {
    await api.post('/auth/logout').catch(() => {});
  },
  async me() {
    const { data } = await api.get('/auth/me');
    return data;
  },
};

export const teacherApi = {
  async getFiles() {
    const { data } = await api.get('/teacher/files');
    return data;
  },
  async uploadFile(file, onUploadProgress) {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await api.post('/teacher/files', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    });
    return data;
  },
  async lookupFile(sharingCode) {
    const { data } = await api.post('/teacher/files/lookup', { sharingCode });
    return data;
  },
  async downloadFile(sharingCode) {
    const response = await api.get(`/teacher/files/${encodeURIComponent(sharingCode)}/download`, {
      responseType: 'blob',
    });
    return extractDownloadResponse(response, `${sharingCode}.bin`);
  },
  async getDownloadHistory() {
    const { data } = await api.get('/teacher/download-history');
    return data;
  },
};

function extractDownloadResponse(response, fallbackName) {
  const disposition = response.headers['content-disposition'] || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  return {
    blob: response.data,
    filename: match ? match[1] : fallbackName,
    servedFrom: response.headers['x-served-from'] || null,
    servedNode: response.headers['x-served-node'] ? Number(response.headers['x-served-node']) : null,
    originalNode: response.headers['x-original-node'] ? Number(response.headers['x-original-node']) : null,
  };
}

export const studentApi = {
  async lookupFile(sharingCode) {
    const { data } = await api.post('/student/files/lookup', { sharingCode });
    return data;
  },
  async downloadFile(sharingCode) {
    const response = await api.get(`/student/files/${encodeURIComponent(sharingCode)}/download`, {
      responseType: 'blob',
    });
    return extractDownloadResponse(response, `${sharingCode}.bin`);
  },
  async getDownloadHistory() {
    const { data } = await api.get('/student/download-history');
    return data;
  },
  async getMyFiles() {
    const { data } = await api.get('/student/my-files');
    return data;
  },
  async uploadMyFile(file, onUploadProgress) {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await api.post('/student/my-files', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    });
    return data;
  },
  async downloadMyFile(fileId, fallbackName = 'document') {
    const response = await api.get(`/student/my-files/${encodeURIComponent(fileId)}/download`, {
      responseType: 'blob',
    });
    return extractDownloadResponse(response, fallbackName);
  },
};

export const adminApi = {
  async getNodesStatus() {
    const { data } = await api.get('/admin/nodes/status');
    return data;
  },
  async getNodesFiles() {
    const { data } = await api.get('/admin/nodes/files');
    return data;
  },
  async retryBackups() {
    const { data } = await api.post('/admin/backups/retry');
    return data;
  },
  async getStatistics() {
    const { data } = await api.get('/admin/statistics');
    return data;
  },
  async getQueues() {
    const { data } = await api.get('/admin/queues');
    return data;
  },
  async getClusterStatus() {
    const { data } = await api.get('/admin/cluster/status');
    return data;
  },
  async startNode(nodeId) {
    const { data } = await api.post(`/admin/cluster/nodes/${encodeURIComponent(nodeId)}/start`);
    return data;
  },
  async stopNode(nodeId) {
    const { data } = await api.post(`/admin/cluster/nodes/${encodeURIComponent(nodeId)}/stop`);
    return data;
  },
  async restartNode(nodeId) {
    const { data } = await api.post(`/admin/cluster/nodes/${encodeURIComponent(nodeId)}/restart`);
    return data;
  },
  async startAllNodes() {
    const { data } = await api.post('/admin/cluster/nodes/start-all');
    return data;
  },
  async stopAllNodes() {
    const { data } = await api.post('/admin/cluster/nodes/stop-all');
    return data;
  },
  async restartCoordinator() {
    const { data } = await api.post('/admin/cluster/coordinator/restart');
    return data;
  },
};

export default api;
