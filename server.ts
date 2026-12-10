import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  appendChatMessage,
  createChatSession,
  deleteUserSession,
  getAdminAnalytics,
  getAdminQueryLogs,
  getRecentUserChatHistory,
  getSessionMessages,
  getSessionOwnedByUser,
  getTopFaqs,
  listUserSessions,
  upsertFeedback,
} from './src/db/chat.ts';
import {
  createDocumentRecord,
  deleteDocumentById,
  getProcessedChunksForRetrieval,
  listAllDocuments,
  markDocumentFailed,
  saveDocumentChunksAndMarkProcessed,
} from './src/db/documents.ts';
import {
  createLocalUser,
  findUserByEmail,
  hasAnyAdmin,
  listAllUsers,
  setUserRole,
  updateUserProfile,
} from './src/db/users.ts';
import { hashPassword, signJwt, verifyPassword } from './src/lib/auth-jwt.ts';
import {
  generateEmbedding,
  generateEmbeddingsBatch,
  generateGroundedHrAnswer,
} from './src/lib/gemini.ts';
import {
  computeKeywordBoost,
  cosineSimilarity,
  extractDocumentText,
  splitTextIntoChunks,
} from './src/lib/rag-pipeline.ts';
import { STARTER_HR_POLICY_DOCS } from './src/lib/sample-handbook.ts';
import {
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { HR_CATEGORIES } from './src/types/hr.ts';

dotenv.config();

const PORT = Number(process.env['PORT'] || 3000);
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExt = ['.pdf', '.docx', '.txt'];
    if (!allowedExt.includes(ext)) {
      cb(new Error('Only PDF, DOCX, and TXT files are supported.'));
      return;
    }
    cb(null, true);
  },
});

function detectFileType(fileName: string): 'pdf' | 'docx' | 'txt' | null {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx') return 'docx';
  if (ext === '.txt') return 'txt';
  return null;
}

function serializeUser(user: {
  id: number;
  uid: string;
  email: string;
  name: string;
  department: string;
  role: string;
  createdAt: Date;
}) {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name,
    department: user.department,
    role: user.role === 'admin' ? 'admin' : 'employee',
    createdAt: user.createdAt.toISOString(),
  };
}

