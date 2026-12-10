import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  documentChunks,
  documents,
  users,
  type ChunkMetadata,
} from './schema.ts';

export async function createDocumentRecord(params: {
  title: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSize: number;
  category: string;
  uploadedById: number;
}) {
  try {
    const result = await db
      .insert(documents)
      .values({
        title: params.title,
        fileName: params.fileName,
        fileType: params.fileType,
        fileSize: params.fileSize,
        category: params.category,
        status: 'processing',
        chunkCount: 0,
        uploadedById: params.uploadedById,
      })
      .returning();
    return result[0]!;
  } catch (error) {
    console.error('Failed to insert document record:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function saveDocumentChunksAndMarkProcessed(
  documentId: number,
  chunks: Array<{
    chunkIndex: number;
    content: string;
    embedding: number[];
    metadata: ChunkMetadata;
  }>,
) {
  try {
    await db.transaction(async (tx) => {
      if (chunks.length > 0) {
        await tx.insert(documentChunks).values(
          chunks.map((chunk) => ({
            documentId,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            embedding: chunk.embedding,
            metadata: chunk.metadata,
          })),
        );
      }
      await tx
        .update(documents)
        .set({
          status: 'processed',
          chunkCount: chunks.length,
          errorMessage: null,
        })
        .where(eq(documents.id, documentId));
    });
  } catch (error) {
    console.error('Failed to persist document chunks:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function markDocumentFailed(
  documentId: number,
  errorMessage: string,
) {
  try {
    await db
      .update(documents)
      .set({
        status: 'failed',
        errorMessage: errorMessage.slice(0, 500),
      })
      .where(eq(documents.id, documentId));
  } catch (error) {
    console.error('Failed to mark document failed:', error);
  }
}

export async function listAllDocuments() {
  try {
    const rows = await db
      .select({
        id: documents.id,
        title: documents.title,
        fileName: documents.fileName,
        fileType: documents.fileType,
        fileSize: documents.fileSize,
        category: documents.category,
        status: documents.status,
        chunkCount: documents.chunkCount,
        errorMessage: documents.errorMessage,
        createdAt: documents.createdAt,
        uploadedByName: users.name,
      })
      .from(documents)
      .leftJoin(users, eq(documents.uploadedById, users.id))
      .orderBy(desc(documents.createdAt));

    return rows;
  } catch (error) {
    console.error('Failed to list documents:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function deleteDocumentById(documentId: number) {
  try {
    const deleted = await db
      .delete(documents)
      .where(eq(documents.id, documentId))
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    console.error('Failed to delete document:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getProcessedChunksForRetrieval(categoryFilter?: string) {
  try {
    const baseQuery = db
      .select({
        id: documentChunks.id,
        documentId: documentChunks.documentId,
        chunkIndex: documentChunks.chunkIndex,
        content: documentChunks.content,
        embedding: documentChunks.embedding,
        metadata: documentChunks.metadata,
        docCategory: documents.category,
        docTitle: documents.title,
        docFileName: documents.fileName,
      })
      .from(documentChunks)
      .innerJoin(documents, eq(documentChunks.documentId, documents.id))
      .where(eq(documents.status, 'processed'));

    const rows = await baseQuery;
    if (
      categoryFilter &&
      categoryFilter !== 'All Categories' &&
      categoryFilter.trim().length > 0
    ) {
      const filtered = rows.filter((r) => r.docCategory === categoryFilter);
      // If the user filtered by a category that has docs, prioritize those; otherwise fall back to all
      if (filtered.length > 0) {
        return filtered;
      }
    }
    return rows;
  } catch (error) {
    console.error('Failed to fetch document chunks:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}
