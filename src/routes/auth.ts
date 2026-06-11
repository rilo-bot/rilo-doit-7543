import { Router, type Request, type Response } from 'express';
import type { Db } from 'mongodb';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import sgMail from '@sendgrid/mail';
import type { User, OtpCode } from '../contract';
import { requireAuth, type AuthRequest } from '../middleware/auth';

// OTP code length and expiry
const CODE_LENGTH = 6;
const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const EMAIL_TIMEOUT_MS = 5000;

function generateCode(): string {
  // Generate a cryptographically random numeric code
  const max = Math.pow(10, CODE_LENGTH);
  const raw = crypto.randomInt(0, max);
  return raw.toString().padStart(CODE_LENGTH, '0');
}

export function createAuthRouter(db: Db): Router {
  const router = Router();

  const users = db.collection<Omit<User, 'id'> & { _id?: unknown }>('users');
  const otpCodes = db.collection<Omit<OtpCode, 'id'> & { _id?: unknown }>('otp_codes');

  // POST /api/auth/request-code
  router.post('/request-code', async (req: Request, res: Response) => {
    const { email } = req.body as { email?: string };

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();

    try {
      // Upsert user record so they exist when we verify
      const now = new Date().toISOString();
      await users.updateOne(
        { email: normalizedEmail },
        { $setOnInsert: { email: normalizedEmail, createdAt: now } },
        { upsert: true }
      );

      // Remove any existing unexpired codes for this email
      await otpCodes.deleteMany({ email: normalizedEmail });

      // Generate new code
      const code = generateCode();
      const expiresAt = new Date(Date.now() + CODE_EXPIRY_MS).toISOString();
      const otpDoc = {
        email: normalizedEmail,
        code,
        expiresAt,
        createdAt: now,
      };
      await otpCodes.insertOne(otpDoc);

      // Send email via SendGrid
      const apiKey = process.env.EMAIL_API_KEY;
      const fromAddress = process.env.EMAIL_FROM;
      if (!apiKey || !fromAddress) {
        console.error('SendGrid EMAIL_API_KEY or EMAIL_FROM is not set.');
        res.status(500).json({ error: 'Could not send the code, please try again.' });
        return;
      }

      sgMail.setApiKey(apiKey);

      const sendPromise = sgMail.send({
        to: normalizedEmail,
        from: fromAddress,
        subject: 'Your doit. sign-in code',
        text: `Your sign-in code is: ${code}\n\nIt expires in 10 minutes. If you didn't request this, you can ignore this email.`,
        html: `<p>Your sign-in code is: <strong>${code}</strong></p><p>It expires in 10 minutes. If you didn't request this, you can ignore this email.</p>`,
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Email send timed out')), EMAIL_TIMEOUT_MS)
      );

      await Promise.race([sendPromise, timeoutPromise]);

      res.json({ ok: true });
    } catch (err) {
      console.error('Error in request-code:', err);
      res.status(500).json({ error: 'Could not send the code, please try again.' });
    }
  });

  // POST /api/auth/verify-code
  router.post('/verify-code', async (req: Request, res: Response) => {
    const { email, code } = req.body as { email?: string; code?: string };

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: 'A verification code is required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedCode = code.trim();

    try {
      // Find the most recent active code for this email
      const otpDoc = await otpCodes.findOne(
        { email: normalizedEmail },
        { sort: { createdAt: -1 } }
      );

      if (!otpDoc) {
        res.status(400).json({ error: 'No code was requested for this email. Please request a new one.' });
        return;
      }

      if (new Date(otpDoc.expiresAt) < new Date()) {
        await otpCodes.deleteMany({ email: normalizedEmail });
        res.status(400).json({ error: 'The code has expired. Please request a new one.' });
        return;
      }

      if (otpDoc.code !== trimmedCode) {
        res.status(400).json({ error: 'Incorrect code. Please try again.' });
        return;
      }

      // Valid — consume the code
      await otpCodes.deleteMany({ email: normalizedEmail });

      // Fetch or create the user
      const userDoc = await users.findOne({ email: normalizedEmail });
      if (!userDoc) {
        res.status(500).json({ error: 'User account not found. Please request a new code.' });
        return;
      }

      const userId = (userDoc._id as { toString(): string }).toString();
      const user: User = {
        id: userId,
        email: userDoc.email as string,
        createdAt: userDoc.createdAt as string,
      };

      // Sign JWT
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        res.status(500).json({ error: 'Server misconfiguration: JWT_SECRET not set.' });
        return;
      }

      const token = jwt.sign(user, secret, { expiresIn: '30d' });

      res.json({ token, user });
    } catch (err) {
      console.error('Error in verify-code:', err);
      res.status(500).json({ error: 'Could not verify the code, please try again.' });
    }
  });

  // GET /api/auth/me
  router.get('/me', requireAuth, (req: AuthRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    res.json(req.user);
  });

  return router;
}
