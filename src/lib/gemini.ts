import { GoogleGenAI, Type } from '@google/genai';
import type { SourceCitation } from '../types/hr.ts';

const FALLBACK_NOT_FOUND_MESSAGE =
  "I couldn't find a reliable answer in the available HR policy documents. Please contact your HR department.";

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isTransient =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === maxRetries) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, 400 * Math.pow(2, attempt)),
      );
    }
  }
  throw lastError;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const ai = getAiClient();
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Cannot generate embedding for empty text.');
  }

  return withRetry(async () => {
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: cleanText,
    });
    const values = result.embeddings?.[0]?.values;
    if (!values || values.length === 0) {
      throw new Error('Embedding model returned empty vector.');
    }
    return values;
  });
}

export async function generateEmbeddingsBatch(
  texts: string[],
): Promise<number[][]> {
  const vectors: number[][] = [];
  const batchSize = 5;
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      slice.map((chunk) => generateEmbedding(chunk)),
    );
    vectors.push(...batchResults);
  }
  return vectors;
}

export interface RetrievedChunkContext {
  documentId: number;
  documentTitle: string;
  fileName: string;
  category: string;
  chunkIndex: number;
  content: string;
  similarity: number;
}

export interface RagGenerationResult {
  answer: string;
  grounded: boolean;
  sources: SourceCitation[];
}

export async function generateGroundedHrAnswer(params: {
  question: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  retrievedChunks: RetrievedChunkContext[];
}): Promise<RagGenerationResult> {
  if (params.retrievedChunks.length === 0) {
    return {
      answer: FALLBACK_NOT_FOUND_MESSAGE,
      grounded: false,
      sources: [],
    };
  }

  const ai = getAiClient();

  const contextBlock = params.retrievedChunks
    .map(
      (chunk, idx) =>
        `[Excerpt ${idx}] (Document: "${chunk.documentTitle}" | File: ${chunk.fileName} | Category: ${chunk.category} | Chunk #${chunk.chunkIndex + 1} | Similarity: ${(chunk.similarity * 100).toFixed(1)}%)\n${chunk.content}`,
    )
    .join('\n\n---\n\n');

  const historyBlock =
    params.conversationHistory.length > 0
      ? params.conversationHistory
          .slice(-6)
          .map(
            (msg) =>
              `${msg.role === 'user' ? 'Employee' : 'HRQueryBot'}: ${msg.content}`,
          )
          .join('\n')
      : 'No prior conversation turns.';

  const systemInstruction = `You are HRQueryBot, an enterprise HR policy assistant.
Your sole job is to answer employee HR questions strictly and exclusively from the provided company HR policy excerpts.

STRICT RULES:
1. Prioritize and rely ONLY on the provided HR policy excerpts. Do NOT use outside general knowledge, assumptions, or fabricated rules.
2. Never invent leave balances, salary amounts, notice periods, benefits, reimbursement limits, or company procedures that are not explicitly stated in the provided excerpts.
3. Use the recent conversation history only to resolve follow-up references (such as "what about carry-forward?" or "how do I apply for that?"), while still grounding every factual claim in the retrieved excerpts.
4. If the provided excerpts do NOT contain enough reliable information to answer the employee's question, you MUST set "grounded" to false and set "answer" to the exact string:
"${FALLBACK_NOT_FOUND_MESSAGE}"
5. When "grounded" is true, write a clear, concise, well-structured answer in plain prose or clean bullet points, and list the 0-based indices of the excerpts you actually relied upon in "usedExcerptIndices".`;

  const userPrompt = `RECENT CONVERSATION HISTORY:
${historyBlock}

RETRIEVED HR POLICY EXCERPTS:
${contextBlock}

CURRENT EMPLOYEE QUESTION:
${params.question}`;

  const response = await withRetry(async () =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            grounded: {
              type: Type.BOOLEAN,
              description:
                'True only if the provided HR policy excerpts reliably answer the question.',
            },
            answer: {
              type: Type.STRING,
              description:
                'The grounded answer or the exact fallback message if not found.',
            },
            usedExcerptIndices: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'List of 0-based excerpt indices used to construct the answer.',
            },
          },
          required: ['grounded', 'answer', 'usedExcerptIndices'],
        },
      },
    }),
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  let parsed: {
    grounded?: boolean;
    answer?: string;
    usedExcerptIndices?: number[];
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      answer: FALLBACK_NOT_FOUND_MESSAGE,
      grounded: false,
      sources: [],
    };
  }

  if (
    !parsed.grounded ||
    !parsed.answer ||
    parsed.answer.trim() === FALLBACK_NOT_FOUND_MESSAGE
  ) {
    return {
      answer: FALLBACK_NOT_FOUND_MESSAGE,
      grounded: false,
      sources: [],
    };
  }

  const validIndices = Array.from(
    new Set(
      (parsed.usedExcerptIndices ?? []).filter(
        (idx) =>
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < params.retrievedChunks.length,
      ),
    ),
  );

  const citedChunks =
    validIndices.length > 0
      ? validIndices.map((idx) => params.retrievedChunks[idx]!)
      : params.retrievedChunks.slice(0, 2);

  const sources: SourceCitation[] = citedChunks.map((chunk) => ({
    documentId: chunk.documentId,
    documentTitle: chunk.documentTitle,
    fileName: chunk.fileName,
    category: chunk.category,
    chunkIndex: chunk.chunkIndex,
    excerpt:
      chunk.content.length > 260
        ? `${chunk.content.slice(0, 257).trim()}...`
        : chunk.content,
    similarity: Number(chunk.similarity.toFixed(4)),
  }));

  return {
    answer: parsed.answer.trim(),
    grounded: true,
    sources,
  };
}
