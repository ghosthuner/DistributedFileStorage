import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  FolderUp,
  History,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import Layout from '../components/Layout';
import { studentApi } from '../api/client';
import { formatBytes, formatDate } from '../utils/format';

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.ppt', '.pptx',
  '.xls', '.xlsx', '.txt', '.md', '.csv',
  '.zip', '.png', '.jpg', '.jpeg',
];

function triggerBlobSave(blob, filename) {
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}

export default function StudentDashboard() {
  const [activeTab, setActiveTab] = useState('shared');

  // Shared materials lookup & download state
  const [sharingCode, setSharingCode] = useState('');
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [foundFile, setFoundFile] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState(null);
  const [downloadError, setDownloadError] = useState('');

  // Download history state
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState('');

  // Personal stored files state
  const fileInputRef = useRef(null);
  const [myFiles, setMyFiles] = useState([]);
  const [loadingMyFiles, setLoadingMyFiles] = useState(true);
  const [myFilesError, setMyFilesError] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState(null);
  const [downloadingMyId, setDownloadingMyId] = useState(null);
  const [copiedCode, setCopiedCode] = useState('');

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function loadHistory() {
    setLoadingHistory(true);
    setHistoryError('');
    try {
      const data = await studentApi.getDownloadHistory();
      setHistory(data.history || []);
    } catch (err) {
      setHistoryError(err.userMessage || 'Could not load your download history.');
    } finally {
      setLoadingHistory(false);
    }
  }

  async function loadMyFiles() {
    setLoadingMyFiles(true);
    setMyFilesError('');
    try {
      const data = await studentApi.getMyFiles();
      setMyFiles(data.files || []);
    } catch (err) {
      setMyFilesError(err.userMessage || 'Could not load your stored files.');
    } finally {
      setLoadingMyFiles(false);
    }
  }

  useEffect(() => {
    loadHistory();
    loadMyFiles();
  }, []);

  async function handleLookup(e) {
    e.preventDefault();
    setLookupError('');
    setDownloadError('');
    setDownloadStatus(null);

    const code = sharingCode.trim().toUpperCase();
    if (!code) {
      setLookupError('Please enter a sharing code provided by your teacher.');
      return;
    }

    setSearching(true);
    setFoundFile(null);
    try {
      const data = await studentApi.lookupFile(code);
      setFoundFile(data.file);
    } catch (err) {
      setLookupError(err.userMessage || 'Could not find a file with that sharing code.');
    } finally {
      setSearching(false);
    }
  }

  async function handleSharedDownload() {
    if (!foundFile) return;

    setDownloading(true);
    setDownloadError('');
    setDownloadStatus(null);

    try {
      const result = await studentApi.downloadFile(foundFile.sharingCode);
      triggerBlobSave(result.blob, foundFile.originalFilename || result.filename);
      setDownloadStatus({
        filename: foundFile.originalFilename,
        servedFrom: result.servedFrom,
        servedNode: result.servedNode,
      });
      await loadHistory();
    } catch (err) {
      setDownloadError(err.userMessage || 'Download failed.');
    } finally {
      setDownloading(false);
    }
  }

  function handleFileSelect(e) {
    setUploadError('');
    setUploadSuccess(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const name = file.name.toLowerCase();
    const dot = name.lastIndexOf('.');
    const ext = dot >= 0 ? name.slice(dot) : '';

    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setUploadError(
        `Unsupported file type (${ext || 'none'}). Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`
      );
      setSelectedFile(null);
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setUploadError('File exceeds the 50 MB maximum upload limit.');
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  }

  async function handleMyUpload(e) {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Please select a file to store.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setUploadError('');
    setUploadSuccess(null);

    try {
      const data = await studentApi.uploadMyFile(selectedFile, (evt) => {
        if (evt.total) {
          setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      });
      setUploadSuccess(data);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      await loadMyFiles();
    } catch (err) {
      setUploadError(err.userMessage || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleMyDownload(file) {
    setDownloadingMyId(file.id);
    setMyFilesError('');
    try {
      const result = await studentApi.downloadMyFile(file.id, file.original_filename);
      triggerBlobSave(result.blob, file.original_filename || result.filename);
    } catch (err) {
      setMyFilesError(err.userMessage || 'Could not download your stored file.');
    } finally {
      setDownloadingMyId(null);
    }
  }

  const tabs = [
    { id: 'shared', label: 'Find & Download', icon: Search },
    { id: 'history', label: `Download History (${history.length})`, icon: History },
    { id: 'my-files', label: `My Stored Files (${myFiles.length})`, icon: FolderUp },
  ];

  return (
    <Layout
      title="Student Workspace"
      subtitle="Access shared academic materials, review your download history, and store personal files."
    >
      {/* Responsive Section Tabs */}
      <div className="mb-6 border-b border-slate-200">
        <nav className="flex flex-wrap gap-2 pb-3" aria-label="Student sections">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB 1: Shared Materials Lookup & Download */}
      {activeTab === 'shared' && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-slate-900 mb-1">
            Find Shared Material by Code
          </h2>
          <p className="text-sm text-slate-600 mb-4">
            Enter the sharing code provided by your instructor (for example,{' '}
            <code className="font-mono">DFS-XXXX-XXXX</code>).
          </p>

          <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label htmlFor="sharing-code-input" className="sr-only">
                Sharing Code
              </label>
              <input
                id="sharing-code-input"
                type="text"
                value={sharingCode}
                onChange={(e) => setSharingCode(e.target.value.toUpperCase())}
                placeholder="DFS-XXXX-XXXX"
                className="block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono uppercase text-slate-900 placeholder-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60"
            >
              <Search className="h-4 w-4" />
              <span>{searching ? 'Searching...' : 'Find Document'}</span>
            </button>
          </form>

          {lookupError && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2"
            >
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          {foundFile && (
            <div className="mt-6 p-4 sm:p-5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="h-10 w-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  <FileText className="h-5 w-5 text-slate-700" />
                </div>
                <div className="min-w-0">
                  <div className="text-base font-semibold text-slate-900 break-words">
                    {foundFile.originalFilename}
                  </div>
                  <div className="mt-1 text-xs text-slate-600 flex flex-wrap gap-x-2 gap-y-1">
                    <span>
                      Shared by: <strong>{foundFile.teacherName}</strong>
                    </span>
                    <span>•</span>
                    <span>Size: {formatBytes(foundFile.fileSize)}</span>
                    <span>•</span>
                    <span>Uploaded: {formatDate(foundFile.createdAt)}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSharedDownload}
                disabled={downloading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-60 shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>{downloading ? 'Downloading...' : 'Download File'}</span>
              </button>
            </div>
          )}

          {downloadError && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2"
            >
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{downloadError}</span>
            </div>
          )}

          {downloadStatus && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                Downloaded <strong>{downloadStatus.filename}</strong>
                {downloadStatus.servedFrom && downloadStatus.servedNode
                  ? ` (served from ${downloadStatus.servedFrom} storage — Node ${downloadStatus.servedNode})`
                  : ''}
                .
              </span>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Download History */}
      {activeTab === 'history' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-slate-600" />
              <h2 className="text-lg font-semibold text-slate-900">Your Download History</h2>
            </div>
            <button
              type="button"
              onClick={loadHistory}
              disabled={loadingHistory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {historyError && (
            <div className="p-4 m-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              {historyError}
            </div>
          )}

          {loadingHistory ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading download history...</div>
          ) : history.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No downloads recorded yet. Switch to Find &amp; Download to retrieve a shared document.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="divide-y divide-slate-200 md:hidden">
                {history.map((item) => (
                  <div key={item.id} className="p-4 space-y-2 text-sm">
                    <div className="font-semibold text-slate-900 break-words">
                      {item.original_filename}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <code className="px-2 py-0.5 rounded bg-slate-100 font-mono text-slate-800">
                        {item.sharing_code}
                      </code>
                      <span>• {item.teacher_name}</span>
                      <span>• {formatBytes(item.file_size)}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                          item.served_from === 'backup'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {item.served_from === 'backup' ? 'Backup' : 'Original'} (Node {item.served_node})
                      </span>
                      <span className="text-xs text-slate-500">{formatDate(item.downloaded_at)}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Document</th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Code</th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Shared By</th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Size</th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Source</th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Downloaded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {history.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="px-6 py-3.5 font-medium text-slate-900">{item.original_filename}</td>
                        <td className="px-6 py-3.5">
                          <code className="px-2 py-0.5 rounded bg-slate-100 font-mono text-xs text-slate-800">
                            {item.sharing_code}
                          </code>
                        </td>
                        <td className="px-6 py-3.5 text-slate-600">{item.teacher_name}</td>
                        <td className="px-6 py-3.5 text-slate-600">{formatBytes(item.file_size)}</td>
                        <td className="px-6 py-3.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                              item.served_from === 'backup'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {item.served_from === 'backup' ? 'Backup' : 'Original'} (Node {item.served_node})
                          </span>
                        </td>
                        <td className="px-6 py-3.5 text-slate-500 whitespace-nowrap">
                          {formatDate(item.downloaded_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: Student Personal File Storage */}
      {activeTab === 'my-files' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-1">Store a Personal File</h2>
            <p className="text-sm text-slate-600 mb-4">
              Upload your own documents to the distributed storage cluster (replicated to Node 4 backup). Max 50 MB.
            </p>

            {uploadError && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2"
              >
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            {uploadSuccess && (
              <div className="mb-4 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0" />
                  <div>
                    <div>
                      Stored <strong>{uploadSuccess.file?.original_filename}</strong> on Primary Node{' '}
                      {uploadSuccess.dfs?.originalNode} (Backup: {uploadSuccess.dfs?.backupStatus}).
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-slate-700">Sharing Code:</span>
                      <code className="px-2.5 py-1 rounded bg-white border border-emerald-300 font-mono text-sm font-bold text-slate-900">
                        {uploadSuccess.sharingCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyCode(uploadSuccess.sharingCode)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                      >
                        {copiedCode === uploadSuccess.sharingCode ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Code
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleMyUpload} className="space-y-4">
              <div>
                <label htmlFor="student-file-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Select File
                </label>
                <input
                  ref={fileInputRef}
                  id="student-file-input"
                  type="file"
                  accept={ALLOWED_EXTENSIONS.join(',')}
                  onChange={handleFileSelect}
                  disabled={uploading}
                  className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border file:border-slate-300 file:text-sm file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
                {selectedFile && (
                  <div className="mt-2 text-xs text-slate-600">
                    Selected: <strong>{selectedFile.name}</strong> ({formatBytes(selectedFile.size)})
                  </div>
                )}
              </div>

              {uploading && (
                <div>
                  <div className="flex justify-between text-xs text-slate-600 mb-1">
                    <span>Uploading to distributed storage...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-900 transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={uploading || !selectedFile}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                <span>{uploading ? 'Storing...' : 'Store File'}</span>
              </button>
            </form>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderUp className="h-5 w-5 text-slate-600" />
                <h2 className="text-lg font-semibold text-slate-900">My Stored Files</h2>
              </div>
              <button
                type="button"
                onClick={loadMyFiles}
                disabled={loadingMyFiles}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingMyFiles ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {myFilesError && (
              <div className="p-4 m-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                {myFilesError}
              </div>
            )}

            {loadingMyFiles ? (
              <div className="p-8 text-center text-sm text-slate-500">Loading your stored files...</div>
            ) : myFiles.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                You have not stored any personal files yet. Upload a file above to save it in the DFS.
              </div>
            ) : (
              <>
                {/* Mobile cards */}
                <div className="divide-y divide-slate-200 md:hidden">
                  {myFiles.map((file) => (
                    <div key={file.id} className="p-4 space-y-2.5 text-sm">
                      <div className="font-semibold text-slate-900 break-words">
                        {file.original_filename}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-semibold text-slate-900">
                          {file.sharing_code}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyCode(file.sharing_code)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-xs text-slate-700 hover:bg-slate-100"
                        >
                          {copiedCode === file.sharing_code ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-2 gap-y-1">
                        <span>{formatBytes(file.file_size)}</span>
                        <span>• Node {file.primary_node} ({file.backup_status})</span>
                        <span>• {formatDate(file.created_at)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleMyDownload(file)}
                        disabled={downloadingMyId === file.id}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{downloadingMyId === file.id ? 'Downloading...' : 'Download'}</span>
                      </button>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Filename</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Sharing Code</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Size</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Placement</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Stored</th>
                        <th className="px-6 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {myFiles.map((file) => (
                        <tr key={file.id} className="hover:bg-slate-50">
                          <td className="px-6 py-3.5 font-medium text-slate-900">{file.original_filename}</td>
                          <td className="px-6 py-3.5">
                            <div className="flex items-center gap-2">
                              <code className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-semibold text-slate-900">
                                {file.sharing_code}
                              </code>
                              <button
                                type="button"
                                onClick={() => copyCode(file.sharing_code)}
                                title="Copy sharing code"
                                className="p-1 rounded hover:bg-slate-200 text-slate-600"
                              >
                                {copiedCode === file.sharing_code ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="px-6 py-3.5 text-slate-600">{formatBytes(file.file_size)}</td>
                          <td className="px-6 py-3.5 text-slate-600">
                            Node {file.primary_node}{' '}
                            <span className="text-xs text-slate-500">({file.backup_status})</span>
                          </td>
                          <td className="px-6 py-3.5 text-slate-500 whitespace-nowrap">
                            {formatDate(file.created_at)}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleMyDownload(file)}
                              disabled={downloadingMyId === file.id}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>{downloadingMyId === file.id ? 'Downloading...' : 'Download'}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </Layout>
  );
}
