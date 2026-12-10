import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  HelpCircle,
  Search,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AdminAnalyticsDTO,
  AdminQueryLogDTO,
  UserProfile,
} from '../types/hr.ts';

interface AdminDashboardProps {
  currentUserId: number;
  initialTab?: 'analytics' | 'queries' | 'users';
}

export function AdminDashboard({
  currentUserId,
  initialTab = 'analytics',
}: AdminDashboardProps) {
  const [subTab, setSubTab] = useState<'analytics' | 'queries' | 'users'>(
    initialTab,
  );
  const [analytics, setAnalytics] = useState<AdminAnalyticsDTO | null>(null);
  const [queries, setQueries] = useState<AdminQueryLogDTO[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [querySearch, setQuerySearch] = useState('');
  const [updatingRoleId, setUpdatingRoleId] = useState<number | null>(null);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  async function loadAdminData() {
    setLoading(true);
    setError(null);
    try {
      const [analyticsRes, queriesRes, usersRes] = await Promise.all([
        authFetch('/api/admin/analytics'),
        authFetch('/api/admin/queries'),
        authFetch('/api/admin/users'),
      ]);

      const [analyticsData, queriesData, usersData] = await Promise.all([
        analyticsRes.json(),
        queriesRes.json(),
        usersRes.json(),
      ]);

      if (!analyticsRes.ok) throw new Error(analyticsData.error || 'Failed to load analytics.');
      if (!queriesRes.ok) throw new Error(queriesData.error || 'Failed to load queries.');
      if (!usersRes.ok) throw new Error(usersData.error || 'Failed to load users.');

      setAnalytics(analyticsData.analytics);
      setQueries(queriesData.queries);
      setUsersList(usersData.users);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to load admin metrics.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAdminData();
  }, []);

  async function handleRoleChange(userId: number, role: 'admin' | 'employee') {
    setUpdatingRoleId(userId);
    try {
      const res = await authFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to update role.');
      }
      setUsersList((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: data.user.role } : u)),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    } finally {
      setUpdatingRoleId(null);
    }
  }

  const filteredQueries = queries.filter((q) => {
    const term = querySearch.trim().toLowerCase();
    if (!term) return true;
    return (
      q.question.toLowerCase().includes(term) ||
      q.answer.toLowerCase().includes(term) ||
      q.userName.toLowerCase().includes(term) ||
      q.userEmail.toLowerCase().includes(term)
    );
  });

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between gap-4">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void loadAdminData()}
          className="px-3.5 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const groundedRate =
    analytics && analytics.totalQueries > 0
      ? Math.round((analytics.groundedQueries / analytics.totalQueries) * 100)
      : 0;
  const maxDaily = Math.max(
    1,
    ...(analytics?.recentDailyQueries.map((d) => d.count) ?? [1]),
  );

  return (
    <div className="space-y-6">
      {/* Segmented Admin Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('analytics')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'analytics'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Usage Analytics & FAQs
          </button>
          <button
            type="button"
            onClick={() => setSubTab('queries')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'queries'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Employee Queries ({queries.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'users'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Employee Accounts ({usersList.length})
          </button>
        </div>
      </div>

      {subTab === 'analytics' && analytics && (
        <div className="space-y-6">
          {/* 4-Column KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Total Employee Queries</p>
              <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {analytics.totalQueries}
              </p>
              <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                {analytics.totalSessions} sessions
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Document-Grounded Rate</p>
              <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {groundedRate}%
              </p>
              <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                {analytics.groundedQueries} cited · {analytics.unansweredQueries} out-of-scope
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Processed Policy Docs</p>
              <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {analytics.processedDocuments}
              </p>
              <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                {analytics.totalChunks} vector chunks
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Employee Feedback</p>
              <div className="mt-1.5 flex items-baseline gap-4 font-display text-2xl font-bold font-mono tabular-nums">
                <span className="text-emerald-700">
                  {analytics.helpfulCount}
                  <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                    helpful
                  </span>
                </span>
                <span className="text-slate-700">
                  {analytics.notHelpfulCount}
                  <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                    unhelpful
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 7-Day Query Volume */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
                7-Day Query Volume
              </h3>
              <p className="text-xs text-slate-500 mb-6">
                Daily HR questions answered by HRQueryBot
              </p>

              <div className="h-44 flex items-end gap-3 pt-4 border-b border-slate-200">
                {analytics.recentDailyQueries.map((day) => {
                  const heightPct = Math.max(
                    6,
                    Math.round((day.count / maxDaily) * 100),
                  );
                  return (
                    <div
                      key={day.date}
                      className="flex-1 flex flex-col items-center gap-2 h-full justify-end"
                    >
                      <span className="text-[11px] font-mono tabular-nums text-slate-600">
                        {day.count}
                      </span>
                      <div
                        style={{ height: `${heightPct}%` }}
                        className="w-full max-w-[44px] rounded-t-md bg-blue-600/85 hover:bg-blue-600 transition-colors"
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-3 pt-2">
                {analytics.recentDailyQueries.map((day) => (
                  <div
                    key={day.date}
                    className="flex-1 text-center text-[11px] font-mono tabular-nums text-slate-500"
                  >
                    {day.date.slice(5)}
                  </div>
                ))}
              </div>
            </div>

            {/* Category Vector Coverage */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
                Knowledge Coverage by Category
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Indexed policy documents and vector chunks
              </p>

              {analytics.categoryBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No documents indexed yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {analytics.categoryBreakdown.map((item) => (
                    <div
                      key={item.category}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-medium text-slate-800 truncate">
                        {item.category}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 shrink-0">
                        {item.documentCount} docs · {item.chunkCount} chunks
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Frequently Asked Questions */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
              Top Employee Questions
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Most frequently asked policy topics across the organization
            </p>
            {analytics.topFaqs.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                Questions will populate here once employees start chatting with HRQueryBot.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {analytics.topFaqs.map((faq, idx) => (
                  <div
                    key={idx}
                    className="py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <p className="font-medium text-slate-800">{faq.question}</p>
                      <p className="text-slate-500 mt-0.5">{faq.category}</p>
                    </div>
                    <span className="font-mono tabular-nums font-medium text-slate-700 shrink-0">
                      {faq.count} {faq.count === 1 ? 'query' : 'queries'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'queries' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Employee Query Log
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Audit questions, document grounding status, and employee feedback
              </p>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={querySearch}
                onChange={(e) => setQuerySearch(e.target.value)}
                placeholder="Search employee or question..."
                className="pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {filteredQueries.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No matching employee queries recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-5">Employee</th>
                    <th className="py-3 px-4">Question & Answer Preview</th>
                    <th className="py-3 px-4">Grounding</th>
                    <th className="py-3 px-4">Feedback</th>
                    <th className="py-3 px-5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredQueries.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{item.userName}</p>
                        <p className="text-[11px] text-slate-500">{item.department}</p>
                      </td>
                      <td className="py-3.5 px-4 max-w-md">
                        <p className="font-medium text-slate-900">{item.question}</p>
                        <p className="text-slate-600 mt-1 line-clamp-2">
                          {item.answer}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {item.grounded ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              Cited ({item.sourceCount})
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                            <HelpCircle className="w-3.5 h-3.5" />
                            <span>Not in docs</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {item.feedbackRating === 'helpful' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>Helpful</span>
                          </span>
                        )}
                        {item.feedbackRating === 'not_helpful' && (
                          <span className="inline-flex items-center gap-1 text-red-700">
                            <ThumbsDown className="w-3.5 h-3.5" />
                            <span>Not helpful</span>
                          </span>
                        )}
                        {!item.feedbackRating && (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Employee & Administrator Accounts
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage workspace access roles across your organization
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-5">Name</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-5 text-right">Access Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {usersList.map((member) => {
                  const isSelf = member.id === currentUserId;
                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-medium text-slate-900">
                        {member.name}
                        {isSelf && (
                          <span className="ml-2 text-[11px] text-indigo-600 font-normal">
                            (You)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{member.email}</td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {member.department}
                      </td>
                      <td className="py-3.5 px-4">
                        {member.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1.5 text-indigo-700 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Administrator</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-700">
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Employee</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <select
                          aria-label={`Change role for ${member.name}`}
                          disabled={isSelf || updatingRoleId === member.id}
                          value={member.role}
                          onChange={(e) =>
                            void handleRoleChange(
                              member.id,
                              e.target.value as 'admin' | 'employee',
                            )
                          }
                          className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-800 disabled:opacity-50"
                        >
                          <option value="employee">Employee</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
