import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BarChart3,
  BookOpen,
  FileUp,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthPortal } from './components/AuthPortal.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { EmployeeDashboard } from './components/EmployeeDashboard.tsx';
import { PolicyLibrary } from './components/PolicyLibrary.tsx';
import { UserProfileView } from './components/UserProfileView.tsx';
import { auth, authFetch, getMemoryAuthToken, logOut } from './lib/firebase.ts';
import type {
  ChatSessionDTO,
  HRDocument,
  UserProfile,
} from './types/hr.ts';

type NavTab =
  | 'overview'
  | 'chat'
  | 'policies'
  | 'admin-docs'
  | 'admin-analytics'
  | 'profile';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [documents, setDocuments] = useState<HRDocument[]>([]);
  const [sessions, setSessions] = useState<ChatSessionDTO[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<{
    text: string;
    category?: string;
  } | null>(null);
  const [suggestedQuestions, setSuggestedQuestions] = useState<
    Array<{ category: string; question: string }>
  >([]);
  const [topAsked, setTopAsked] = useState<
    Array<{ question: string; count: number; category: string }>
  >([]);
  const [emblemLoaded, setEmblemLoaded] = useState(true);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [docsRes, sessionsRes, faqsRes] = await Promise.all([
        authFetch('/api/documents'),
        authFetch('/api/chat/sessions'),
        authFetch('/api/chat/faqs'),
      ]);

      if (docsRes.ok) {
        const docsData = await docsRes.json();
        setDocuments(docsData.documents || []);
      }
      if (sessionsRes.ok) {
        const sessionsData = await sessionsRes.json();
        setSessions(sessionsData.sessions || []);
      }
      if (faqsRes.ok) {
        const faqsData = await faqsRes.json();
        setSuggestedQuestions(faqsData.suggestedQuestions || []);
        setTopAsked(faqsData.topAsked || []);
      }
    } catch {
      // Handled per-view
    }
  }, []);

  useEffect(() => {
    let unsubscribe = () => {};
    try {
      unsubscribe = onAuthStateChanged(
        auth,
        async (firebaseUser) => {
          if (firebaseUser) {
            try {
              const token = await firebaseUser.getIdToken();
              const res = await fetch('/api/auth/me', {
                headers: { Authorization: `Bearer ${token}` },
              });
              if (res.ok) {
                const data = await res.json();
                setUser(data.user);
                setAuthReady(true);
                return;
              }
            } catch {
              // Fall through
            }
          } else if (getMemoryAuthToken()) {
            try {
              const res = await authFetch('/api/auth/me');
              if (res.ok) {
                const data = await res.json();
                setUser(data.user);
                setAuthReady(true);
                return;
              }
            } catch {
              // Fall through
            }
          }
          setAuthReady(true);
        },
        () => {
          setAuthReady(true);
        },
      );
    } catch {
      setAuthReady(true);
    }

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      void loadWorkspaceData();
    }
  }, [user, loadWorkspaceData]);

  async function handleSignOut() {
    await logOut();
    setUser(null);
    setDocuments([]);
    setSessions([]);
    setActiveSessionId(null);
    setActiveTab('overview');
  }

  function handleStartChatWithQuestion(question: string, category?: string) {
    setActiveSessionId(null);
    setPendingQuestion({ text: question, category });
    setActiveTab('chat');
    setMobileMenuOpen(false);
  }

  function handleOpenSession(sessionId: number) {
    setActiveSessionId(sessionId);
    setActiveTab('chat');
    setMobileMenuOpen(false);
  }

  function handleNavClick(tab: NavTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-600">
            Loading HRQueryBot workspace...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPortal onAuthenticated={(authedUser) => setUser(authedUser)} />;
  }

  const isAdmin = user.role === 'admin';

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof Home;
    adminOnly?: boolean;
  }> = [
    { id: 'overview', label: 'Overview', icon: Home },
    { id: 'chat', label: 'Ask HRQueryBot', icon: MessageSquare },
    { id: 'policies', label: 'Policy Library', icon: BookOpen },
    { id: 'admin-docs', label: 'Document Vault', icon: FileUp, adminOnly: true },
    { id: 'admin-analytics', label: 'Admin Analytics', icon: BarChart3, adminOnly: true },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  const pageTitles: Record<NavTab, { breadcrumb: string; title: string }> = {
    overview: { breadcrumb: 'Workspace / Overview', title: 'Employee Dashboard' },
    chat: { breadcrumb: 'Workspace / Assistant', title: 'Ask HRQueryBot' },
    policies: { breadcrumb: 'Knowledge Base / Policies', title: 'HR Policy Library' },
    'admin-docs': { breadcrumb: 'Admin / Knowledge Base', title: 'Document Ingestion Vault' },
    'admin-analytics': { breadcrumb: 'Admin / Operations', title: 'Analytics & Governance' },
    profile: { breadcrumb: 'Account / Settings', title: 'User Profile' },
  };

  const currentHeading = pageTitles[activeTab];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[256px] md:flex-col md:fixed md:inset-y-0 bg-white border-r border-slate-200 z-20">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          {emblemLoaded ? (
            <img
              src="/src/assets/images/hr_assistant_emblem_1796919584375.jpg"
              alt="HRQueryBot"
              referrerPolicy="no-referrer"
              onError={() => setEmblemLoaded(false)}
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-display font-bold text-xs shrink-0">
              HR
            </div>
          )}
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            HRQueryBot
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {navItems
            .filter((item) => !item.adminOnly || isAdmin)
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-indigo-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-200">
          <div className="mb-3">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {user.name}
            </p>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              {user.role === 'admin' ? 'HR Administrator' : 'Employee'} ·{' '}
              {user.department}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-xs bg-white h-full border-r border-slate-200 flex flex-col z-50">
            <div className="h-16 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-base font-bold text-slate-900">
                HRQueryBot
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems
                .filter((item) => !item.adminOnly || isAdmin)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                        active
                          ? 'bg-indigo-50 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 md:pl-[256px] flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8 sticky top-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] text-slate-500 truncate hidden sm:block">
                {currentHeading.breadcrumb}
              </p>
              <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate">
                {currentHeading.title}
              </h2>
            </div>
          </div>

          <div className="shrink-0">
            {activeTab !== 'chat' ? (
              <button
                type="button"
                onClick={() => {
                  setActiveSessionId(null);
                  setActiveTab('chat');
                }}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>New HR Chat</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('policies')}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Browse Policies</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'overview' && (
            <EmployeeDashboard
              user={user}
              documents={documents}
              sessions={sessions}
              suggestedQuestions={suggestedQuestions}
              topAsked={topAsked}
              onStartChatWithQuestion={handleStartChatWithQuestion}
              onOpenSession={handleOpenSession}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'chat' && (
            <ChatWorkspace
              sessions={sessions}
              activeSessionId={activeSessionId}
              pendingQuestion={pendingQuestion}
              suggestedQuestions={suggestedQuestions}
              onClearPendingQuestion={() => setPendingQuestion(null)}
              onSessionsChanged={() => void loadWorkspaceData()}
              onSelectSession={(id) => setActiveSessionId(id)}
            />
          )}

          {activeTab === 'policies' && (
            <PolicyLibrary
              documents={documents}
              isAdmin={false}
              onDocumentsChanged={loadWorkspaceData}
              onAskAboutCategory={(category) =>
                handleStartChatWithQuestion(
                  `What are our key guidelines under ${category}?`,
                  category,
                )
              }
            />
          )}

          {activeTab === 'admin-docs' && isAdmin && (
            <PolicyLibrary
              documents={documents}
              isAdmin={true}
              onDocumentsChanged={loadWorkspaceData}
              onAskAboutCategory={(category) =>
                handleStartChatWithQuestion(
                  `What are our key guidelines under ${category}?`,
                  category,
                )
              }
            />
          )}

          {activeTab === 'admin-analytics' && isAdmin && (
            <AdminDashboard currentUserId={user.id} />
          )}

          {activeTab === 'profile' && (
            <UserProfileView
              user={user}
              onUserUpdated={(updatedUser) => setUser(updatedUser)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