async function ingestDocumentPipeline(params: {
  title: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  buffer: Buffer;
  category: string;
  uploadedById: number;
}) {
  const docRecord = await createDocumentRecord({
    title: params.title,
    fileName: params.fileName,
    fileType: params.fileType,
    fileSize: params.buffer.byteLength,
    category: params.category,
    uploadedById: params.uploadedById,
  });

  try {
    const extractedText = await extractDocumentText(
      params.buffer,
      params.fileType,
    );
    if (!extractedText || extractedText.length < 20) {
      throw new Error(
        'Document contains insufficient readable text to index.',
      );
    }

    const chunks = splitTextIntoChunks(extractedText, 900, 150);
    if (chunks.length === 0) {
      throw new Error('Failed to split document into text chunks.');
    }

    const embeddings = await generateEmbeddingsBatch(
      chunks.map((c) => c.content),
    );

    await saveDocumentChunksAndMarkProcessed(
      docRecord.id,
      chunks.map((chunk, idx) => ({
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        embedding: embeddings[idx]!,
        metadata: {
          documentTitle: params.title,
          fileName: params.fileName,
          category: params.category,
          chunkIndex: chunk.chunkIndex,
          charStart: chunk.charStart,
          charEnd: chunk.charEnd,
        },
      })),
    );

    return {
      ...docRecord,
      status: 'processed' as const,
      chunkCount: chunks.length,
      errorMessage: null,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Document ingestion failed';
    await markDocumentFailed(docRecord.id, message);
    throw err;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'hrquerybot' });
  });

  // =========================================================================
  // AUTHENTICATION ROUTES
  // =========================================================================
  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    try {
      const adminExists = await hasAnyAdmin();
      res.json({ hasAdmin: adminExists });
    } catch (error) {
      console.error('Bootstrap status failed:', error);
      res.status(500).json({ error: 'Unable to check system status' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const { name, email, password, department, claimInitialAdmin } =
        req.body as {
          name?: string;
          email?: string;
          password?: string;
          department?: string;
          claimInitialAdmin?: boolean;
        };

      if (!name || typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Full name must be at least 2 characters.' });
        return;
      }
      if (
        !email ||
        typeof email !== 'string' ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ) {
        res.status(400).json({ error: 'Please enter a valid work email address.' });
        return;
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        res.status(400).json({
          error: 'Password must be at least 8 characters long.',
        });
        return;
      }

      const existing = await findUserByEmail(email);
      if (existing) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in.',
        });
        return;
      }

      const adminExists = await hasAnyAdmin();
      const role: 'admin' | 'employee' =
        !adminExists && claimInitialAdmin ? 'admin' : 'employee';

      const passwordHash = await hashPassword(password);
      const uid = `local:${crypto.randomUUID()}`;
      const user = await createLocalUser({
        uid,
        email: email.trim().toLowerCase(),
        name: name.trim(),
        department:
          typeof department === 'string' && department.trim()
            ? department.trim()
            : 'General',
        role,
        passwordHash,
      });

      const token = signJwt({
        sub: user.uid,
        userId: user.id,
        email: user.email,
        role,
      });

      res.status(201).json({
        token,
        user: serializeUser(user),
      });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body as {
        email?: string;
        password?: string;
      };

      if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const user = await findUserByEmail(email);
      if (!user || !user.passwordHash) {
        res.status(401).json({
          error:
            'Invalid email or password. If you registered with Google, please use Google Sign-In.',
        });
        return;
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const role = user.role === 'admin' ? 'admin' : 'employee';
      const token = signJwt({
        sub: user.uid,
        userId: user.id,
        email: user.email,
        role,
      });

      res.json({
        token,
        user: serializeUser(user),
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: serializeUser(req.dbUser!) });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { name, department } = req.body as {
        name?: string;
        department?: string;
      };
      if (name !== undefined && (typeof name !== 'string' || name.trim().length < 2)) {
        res.status(400).json({ error: 'Name must be at least 2 characters.' });
        return;
      }
      if (department !== undefined && typeof department !== 'string') {
        res.status(400).json({ error: 'Invalid department value.' });
        return;
      }

      const updated = await updateUserProfile(req.dbUser!.id, {
        name: name?.trim(),
        department: department?.trim(),
      });
      if (!updated) {
        res.status(404).json({ error: 'User profile not found.' });
        return;
      }
      res.json({ user: serializeUser(updated) });
    } catch (error) {
      console.error('Profile update failed:', error);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  // =========================================================================
  // DOCUMENT INGESTION & MANAGEMENT ROUTES
  // =========================================================================
  app.get('/api/documents', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const docs = await listAllDocuments();
      res.json({
        documents: docs.map((d) => ({
          ...d,
          createdAt: d.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('Failed to list documents:', error);
      res.status(500).json({ error: 'Failed to load HR documents.' });
    }
  });

  app.post(
    '/api/documents/upload',
    requireAuth,
    requireAdmin,
    upload.single('file'),
    async (req: AuthRequest, res) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Please select a PDF, DOCX, or TXT file to upload.' });
          return;
        }

        const safeFileName = path.basename(file.originalname).replace(/[^\w.\-\s()]/g, '_');
        const fileType = detectFileType(safeFileName);
        if (!fileType) {
          res.status(400).json({ error: 'Unsupported file format. Upload PDF, DOCX, or TXT.' });
          return;
        }

        const rawTitle =
          typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const title =
          rawTitle || safeFileName.replace(/\.(pdf|docx|txt)$/i, '');

        const rawCategory =
          typeof req.body?.category === 'string' ? req.body.category.trim() : '';
        const category = (HR_CATEGORIES as readonly string[]).includes(rawCategory)
          ? rawCategory
          : 'Company Policies';

        const ingested = await ingestDocumentPipeline({
          title,
          fileName: safeFileName,
          fileType,
          buffer: file.buffer,
          category,
          uploadedById: req.dbUser!.id,
        });

        res.status(201).json({
          document: {
            ...ingested,
            createdAt: ingested.createdAt.toISOString(),
            uploadedByName: req.dbUser!.name,
          },
        });
      } catch (error) {
        console.error('Document upload error:', error);
        const msg =
          error instanceof Error ? error.message : 'Failed to process document.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/documents/load-starter-pack',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res) => {
      try {
        const existingDocs = await listAllDocuments();
        const existingFiles = new Set(existingDocs.map((d) => d.fileName));
        const createdDocs = [];

        for (const starter of STARTER_HR_POLICY_DOCS) {
          if (existingFiles.has(starter.fileName)) {
            continue;
          }
          const ingested = await ingestDocumentPipeline({
            title: starter.title,
            fileName: starter.fileName,
            fileType: 'txt',
            buffer: Buffer.from(starter.content, 'utf8'),
            category: starter.category,
            uploadedById: req.dbUser!.id,
          });
          createdDocs.push({
            ...ingested,
            createdAt: ingested.createdAt.toISOString(),
            uploadedByName: req.dbUser!.name,
          });
        }

        res.status(201).json({
          addedCount: createdDocs.length,
          documents: createdDocs,
        });
      } catch (error) {
        console.error('Starter pack ingestion error:', error);
        const msg =
          error instanceof Error
            ? error.message
            : 'Failed to load starter HR policy pack.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/documents/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res) => {
      try {
        const docId = Number(req.params['id']);
        if (!Number.isInteger(docId) || docId <= 0) {
          res.status(400).json({ error: 'Invalid document ID.' });
          return;
        }
        const deleted = await deleteDocumentById(docId);
        if (!deleted) {
          res.status(404).json({ error: 'Document not found.' });
          return;
        }
        res.json({ deletedId: deleted.id });
      } catch (error) {
        console.error('Delete document error:', error);
        res.status(500).json({ error: 'Failed to delete document.' });
      }
    },
  );

  // =========================================================================
  // RAG CHAT & SESSION ROUTES
  // =========================================================================
  app.get('/api/chat/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessions = await listUserSessions(req.dbUser!.id);
      res.json({
        sessions: sessions.map((s) => ({
          ...s,
          createdAt: s.createdAt.toISOString(),
          updatedAt: s.updatedAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('Failed to list chat sessions:', error);
      res.status(500).json({ error: 'Failed to load chat sessions.' });
    }
  });

  app.get(
    '/api/chat/sessions/:id',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const sessionId = Number(req.params['id']);
        if (!Number.isInteger(sessionId) || sessionId <= 0) {
          res.status(400).json({ error: 'Invalid session ID.' });
          return;
        }
        const session = await getSessionOwnedByUser(sessionId, req.dbUser!.id);
        if (!session) {
          res.status(404).json({ error: 'Chat session not found.' });
          return;
        }
        const messages = await getSessionMessages(session.id);
        res.json({
          session: {
            ...session,
            createdAt: session.createdAt.toISOString(),
            updatedAt: session.updatedAt.toISOString(),
          },
          messages: messages.map((m) => ({
            ...m,
            createdAt: m.createdAt.toISOString(),
          })),
        });
      } catch (error) {
        console.error('Failed to load session:', error);
        res.status(500).json({ error: 'Failed to load conversation.' });
      }
    },
  );

  app.delete(
    '/api/chat/sessions/:id',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const sessionId = Number(req.params['id']);
        if (!Number.isInteger(sessionId) || sessionId <= 0) {
          res.status(400).json({ error: 'Invalid session ID.' });
          return;
        }
        const deleted = await deleteUserSession(sessionId, req.dbUser!.id);
        if (!deleted) {
          res.status(404).json({ error: 'Chat session not found.' });
          return;
        }
        res.json({ deletedId: deleted.id });
      } catch (error) {
        console.error('Failed to delete session:', error);
        res.status(500).json({ error: 'Failed to delete conversation.' });
      }
    },
  );

  app.get('/api/chat/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const history = await getRecentUserChatHistory(req.dbUser!.id, 40);
      res.json({
        history: history.map((h) => ({
          ...h,
          createdAt: h.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('Failed to fetch chat history:', error);
      res.status(500).json({ error: 'Failed to load conversation history.' });
    }
  });

  app.get('/api/chat/faqs', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const topAsked = await getTopFaqs(6);
      res.json({
        topAsked,
        suggestedQuestions: [
          {
            category: 'Leave Management',
            question: 'How many days of Annual Earned Leave do full-time employees accrue, and can unused days be carried forward?',
          },
          {
            category: 'Work From Home',
            question: 'What is our hybrid Work From Home policy and home-office equipment reimbursement?',
          },
          {
            category: 'Payroll and Salary',
            question: 'When are monthly salaries disbursed and what is the deadline for expense reimbursements?',
          },
          {
            category: 'Employee Benefits',
            question: 'Who is covered under the company health insurance plan and what wellness stipends are offered?',
          },
          {
            category: 'Performance Management',
            question: 'When do mid-year and annual performance reviews take place?',
          },
          {
            category: 'Company Policies',
            question: 'What is the resignation notice period during probation and after confirmation?',
          },
        ],
      });
    } catch (error) {
      console.error('Failed to load FAQs:', error);
      res.status(500).json({ error: 'Failed to load FAQs.' });
    }
  });

  app.post('/api/chat/ask', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { question, sessionId, category } = req.body as {
        question?: string;
        sessionId?: number;
        category?: string;
      };

      const cleanQuestion = typeof question === 'string' ? question.trim() : '';
      if (!cleanQuestion) {
        res.status(400).json({ error: 'Please enter an HR question.' });
        return;
      }
      if (cleanQuestion.length > 2000) {
        res.status(400).json({ error: 'Question must be under 2,000 characters.' });
        return;
      }

      let activeSession;
      if (sessionId !== undefined && sessionId !== null) {
        const parsedSessionId = Number(sessionId);
        if (!Number.isInteger(parsedSessionId) || parsedSessionId <= 0) {
          res.status(400).json({ error: 'Invalid chat session ID.' });
          return;
        }
        activeSession = await getSessionOwnedByUser(
          parsedSessionId,
          req.dbUser!.id,
        );
        if (!activeSession) {
          res.status(404).json({ error: 'Chat session not found.' });
          return;
        }
      } else {
        activeSession = await createChatSession({
          userId: req.dbUser!.id,
          title:
            cleanQuestion.length > 56
              ? `${cleanQuestion.slice(0, 53)}...`
              : cleanQuestion,
          category: category || 'All Categories',
        });
      }

      const existingMessages = await getSessionMessages(activeSession.id);
      const historyForModel = existingMessages.map((m) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as
          | 'user'
          | 'assistant',
        content: m.content,
      }));

      // Save user message first
      const savedUserMsg = await appendChatMessage({
        sessionId: activeSession.id,
        role: 'user',
        content: cleanQuestion,
        sources: [],
        grounded: true,
      });

      // Build retrieval query (incorporate previous user turn for short follow-ups)
      const lastUserTurn = [...existingMessages]
        .reverse()
        .find((m) => m.role === 'user');
      const retrievalQuery =
        cleanQuestion.split(/\s+/).length <= 7 && lastUserTurn
          ? `${lastUserTurn.content} ${cleanQuestion}`
          : cleanQuestion;

      // Perform genuine vector retrieval over PostgreSQL stored document embeddings
      const chunks = await getProcessedChunksForRetrieval(category);

      let ragResult;
      if (chunks.length === 0) {
        ragResult = await generateGroundedHrAnswer({
          question: cleanQuestion,
          conversationHistory: historyForModel,
          retrievedChunks: [],
        });
      } else {
        const queryEmbedding = await generateEmbedding(retrievalQuery);
        const scored = chunks
          .map((chunk) => {
            const vectorSim = cosineSimilarity(
              queryEmbedding,
              chunk.embedding,
            );
            const kwBoost =
              vectorSim >= 0.34
                ? computeKeywordBoost(retrievalQuery, chunk.content)
                : 0;
            return {
              documentId: chunk.documentId,
              documentTitle: chunk.docTitle,
              fileName: chunk.docFileName,
              category: chunk.docCategory,
              chunkIndex: chunk.chunkIndex,
              content: chunk.content,
              similarity: vectorSim,
              combinedScore: vectorSim + kwBoost,
            };
          })
          .filter((item) => item.similarity >= 0.36)
          .sort((a, b) => b.combinedScore - a.combinedScore)
          .slice(0, 5);

        ragResult = await generateGroundedHrAnswer({
          question: cleanQuestion,
          conversationHistory: historyForModel,
          retrievedChunks: scored,
        });
      }

      const savedAssistantMsg = await appendChatMessage({
        sessionId: activeSession.id,
        role: 'assistant',
        content: ragResult.answer,
        sources: ragResult.sources,
        grounded: ragResult.grounded,
      });

      res.json({
        session: {
          ...activeSession,
          createdAt: activeSession.createdAt.toISOString(),
          updatedAt: new Date().toISOString(),
        },
        userMessage: {
          ...savedUserMsg,
          createdAt: savedUserMsg.createdAt.toISOString(),
        },
        assistantMessage: {
          ...savedAssistantMsg,
          feedbackRating: null,
          createdAt: savedAssistantMsg.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('RAG ask error:', error);
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to process your question.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/chat/feedback', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { messageId, rating, comment } = req.body as {
        messageId?: number;
        rating?: 'helpful' | 'not_helpful';
        comment?: string;
      };

      const parsedId = Number(messageId);
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        res.status(400).json({ error: 'Invalid message ID.' });
        return;
      }
      if (rating !== 'helpful' && rating !== 'not_helpful') {
        res.status(400).json({ error: 'Rating must be helpful or not_helpful.' });
        return;
      }

      const saved = await upsertFeedback({
        messageId: parsedId,
        userId: req.dbUser!.id,
        rating,
        comment,
      });

      if (!saved) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      res.json({ feedback: saved });
    } catch (error) {
      console.error('Feedback error:', error);
      res.status(500).json({ error: 'Failed to save feedback.' });
    }
  });

  // =========================================================================
  // ADMIN ROUTES
  // =========================================================================
  app.get(
    '/api/admin/users',
    requireAuth,
    requireAdmin,
    async (_req: AuthRequest, res) => {
      try {
        const usersList = await listAllUsers();
        res.json({
          users: usersList.map((u) => ({
            ...u,
            role: u.role === 'admin' ? 'admin' : 'employee',
            createdAt: u.createdAt.toISOString(),
          })),
        });
      } catch (error) {
        console.error('Admin users fetch failed:', error);
        res.status(500).json({ error: 'Failed to load employee accounts.' });
      }
    },
  );

  app.patch(
    '/api/admin/users/:id/role',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res) => {
      try {
        const targetId = Number(req.params['id']);
        const { role } = req.body as { role?: string };
        if (!Number.isInteger(targetId) || targetId <= 0) {
          res.status(400).json({ error: 'Invalid user ID.' });
          return;
        }
        if (role !== 'admin' && role !== 'employee') {
          res.status(400).json({ error: 'Role must be admin or employee.' });
          return;
        }
        if (targetId === req.dbUser!.id && role !== 'admin') {
          res.status(400).json({
            error: 'You cannot revoke your own administrator privileges.',
          });
          return;
        }

        const updated = await setUserRole(targetId, role);
        if (!updated) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        res.json({
          user: {
            ...updated,
            createdAt: updated.createdAt.toISOString(),
          },
        });
      } catch (error) {
        console.error('Role update failed:', error);
        res.status(500).json({ error: 'Failed to update user role.' });
      }
    },
  );

  app.get(
    '/api/admin/analytics',
    requireAuth,
    requireAdmin,
    async (_req: AuthRequest, res) => {
      try {
        const analytics = await getAdminAnalytics();
        res.json({ analytics });
      } catch (error) {
        console.error('Admin analytics failed:', error);
        res.status(500).json({ error: 'Failed to compute analytics.' });
      }
    },
  );

  app.get(
    '/api/admin/queries',
    requireAuth,
    requireAdmin,
    async (_req: AuthRequest, res) => {
      try {
        const queries = await getAdminQueryLogs(80);
        res.json({ queries });
      } catch (error) {
        console.error('Admin queries failed:', error);
        res.status(500).json({ error: 'Failed to load employee query logs.' });
      }
    },
  );

  // Express error handler (handles Multer file limits & JSON syntax errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  // Vite dev middleware or production static assets
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HRQueryBot server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HRQueryBot server:', err);
  process.exit(1);
});
