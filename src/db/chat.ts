import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  chatMessages,
  chatSessions,
  documents,
  documentChunks,
  feedback,
  users,
  type SourceReference,
} from './schema.ts';
import type { AdminAnalyticsDTO, AdminQueryLogDTO } from '../types/hr.ts';

export async function createChatSession(params: {
  userId: number;
  title: string;
  category?: string;
}) {
  try {
    const result = await db
      .insert(chatSessions)
      .values({
        userId: params.userId,
        title: params.title.slice(0, 120),
        category: params.category || 'All Categories',
      })
      .returning();
    return result[0]!;
  } catch (error) {
    console.error('Failed to create chat session:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getSessionOwnedByUser(
  sessionId: number,
  userId: number,
) {
  try {
    const rows = await db
      .select()
      .from(chatSessions)
      .where(
        and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)),
      )
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Failed to fetch chat session:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function listUserSessions(userId: number) {
  try {
    const sessions = await db
      .select({
        id: chatSessions.id,
        title: chatSessions.title,
        category: chatSessions.category,
        createdAt: chatSessions.createdAt,
        updatedAt: chatSessions.updatedAt,
      })
      .from(chatSessions)
      .where(eq(chatSessions.userId, userId))
      .orderBy(desc(chatSessions.updatedAt));

    if (sessions.length === 0) return [];

    const sessionIds = sessions.map((s) => s.id);
    const counts = await db
      .select({
        sessionId: chatMessages.sessionId,
        count: sql<number>`count(*)::int`,
      })
      .from(chatMessages)
      .where(inArray(chatMessages.sessionId, sessionIds))
      .groupBy(chatMessages.sessionId);

    const countMap = new Map(counts.map((c) => [c.sessionId, c.count]));
    return sessions.map((s) => ({
      ...s,
      messageCount: countMap.get(s.id) ?? 0,
    }));
  } catch (error) {
    console.error('Failed to list chat sessions:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function deleteUserSession(sessionId: number, userId: number) {
  try {
    const deleted = await db
      .delete(chatSessions)
      .where(
        and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)),
      )
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    console.error('Failed to delete chat session:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getSessionMessages(sessionId: number) {
  try {
    const rows = await db
      .select({
        id: chatMessages.id,
        sessionId: chatMessages.sessionId,
        role: chatMessages.role,
        content: chatMessages.content,
        sources: chatMessages.sources,
        grounded: chatMessages.grounded,
        createdAt: chatMessages.createdAt,
        feedbackRating: feedback.rating,
      })
      .from(chatMessages)
      .leftJoin(feedback, eq(chatMessages.id, feedback.messageId))
      .where(eq(chatMessages.sessionId, sessionId))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));

    return rows;
  } catch (error) {
    console.error('Failed to get session messages:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function appendChatMessage(params: {
  sessionId: number;
  role: 'user' | 'assistant';
  content: string;
  sources?: SourceReference[];
  grounded?: boolean;
}) {
  try {
    const inserted = await db
      .insert(chatMessages)
      .values({
        sessionId: params.sessionId,
        role: params.role,
        content: params.content,
        sources: params.sources ?? [],
        grounded: params.grounded ?? true,
      })
      .returning();

    await db
      .update(chatSessions)
      .set({ updatedAt: new Date() })
      .where(eq(chatSessions.id, params.sessionId));

    return inserted[0]!;
  } catch (error) {
    console.error('Failed to append chat message:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getRecentUserChatHistory(userId: number, limit = 30) {
  try {
    const rows = await db
      .select({
        id: chatMessages.id,
        sessionId: chatMessages.sessionId,
        sessionTitle: chatSessions.title,
        category: chatSessions.category,
        role: chatMessages.role,
        content: chatMessages.content,
        sources: chatMessages.sources,
        grounded: chatMessages.grounded,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(chatSessions, eq(chatMessages.sessionId, chatSessions.id))
      .where(eq(chatSessions.userId, userId))
      .orderBy(desc(chatMessages.createdAt))
      .limit(limit);

    return rows;
  } catch (error) {
    console.error('Failed to fetch user chat history:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function upsertFeedback(params: {
  messageId: number;
  userId: number;
  rating: 'helpful' | 'not_helpful';
  comment?: string;
}) {
  try {
    // Verify message belongs to a session owned by user
    const msgRows = await db
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        sessionUserId: chatSessions.userId,
      })
      .from(chatMessages)
      .innerJoin(chatSessions, eq(chatMessages.sessionId, chatSessions.id))
      .where(eq(chatMessages.id, params.messageId))
      .limit(1);

    const msg = msgRows[0];
    if (!msg || msg.sessionUserId !== params.userId) {
      return null;
    }
    if (msg.role !== 'assistant') {
      throw new Error('Feedback can only be submitted on assistant responses.');
    }

    const result = await db
      .insert(feedback)
      .values({
        messageId: params.messageId,
        userId: params.userId,
        rating: params.rating,
        comment: params.comment?.trim() || null,
      })
      .onConflictDoUpdate({
        target: feedback.messageId,
        set: {
          rating: params.rating,
          comment: params.comment?.trim() || null,
        },
      })
      .returning();

    return result[0]!;
  } catch (error) {
    console.error('Failed to save feedback:', error);
    if (error instanceof Error && error.message.includes('assistant responses')) {
      throw error;
    }
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getTopFaqs(limit = 6): Promise<
  Array<{ question: string; count: number; category: string }>
> {
  try {
    const rows = await db
      .select({
        question: chatMessages.content,
        category: chatSessions.category,
        count: sql<number>`count(*)::int`,
      })
      .from(chatMessages)
      .innerJoin(chatSessions, eq(chatMessages.sessionId, chatSessions.id))
      .where(eq(chatMessages.role, 'user'))
      .groupBy(chatMessages.content, chatSessions.category)
      .orderBy(desc(sql`count(*)`))
      .limit(limit);

    return rows;
  } catch (error) {
    console.error('Failed to get top FAQs:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getAdminAnalytics(): Promise<AdminAnalyticsDTO> {
  try {
    const [
      userCountRows,
      docRows,
      chunkCountRows,
      sessionCountRows,
      assistantMsgRows,
      feedbackRows,
      topFaqs,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db
        .select({
          category: documents.category,
          status: documents.status,
          chunkCount: documents.chunkCount,
        })
        .from(documents),
      db.select({ count: sql<number>`count(*)::int` }).from(documentChunks),
      db.select({ count: sql<number>`count(*)::int` }).from(chatSessions),
      db
        .select({
          grounded: chatMessages.grounded,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .where(eq(chatMessages.role, 'assistant')),
      db.select({ rating: feedback.rating }).from(feedback),
      getTopFaqs(6),
    ]);

    const totalUsers = userCountRows[0]?.count ?? 0;
    const totalDocuments = docRows.length;
    const processedDocuments = docRows.filter(
      (d) => d.status === 'processed',
    ).length;
    const totalChunks = chunkCountRows[0]?.count ?? 0;
    const totalSessions = sessionCountRows[0]?.count ?? 0;

    const totalQueries = assistantMsgRows.length;
    const groundedQueries = assistantMsgRows.filter((m) => m.grounded).length;
    const unansweredQueries = totalQueries - groundedQueries;

    const helpfulCount = feedbackRows.filter(
      (f) => f.rating === 'helpful',
    ).length;
    const notHelpfulCount = feedbackRows.filter(
      (f) => f.rating === 'not_helpful',
    ).length;

    const categoryMap = new Map<
      string,
      { documentCount: number; chunkCount: number }
    >();
    for (const doc of docRows) {
      const existing = categoryMap.get(doc.category) ?? {
        documentCount: 0,
        chunkCount: 0,
      };
      existing.documentCount += 1;
      existing.chunkCount += doc.chunkCount;
      categoryMap.set(doc.category, existing);
    }

    const categoryBreakdown = Array.from(categoryMap.entries()).map(
      ([category, stats]) => ({
        category,
        documentCount: stats.documentCount,
        chunkCount: stats.chunkCount,
      }),
    );

    // Build 7-day query volume series
    const dayMap = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      dayMap.set(key, 0);
    }
    for (const msg of assistantMsgRows) {
      const key = new Date(msg.createdAt).toISOString().slice(0, 10);
      if (dayMap.has(key)) {
        dayMap.set(key, (dayMap.get(key) ?? 0) + 1);
      }
    }
    const recentDailyQueries = Array.from(dayMap.entries()).map(
      ([date, count]) => ({ date, count }),
    );

    return {
      totalUsers,
      totalDocuments,
      processedDocuments,
      totalChunks,
      totalSessions,
      totalQueries,
      groundedQueries,
      unansweredQueries,
      helpfulCount,
      notHelpfulCount,
      categoryBreakdown,
      recentDailyQueries,
      topFaqs,
    };
  } catch (error) {
    console.error('Failed to compute admin analytics:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getAdminQueryLogs(
  limit = 60,
): Promise<AdminQueryLogDTO[]> {
  try {
    const messages = await db
      .select({
        id: chatMessages.id,
        sessionId: chatMessages.sessionId,
        role: chatMessages.role,
        content: chatMessages.content,
        sources: chatMessages.sources,
        grounded: chatMessages.grounded,
        createdAt: chatMessages.createdAt,
        userName: users.name,
        userEmail: users.email,
        department: users.department,
        feedbackRating: feedback.rating,
      })
      .from(chatMessages)
      .innerJoin(chatSessions, eq(chatMessages.sessionId, chatSessions.id))
      .innerJoin(users, eq(chatSessions.userId, users.id))
      .leftJoin(feedback, eq(chatMessages.id, feedback.messageId))
      .orderBy(asc(chatMessages.sessionId), asc(chatMessages.id));

    const pairs: AdminQueryLogDTO[] = [];
    for (let i = 0; i < messages.length; i++) {
      const curr = messages[i]!;
      if (curr.role === 'assistant') {
        const prev = i > 0 ? messages[i - 1] : null;
        const questionText =
          prev && prev.sessionId === curr.sessionId && prev.role === 'user'
            ? prev.content
            : '(Follow-up query)';
        pairs.push({
          id: curr.id,
          sessionId: curr.sessionId,
          userName: curr.userName,
          userEmail: curr.userEmail,
          department: curr.department,
          question: questionText,
          answer: curr.content,
          grounded: curr.grounded,
          feedbackRating:
            curr.feedbackRating === 'helpful' ||
            curr.feedbackRating === 'not_helpful'
              ? curr.feedbackRating
              : null,
          sourceCount: Array.isArray(curr.sources) ? curr.sources.length : 0,
          createdAt: curr.createdAt.toISOString(),
        });
      }
    }

    return pairs
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .slice(0, limit);
  } catch (error) {
    console.error('Failed to fetch admin query logs:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}
