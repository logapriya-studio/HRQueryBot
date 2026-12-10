import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyJwt } from '../lib/auth-jwt.ts';
import { findUserById, getOrCreateFirebaseUser } from '../db/users.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  name: string;
  department: string;
  role: 'admin' | 'employee';
  createdAt: Date;
}

export interface AuthRequest extends Request {
  dbUser?: AuthenticatedUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }

  // Try server-issued JWT first (fast local HMAC check), then Firebase ID token
  const jwtPayload = verifyJwt(token);
  if (jwtPayload) {
    try {
      const user = await findUserById(jwtPayload.userId);
      if (!user) {
        res.status(401).json({ error: 'Unauthorized: Account not found' });
        return;
      }
      req.dbUser = {
        id: user.id,
        uid: user.uid,
        email: user.email,
        name: user.name,
        department: user.department,
        role: user.role === 'admin' ? 'admin' : 'employee',
        createdAt: user.createdAt,
      };
      next();
      return;
    } catch (error) {
      console.error('JWT user lookup failed:', error);
      res.status(500).json({ error: 'Authentication verification failed' });
      return;
    }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email;
    if (!email) {
      res.status(401).json({ error: 'Unauthorized: Token missing email claim' });
      return;
    }
    const dbUser = await getOrCreateFirebaseUser({
      uid: decoded.uid,
      email,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    });
    req.dbUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      name: dbUser.name,
      department: dbUser.department,
      role: dbUser.role === 'admin' ? 'admin' : 'employee',
      createdAt: dbUser.createdAt,
    };
    next();
  } catch (error) {
    console.error('Token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.dbUser.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Administrator privileges required' });
    return;
  }
  next();
};
