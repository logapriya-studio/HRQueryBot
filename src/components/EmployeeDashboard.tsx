import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Clock,
  DollarSign,
  HeartHandshake,
  Home,
  MessageSquare,
  Search,
  Shield,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import {
  HR_CATEGORIES,
  type ChatSessionDTO,
  type HRDocument,
  type UserProfile,
} from '../types/hr.ts';

interface EmployeeDashboardProps {
  user: UserProfile;
  documents: HRDocument[];
  sessions: ChatSessionDTO[];
  suggestedQuestions: Array<{ category: string; question: string }>;
  topAsked: Array<{ question: string; count: number; category: string }>;
  onStartChatWithQuestion: (question: string, category?: string) => void;
  onOpenSession: (sessionId: number) => void;
  onNavigate: (tab: 'chat' | 'policies' | 'admin-docs') => void;
}

const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  'Leave Management': 'Annual earned leave, sick days, parental & bereavement leave.',
  'Attendance and Working Hours': 'Core hours, shift schedules, breaks, and overtime.',
  'Payroll and Salary': 'Pay dates, payslips, tax statements, and expense claims.',
  'Employee Benefits': 'Medical coverage, wellness stipends, and L&D allowances.',
  'Work From Home': 'Hybrid schedule, remote requests, and home office setup.',
  Recruitment: 'Employee referral bonuses, internal transfers, and hiring.',
  'Performance Management': 'Mid-year check-ins, annual appraisals, and calibration.',
  'Company Policies': 'Onboarding probation, notice periods, and workplace conduct.',
};

function getCategoryIcon(category: string) {
  switch (category) {
    case 'Leave Management':
      return Calendar;
    case 'Attendance and Working Hours':
      return Clock;
    case 'Payroll and Salary':
      return DollarSign;
    case 'Employee Benefits':
      return HeartHandshake;
    case 'Work From Home':
      return Home;
    case 'Recruitment':
      return UserPlus;
    case 'Performance Management':
      return TrendingUp;
    default:
      return Shield;
  }
}

export function EmployeeDashboard({
  user,
  documents,
  sessions,
  suggestedQuestions,
  topAsked,
  onStartChatWithQuestion,
  onOpenSession,
  onNavigate,
}: EmployeeDashboardProps) {
  const [quickQuestion, setQuickQuestion] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All Categories');

  const processedCount = documents.filter((d) => d.status === 'processed').length;
  const faqsToShow =
    topAsked.length > 0
      ? topAsked.map((f) => ({ category: f.category, question: f.question, count: f.count }))
      : suggestedQuestions.map((s) => ({ ...s, count: null as number | null }));

  function handleQuickSubmit(e: FormEvent) {
    e.preventDefault();
    const q = quickQuestion.trim();
    if (!q) return;
    onStartChatWithQuestion(
      q,
      selectedCategory === 'All Categories' ? undefined : selectedCategory,
    );
    setQuickQuestion('');
  }

  return (
    <div className="space-y-10">
      {/* Welcome & Instant Ask Anchor */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="max-w-3xl">
          <p className="text-xs font-medium text-indigo-600 mb-2">
            {user.department} · {processedCount} indexed policy{' '}
            {processedCount === 1 ? 'document' : 'documents'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
            Welcome back, {user.name.split(' ')[0]}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
            Ask any question about company HR policies. Answers are retrieved directly from uploaded handbooks with source citations.
          </p>

          <form onSubmit={handleQuickSubmit} className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickQuestion}
                onChange={(e) => setQuickQuestion(e.target.value)}
                placeholder="Ask about leave carry-forward, WFH allowance, or pay dates..."
                className="w-full pl-10 pr-4 py-3 text-sm rounded-lg border border-slate-300 bg-slate-50/50 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              aria-label="Filter policy category"
              className="px-3.5 py-3 text-sm rounded-lg border border-slate-300 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="All Categories">All Categories</option>
              {HR_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Ask HRQueryBot</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {processedCount === 0 && (
            <div className="mt-5 p-4 rounded-lg bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-slate-700">
                No HR policy documents have been indexed yet.{' '}
                {user.role === 'admin'
                  ? 'Upload policy documents or load the starter handbook in the Document Vault to enable grounded answers.'
                  : 'Ask your HR Administrator to upload policy documents to begin.'}
              </p>
              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin-docs')}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Document Vault
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* HR Policy Categories Grid */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              HR Policy Categories
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select a category to start a focused policy conversation
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('policies')}
            className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>View Policy Library</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {HR_CATEGORIES.map((category) => {
            const Icon = getCategoryIcon(category);
            const docCount = documents.filter(
              (d) => d.category === category && d.status === 'processed',
            ).length;

            return (
              <button
                key={category}
                type="button"
                onClick={() =>
                  onStartChatWithQuestion(
                    `Summarize our key guidelines for ${category}.`,
                    category,
                  )
                }
                className="group text-left bg-white border border-slate-200 hover:border-blue-300 rounded-xl p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 cursor-pointer"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="w-9 h-9 rounded-lg bg-indigo-50 text-blue-600 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {docCount} {docCount === 1 ? 'doc' : 'docs'}
                  </span>
                </div>
                <h3 className="font-display text-sm font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                  {category}
                </h3>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  {CATEGORY_DESCRIPTIONS[category]}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Two-column Split: FAQs + Recent Conversations */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Frequently Asked HR Questions
            </h2>
            <span className="text-xs text-slate-500">Click to ask</span>
          </div>
          <div className="divide-y divide-slate-100">
            {faqsToShow.map((faq, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  onStartChatWithQuestion(
                    faq.question,
                    faq.category === 'All Categories' ? undefined : faq.category,
                  )
                }
                className="w-full py-3.5 text-left flex items-start justify-between gap-4 hover:bg-slate-50/80 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
              >
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    {faq.question}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {faq.category}
                    {faq.count ? ` · Asked ${faq.count} times` : ''}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Previous Conversations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Open Chat
            </button>
          </div>

          {sessions.length === 0 ? (
            <div className="py-8 text-center">
              <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
              <p className="text-sm font-medium text-slate-700">
                No conversations yet
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Start asking HRQueryBot to build your personal reference history.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                Start First Chat
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {sessions.slice(0, 6).map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onOpenSession(session.id)}
                  className="w-full py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">
                      {session.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {session.category} ·{' '}
                      <span className="font-mono tabular-nums">
                        {new Date(session.updatedAt).toLocaleDateString()}
                      </span>
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {session.messageCount ?? 0} msgs
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
