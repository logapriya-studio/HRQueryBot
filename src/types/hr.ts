export const HR_CATEGORIES = [
  'Leave Management',
  'Attendance and Working Hours',
  'Payroll and Salary',
  'Employee Benefits',
  'Work From Home',
  'Recruitment',
  'Performance Management',
  'Company Policies',
] as const;

export type HRCategory = (typeof HR_CATEGORIES)[number];

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  name: string;
  department: string;
  role: 'admin' | 'employee';
  createdAt: string;
}

export interface HRDocument {
  id: number;
  title: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSize: number;
  category: string;
  status: 'processing' | 'processed' | 'failed';
  chunkCount: number;
  errorMessage: string | null;
  uploadedByName?: string | null;
  createdAt: string;
}

export interface SourceCitation {
  documentId: number;
  documentTitle: string;
  fileName: string;
  category: string;
  chunkIndex: number;
  excerpt: string;
  similarity: number;
}

export interface ChatMessageDTO {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant';
  content: string;
  sources: SourceCitation[];
  grounded: boolean;
  feedbackRating?: 'helpful' | 'not_helpful' | null;
  createdAt: string;
}

export interface ChatSessionDTO {
  id: number;
  title: string;
  category: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface AdminAnalyticsDTO {
  totalUsers: number;
  totalDocuments: number;
  processedDocuments: number;
  totalChunks: number;
  totalSessions: number;
  totalQueries: number;
  groundedQueries: number;
  unansweredQueries: number;
  helpfulCount: number;
  notHelpfulCount: number;
  categoryBreakdown: Array<{ category: string; documentCount: number; chunkCount: number }>;
  recentDailyQueries: Array<{ date: string; count: number }>;
  topFaqs: Array<{ question: string; count: number; category: string }>;
}

export interface AdminQueryLogDTO {
  id: number;
  sessionId: number;
  userName: string;
  userEmail: string;
  department: string;
  question: string;
  answer: string;
  grounded: boolean;
  feedbackRating: 'helpful' | 'not_helpful' | null;
  sourceCount: number;
  createdAt: string;
}
