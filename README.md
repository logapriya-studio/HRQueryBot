# HRQueryBot — AI-Powered HR Query Assistant Using RAG

HRQueryBot is an enterprise HR policy assistant powered by Retrieval-Augmented Generation (RAG), Google Gemini (`gemini-4-hydrogen` + `gemini-embedding-2`), PostgreSQL, and Firebase Authentication.

## Architecture

1. **Document Ingestion Pipeline**:
   - HR Administrators upload PDF, DOCX, or TXT policy documents (or ingest the starter HR policy pack).
   - Text is extracted (`unpdf` for PDF, `mammoth` for DOCX, UTF-8 for TXT) and split into overlapping semantic chunks (`900` chars with `150` char overlap).
   - Each chunk is embedded using `gemini-embedding-2` via `@google/genai` on the server and persisted in PostgreSQL (`document_chunks` table).

2. **Grounded Question Answering (RAG)**:
   - Employee questions are embedded with `gemini-embedding-2` and matched via cosine similarity against indexed policy chunks in PostgreSQL.
   - Retrieved excerpts and recent conversation turns are sent to `gemini-4-hydrogen` with strict grounding instructions.
   - Answers cite the exact source document titles, file names, categories, chunk numbers, and similarity scores.
   - When no reliable policy clause exists, HRQueryBot responds with:
     > *"I couldn't find a reliable answer in the available HR policy documents. Please contact your HR department."*

3. **Security & Role-Based Access Control**:
   - Supports Google Sign-In (Firebase Auth ID token verification via `firebase-admin`) and work email/password accounts (`scrypt` password hashing + HS256 JWTs).
   - Admin routes (`/api/documents/upload`, `/api/documents/:id`, `/api/admin/*`) enforce `role === 'admin'` on the server.
   - All API keys (`GEMINI_API_KEY`) and database credentials remain strictly server-side.

## Folder Structure

```
├── server.ts                      # Express API + Vite dev/prod server
├── src/
│   ├── App.tsx                    # Main workspace shell & navigation
│   ├── db/
│   │   ├── drizzle.config.ts      # Drizzle Kit PostgreSQL configuration
│   │   ├── index.ts               # pg.Pool connection pool
│   │   ├── schema.ts              # PostgreSQL tables (users, documents, document_chunks, chat_sessions, chat_messages, feedback)
│   │   ├── users.ts               # User data layer & atomic upsert
│   │   ├── documents.ts           # Document & vector chunk queries
│   │   └── chat.ts                # Sessions, messages, feedback & analytics queries
│   ├── lib/
│   │   ├── auth-jwt.ts            # scrypt password hashing & HS256 JWT helpers
│   │   ├── firebase.ts            # Client Firebase Auth & authFetch
│   │   ├── firebase-admin.ts      # Server-side Firebase Admin verifier
│   │   ├── gemini.ts              # Server-side @google/genai LLM & embeddings
│   │   ├── rag-pipeline.ts        # PDF/DOCX/TXT extraction, chunking & cosine similarity
│   │   └── sample-handbook.ts     # Starter HR policy handbook documents
│   ├── middleware/
│   │   └── auth.ts                # requireAuth & requireAdmin middleware
│   ├── types/
│   │   └── hr.ts                  # Shared TypeScript interfaces & HR categories
│   └── components/
│       ├── AuthPortal.tsx         # Sign-in & employee registration UI
│       ├── EmployeeDashboard.tsx  # Employee overview, categories, FAQs & history
│       ├── ChatWorkspace.tsx      # Real-time RAG chat, citations & feedback
│       ├── PolicyLibrary.tsx      # Policy viewer & Admin document upload console
│       ├── AdminDashboard.tsx     # Analytics, query logs & user management
│       └── UserProfileView.tsx    # Profile settings view
└── package.json
```

## REST API Endpoints

- **Authentication**: `GET /api/auth/bootstrap-status`, `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/profile`
- **Documents**: `GET /api/documents`, `POST /api/documents/upload` (Admin), `POST /api/documents/load-starter-pack` (Admin), `DELETE /api/documents/:id` (Admin)
- **Chat**: `POST /api/chat/ask`, `GET /api/chat/sessions`, `GET /api/chat/sessions/:id`, `DELETE /api/chat/sessions/:id`, `GET /api/chat/history`, `GET /api/chat/faqs`, `POST /api/chat/feedback`
- **Admin**: `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `GET /api/admin/analytics`, `GET /api/admin/queries`

## Local Setup & Deployment

1. Configure environment variables in `.env` (see `.env.example` for `GEMINI_API_KEY` and `APP_URL`, plus `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`).
2. Push schema to PostgreSQL: `npx drizzle-kit push --config=src/db/drizzle.config.ts`
3. Install dependencies and start development server:
   ```bash
   npm install
   npm run dev
   ```
4. Build and run in production:
   ```bash
   npm run build
   npm start
   ```
