import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  FolderPlus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { HR_CATEGORIES, type HRDocument } from '../types/hr.ts';

interface PolicyLibraryProps {
  documents: HRDocument[];
  isAdmin: boolean;
  onDocumentsChanged: () => Promise<void>;
  onAskAboutCategory: (category: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PolicyLibrary({
  documents,
  isAdmin,
  onDocumentsChanged,
  onAskAboutCategory,
}: PolicyLibraryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All Categories');
  const [titleInput, setTitleInput] = useState('');
  const [uploadCategory, setUploadCategory] = useState<string>(HR_CATEGORIES[0]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const processedCount = documents.filter((d) => d.status === 'processed').length;
  const totalChunks = documents.reduce((acc, d) => acc + d.chunkCount, 0);

  const filteredDocs = documents.filter((doc) => {
    const matchesCategory =
      categoryFilter === 'All Categories' || doc.category === categoryFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      doc.title.toLowerCase().includes(q) ||
      doc.fileName.toLowerCase().includes(q) ||
      doc.category.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  async function handleUploadSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile || uploading) return;

    setFeedbackBanner(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('category', uploadCategory);
      if (titleInput.trim()) {
        formData.append('title', titleInput.trim());
      }

      const res = await authFetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Document ingestion failed.');
      }

      setSelectedFile(null);
      setTitleInput('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await onDocumentsChanged();
      setFeedbackBanner({
        type: 'success',
        text: `Indexed "${data.document.title}" into ${data.document.chunkCount} semantic vector chunks.`,
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload document.',
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleLoadStarterPack() {
    setFeedbackBanner(null);
    setSeedingStarter(true);
    try {
      const res = await authFetch('/api/documents/load-starter-pack', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load starter policy pack.');
      }
      await onDocumentsChanged();
      setFeedbackBanner({
        type: 'success',
        text:
          data.addedCount > 0
            ? `Ingested and embedded ${data.addedCount} starter HR policy documents into PostgreSQL.`
            : 'All starter HR policy documents are already indexed.',
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to ingest starter HR policy documents.',
      });
    } finally {
      setSeedingStarter(false);
    }
  }

  async function handleDelete(docId: number, title: string) {
    setFeedbackBanner(null);
    setDeletingId(docId);
    try {
      const res = await authFetch(`/api/documents/${docId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete document.');
      }
      await onDocumentsChanged();
      setFeedbackBanner({
        type: 'success',
        text: `Removed "${title}" and its vector chunks from the knowledge base.`,
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete document.',
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Processed Documents</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {processedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Indexed Vector Chunks</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {totalChunks}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Supported Formats</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900">
            PDF · DOCX · TXT
          </p>
        </div>
      </div>

      {feedbackBanner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm flex items-center gap-2.5 ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedbackBanner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedbackBanner.text}</span>
        </div>
      )}

      {/* Admin Document Ingestion Panel */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Upload HR Policy Document
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Text is automatically extracted, chunked, embedded with Gemini, and stored in PostgreSQL.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleLoadStarterPack()}
              disabled={seedingStarter || uploading}
              className="px-4 py-2 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-medium flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>
                {seedingStarter
                  ? 'Indexing Starter Handbook...'
                  : 'Load Starter HR Policy Pack'}
              </span>
            </button>
          </div>

          <form
            onSubmit={handleUploadSubmit}
            className="mt-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
          >
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Policy Title (Optional)
              </label>
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="e.g. Global Leave Policy 2026"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                HR Category
              </label>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {HR_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Document File (Max 15 MB)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt"
                required
                onChange={(e) =>
                  setSelectedFile(e.target.files?.[0] ?? null)
                }
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={uploading || !selectedFile}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{uploading ? 'Indexing...' : 'Upload'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Document Table & Search */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Indexed Policy Documents
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {filteredDocs.length} matching{' '}
              {filteredDocs.length === 1 ? 'document' : 'documents'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or filename..."
                className="pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="All Categories">All Categories</option>
              {HR_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredDocs.length === 0 ? (
          <div className="p-12 text-center">
            <BookOpen className="w-9 h-9 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-800">
              No HR policy documents found
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              {isAdmin
                ? 'Upload a PDF, DOCX, or TXT policy file above, or load the starter HR policy pack to populate your knowledge base.'
                : 'Your HR administrator has not uploaded policy documents matching this filter yet.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-5">Document</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Chunks</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4">Uploaded</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="flex items-start gap-2.5">
                        <FileText className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-medium text-slate-900">{doc.title}</p>
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {doc.fileName} · {doc.fileType.toUpperCase()}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">{doc.category}</td>
                    <td className="py-3.5 px-4">
                      {doc.status === 'processed' && (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Processed</span>
                        </span>
                      )}
                      {doc.status === 'processing' && (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Processing</span>
                        </span>
                      )}
                      {doc.status === 'failed' && (
                        <span
                          title={doc.errorMessage || 'Ingestion failed'}
                          className="inline-flex items-center gap-1.5 text-red-700 font-medium"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Failed</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {doc.chunkCount}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-500">
                      {formatBytes(doc.fileSize)}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-500">
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onAskAboutCategory(doc.category)}
                          className="text-blue-600 hover:text-blue-700 font-medium whitespace-nowrap cursor-pointer"
                        >
                          Ask Bot
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={deletingId === doc.id}
                            onClick={() => void handleDelete(doc.id, doc.title)}
                            aria-label={`Delete ${doc.title}`}
                            className="text-slate-400 hover:text-red-600 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
