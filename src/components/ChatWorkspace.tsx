import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  MessageSquarePlus,
  Send,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  HR_CATEGORIES,
  type ChatMessageDTO,
  type ChatSessionDTO,
} from '../types/hr.ts';

interface ChatWorkspaceProps {
  sessions: ChatSessionDTO[];
  activeSessionId: number | null;
  pendingQuestion: { text: string; category?: string } | null;
  suggestedQuestions: Array<{ category: string; question: string }>;
  onClearPendingQuestion: () => void;
  onSessionsChanged: () => void;
  onSelectSession: (sessionId: number | null) => void;
}

export function ChatWorkspace({
  sessions,
  activeSessionId,
  pendingQuestion,
  suggestedQuestions,
  onClearPendingQuestion,
  onSessionsChanged,
  onSelectSession,
}: ChatWorkspaceProps) {
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [input, setInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All Categories');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [expandedSources, setExpandedSources] = useState<Record<number, boolean>>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    setError(null);
    authFetch(`/api/chat/sessions/${activeSessionId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load chat.');
        if (!cancelled) {
          setMessages(data.messages || []);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load messages.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  useEffect(() => {
    if (pendingQuestion) {
      if (pendingQuestion.category) {
        setCategoryFilter(pendingQuestion.category);
      }
      const q = pendingQuestion.text;
      const cat = pendingQuestion.category;
      onClearPendingQuestion();
      void submitQuestion(q, cat);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  async function submitQuestion(questionText: string, overrideCategory?: string) {
    const clean = questionText.trim();
    if (!clean || sending) return;

    setError(null);
    setSending(true);

    const optimisticUserMsg: ChatMessageDTO = {
      id: -Date.now(),
      sessionId: activeSessionId ?? 0,
      role: 'user',
      content: clean,
      sources: [],
      grounded: true,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const catToUse = overrideCategory ?? categoryFilter;
      const res = await authFetch('/api/chat/ask', {
        method: 'POST',
        body: JSON.stringify({
          question: clean,
          sessionId: activeSessionId ?? undefined,
          category: catToUse,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate answer.');
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUserMsg.id),
        data.userMessage,
        data.assistantMessage,
      ]);

      if (!activeSessionId && data.session?.id) {
        onSelectSession(data.session.id);
      }
      onSessionsChanged();
    } catch (err: unknown) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setError(
        err instanceof Error ? err.message : 'Unable to answer right now.',
      );
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    const q = input;
    setInput('');
    void submitQuestion(q);
  }

  async function handleCopy(messageId: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(messageId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  }

  async function handleFeedback(
    messageId: number,
    rating: 'helpful' | 'not_helpful',
  ) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, feedbackRating: rating } : m,
      ),
    );
    try {
      await authFetch('/api/chat/feedback', {
        method: 'POST',
        body: JSON.stringify({ messageId, rating }),
      });
    } catch {
      // Silent revert not needed unless critical
    }
  }

  async function handleDeleteSession(sessionId: number) {
    try {
      const res = await authFetch(`/api/chat/sessions/${sessionId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (activeSessionId === sessionId) {
          onSelectSession(null);
          setMessages([]);
        }
        onSessionsChanged();
      }
    } catch {
      // Ignore
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100vh-9.5rem)] min-h-[560px]">
      {/* Conversation History Sidebar */}
      <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70 flex flex-col max-h-56 lg:max-h-none">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <span className="font-display text-sm font-semibold text-slate-900">
            Conversations
          </span>
          <button
            type="button"
            onClick={() => {
              onSelectSession(null);
              setMessages([]);
              setError(null);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 ? (
            <p className="text-xs text-slate-500 p-3">
              Your policy chat sessions will appear here.
            </p>
          ) : (
            sessions.map((session) => {
              const isActive = session.id === activeSessionId;
              return (
                <div
                  key={session.id}
                  className={`group flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 transition-colors ${
                    isActive
                      ? 'bg-white border border-slate-200 text-slate-900'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSession(session.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <p className="text-xs font-medium truncate">
                      {session.title}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {session.category}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSession(session.id)}
                    aria-label={`Delete conversation ${session.title}`}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Viewport */}
      <div className="lg:col-span-9 flex flex-col h-full min-h-0">
        {/* Category Scope Toolbar */}
        <div className="px-5 py-3 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="font-medium text-slate-900">HR Policy Scope:</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 rounded-md border border-slate-300 bg-slate-50 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="All Categories">All Categories</option>
              {HR_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          {messages.length > 0 && (
            <span className="text-xs text-slate-500">
              Follow-up context enabled ·{' '}
              <span className="font-mono tabular-nums">{messages.length}</span>{' '}
              messages
            </span>
          )}
        </div>

        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6 bg-slate-50/40">
          {loadingMessages ? (
            <div className="space-y-4 max-w-2xl">
              <div className="h-14 bg-slate-200/70 rounded-xl animate-pulse w-3/4" />
              <div className="h-24 bg-slate-200/60 rounded-xl animate-pulse w-full" />
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8">
              <div className="flex items-center gap-3 mb-4">
                <img
                  src="/src/assets/images/hr_assistant_emblem_1796919584375.jpg"
                  alt="HRQueryBot"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-lg border border-slate-200 object-cover"
                />
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    Ask HRQueryBot
                  </h2>
                  <p className="text-xs text-slate-500">
                    Answers are strictly retrieved from your uploaded HR documents
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6">
                {suggestedQuestions.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void submitQuestion(item.question, item.category)}
                    className="text-left p-4 rounded-xl bg-white border border-slate-200 hover:border-blue-300 transition-colors cursor-pointer"
                  >
                    <p className="text-[11px] font-medium text-indigo-600 mb-1">
                      {item.category}
                    </p>
                    <p className="text-xs text-slate-800 leading-relaxed font-medium">
                      {item.question}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-2xl bg-blue-600 text-white rounded-2xl rounded-br-sm px-4 py-3 text-sm leading-relaxed">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              const hasSources = msg.sources && msg.sources.length > 0;
              const isExpanded = Boolean(expandedSources[msg.id]);

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="max-w-3xl w-full bg-white border border-slate-200 rounded-2xl rounded-bl-sm p-5">
                    <div className="flex items-center justify-between gap-3 mb-2.5">
                      <span className="text-xs font-display font-semibold text-slate-900">
                        HRQueryBot
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {!msg.grounded && (
                      <div className="mb-3 flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>
                          No matching clause found in the uploaded HR policy documents.
                        </span>
                      </div>
                    )}

                    <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {msg.content}
                    </div>

                    {/* Source Citations */}
                    {hasSources && (
                      <div className="mt-4 pt-3.5 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSources((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="flex items-center gap-2 text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>
                            {msg.sources.length} source{' '}
                            {msg.sources.length === 1 ? 'reference' : 'references'}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {!isExpanded && (
                          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                            {Array.from(
                              new Set(msg.sources.map((s) => s.documentTitle)),
                            ).map((title, idx) => (
                              <span key={idx}>
                                {idx > 0 ? '· ' : ''}
                                {title}
                              </span>
                            ))}
                          </div>
                        )}

                        {isExpanded && (
                          <div className="mt-3 space-y-2.5">
                            {msg.sources.map((src, idx) => (
                              <div
                                key={idx}
                                className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 mb-1.5">
                                  <span className="font-semibold text-slate-900">
                                    {src.documentTitle}
                                  </span>
                                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                                    {src.category} · {src.fileName} · Section #{src.chunkIndex + 1} ·{' '}
                                    {Math.round(src.similarity * 100)}% match
                                  </span>
                                </div>
                                <p className="text-slate-600 leading-relaxed">
                                  “{src.excerpt}”
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Bar: Copy + Helpful / Not Helpful */}
                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.id, msg.content)}
                        className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-emerald-700 font-medium">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy answer</span>
                          </>
                        )}
                      </button>

                      {msg.id > 0 && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-400">
                            Was this helpful?
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleFeedback(msg.id, 'helpful')}
                            aria-label="Mark answer helpful"
                            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                              msg.feedbackRating === 'helpful'
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                : 'border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleFeedback(msg.id, 'not_helpful')
                            }
                            aria-label="Mark answer not helpful"
                            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                              msg.feedbackRating === 'not_helpful'
                                ? 'bg-red-50 border-red-300 text-red-700'
                                : 'border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-5 py-4 max-w-md">
                <p className="text-xs font-display font-semibold text-slate-900 mb-2">
                  HRQueryBot
                </p>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <div className="flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-bounce [animation-delay:-0.3s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-bounce [animation-delay:-0.15s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-bounce" />
                  </div>
                  <span>Searching HR documents and grounding answer...</span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 max-w-2xl"
            >
              {error}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Message Composer */}
        <form
          onSubmit={handleFormSubmit}
          className="p-4 border-t border-slate-200 bg-white flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder="Ask a question or follow-up about company HR policies..."
            className="flex-1 px-4 py-3 text-sm rounded-lg border border-slate-300 bg-slate-50/50 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <span>Send</span>
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
