import { asc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

const OWNER_ADMIN_EMAIL = 'logapriya2512@gmail.com';

export async function hasAnyAdmin(): Promise<boolean> {
  try {
    const rows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'admin'));
    return (rows[0]?.count ?? 0) > 0;
  } catch (error) {
    console.error('Failed to check admin existence:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function getOrCreateFirebaseUser(params: {
  uid: string;
  email: string;
  name?: string;
}) {
  try {
    const normalizedEmail = params.email.trim().toLowerCase();
    const displayName =
      params.name?.trim() || normalizedEmail.split('@')[0] || 'Employee';

    // Check if an account already exists with this email
    const existingByEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingByEmail[0]) {
      const existing = existingByEmail[0];
      const shouldPromoteOwner =
        normalizedEmail === OWNER_ADMIN_EMAIL && existing.role !== 'admin';
      if (existing.uid !== params.uid || shouldPromoteOwner) {
        const updated = await db
          .update(users)
          .set({
            uid: params.uid,
            name: existing.name || displayName,
            role: shouldPromoteOwner ? 'admin' : existing.role,
          })
          .where(eq(users.id, existing.id))
          .returning();
        return updated[0]!;
      }
      return existing;
    }

    const adminExists = await hasAnyAdmin();
    const initialRole =
      normalizedEmail === OWNER_ADMIN_EMAIL || !adminExists
        ? 'admin'
        : 'employee';

    const inserted = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: normalizedEmail,
        name: displayName,
        department: initialRole === 'admin' ? 'People Operations' : 'General',
        role: initialRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          name: displayName,
        },
      })
      .returning();

    return inserted[0]!;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function findUserByEmail(email: string) {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, normalized))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database lookup by email failed:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function findUserById(id: number) {
  try {
    const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database lookup by ID failed:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function createLocalUser(params: {
  uid: string;
  email: string;
  name: string;
  department: string;
  role: 'admin' | 'employee';
  passwordHash: string;
}) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email.trim().toLowerCase(),
        name: params.name.trim(),
        department: params.department.trim() || 'General',
        role: params.role,
        passwordHash: params.passwordHash,
      })
      .returning();
    return result[0]!;
  } catch (error) {
    console.error('Failed to create local user:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function updateUserProfile(
  userId: number,
  updates: { name?: string; department?: string },
) {
  try {
    const result = await db
      .update(users)
      .set({
        ...(updates.name ? { name: updates.name.trim() } : {}),
        ...(updates.department ? { department: updates.department.trim() } : {}),
      })
      .where(eq(users.id, userId))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Failed to update user profile:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function listAllUsers() {
  try {
    return await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        department: users.department,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt));
  } catch (error) {
    console.error('Failed to list users:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}

export async function setUserRole(
  targetUserId: number,
  role: 'admin' | 'employee',
) {
  try {
    const result = await db
      .update(users)
      .set({ role })
      .where(eq(users.id, targetUserId))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        department: users.department,
        role: users.role,
        createdAt: users.createdAt,
      });
    return result[0] ?? null;
  } catch (error) {
    console.error('Failed to update user role:', error);
    throw new Error('Database query failed. Please try again later.', {
      cause: error,
    });
  }
}
