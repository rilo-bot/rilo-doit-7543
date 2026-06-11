import { Router, type Response } from 'express';
import type { Db, WithId, Document } from 'mongodb';
import { ObjectId } from 'mongodb';
import type { Task } from '../contract';
import { requireAuth, type AuthRequest } from '../middleware/auth';

/**
 * Converts a MongoDB document into the Task contract shape,
 * mapping _id → id and stripping internal Mongo fields.
 */
function docToTask(doc: WithId<Document>): Task {
  const { _id, ...rest } = doc;
  return {
    id: _id.toString(),
    userId: rest.userId as string,
    title: rest.title as string,
    notes: rest.notes as string | undefined,
    dueDate: rest.dueDate as string | null | undefined,
    priority: rest.priority as 'low' | 'medium' | 'high',
    completed: rest.completed as boolean,
    createdAt: rest.createdAt as string,
    updatedAt: rest.updatedAt as string,
  };
}

export function createTasksRouter(db: Db): Router {
  const router = Router();
  const tasks = db.collection('tasks');

  // All task routes require a valid auth token
  router.use(requireAuth);

  // ── GET /api/tasks ───────────────────────────────────────────────────────────
  // Return all tasks for the authenticated user, newest first.
  router.get('/', async (req: AuthRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    try {
      const docs = await tasks
        .find({ userId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      const result: Task[] = docs.map(docToTask);
      res.json(result);
    } catch (err) {
      console.error('GET /api/tasks error:', err);
      res.status(500).json({ error: 'Failed to fetch tasks. Please try again.' });
    }
  });

  // ── POST /api/tasks ──────────────────────────────────────────────────────────
  // Create a new task for the authenticated user.
  router.post('/', async (req: AuthRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }

    type CreateBody = Omit<Task, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;
    const body = req.body as Partial<CreateBody>;

    // Validate required fields
    if (!body.title || typeof body.title !== 'string' || body.title.trim() === '') {
      res.status(400).json({ error: 'Task title is required.' });
      return;
    }

    const validPriorities = ['low', 'medium', 'high'] as const;
    const priority = body.priority ?? 'medium';
    if (!validPriorities.includes(priority as typeof validPriorities[number])) {
      res.status(400).json({ error: 'Priority must be one of: low, medium, high.' });
      return;
    }

    const completed = typeof body.completed === 'boolean' ? body.completed : false;

    const now = new Date().toISOString();
    const doc = {
      userId: req.user.id,
      title: body.title.trim(),
      ...(body.notes !== undefined && { notes: body.notes }),
      dueDate: body.dueDate ?? null,
      priority: priority as 'low' | 'medium' | 'high',
      completed,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const result = await tasks.insertOne(doc);
      const inserted = await tasks.findOne({ _id: result.insertedId });
      if (!inserted) {
        res.status(500).json({ error: 'Failed to retrieve the created task.' });
        return;
      }
      res.status(201).json(docToTask(inserted));
    } catch (err) {
      console.error('POST /api/tasks error:', err);
      res.status(500).json({ error: 'Failed to create task. Please try again.' });
    }
  });

  // ── PATCH /api/tasks/:id ─────────────────────────────────────────────────────
  // Update any subset of fields on an existing task owned by the user.
  router.patch('/:id', async (req: AuthRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }

    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid task id.' });
      return;
    }

    type UpdateBody = Partial<Omit<Task, 'id' | 'userId' | 'createdAt'>>;
    const body = req.body as UpdateBody;

    // Build a sanitized update object — only allow known fields
    const allowed: (keyof UpdateBody)[] = ['title', 'notes', 'dueDate', 'priority', 'completed', 'updatedAt'];
    const updates: Record<string, unknown> = {};

    for (const key of allowed) {
      if (key in body && key !== 'updatedAt') {
        updates[key] = body[key];
      }
    }

    if (
      'title' in updates &&
      (typeof updates.title !== 'string' || (updates.title as string).trim() === '')
    ) {
      res.status(400).json({ error: 'Task title cannot be empty.' });
      return;
    }

    if ('priority' in updates) {
      const validPriorities = ['low', 'medium', 'high'];
      if (!validPriorities.includes(updates.priority as string)) {
        res.status(400).json({ error: 'Priority must be one of: low, medium, high.' });
        return;
      }
    }

    if ('title' in updates) {
      updates.title = (updates.title as string).trim();
    }

    // Always stamp updatedAt
    updates.updatedAt = new Date().toISOString();

    try {
      const result = await tasks.findOneAndUpdate(
        { _id: new ObjectId(id), userId: req.user.id },
        { $set: updates },
        { returnDocument: 'after' }
      );

      if (!result) {
        res.status(404).json({ error: 'Task not found or you do not have permission to edit it.' });
        return;
      }

      res.json(docToTask(result));
    } catch (err) {
      console.error('PATCH /api/tasks/:id error:', err);
      res.status(500).json({ error: 'Failed to update task. Please try again.' });
    }
  });

  // ── DELETE /api/tasks/:id ────────────────────────────────────────────────────
  // Permanently delete a task owned by the user.
  router.delete('/:id', async (req: AuthRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }

    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid task id.' });
      return;
    }

    try {
      const result = await tasks.deleteOne({
        _id: new ObjectId(id),
        userId: req.user.id,
      });

      if (result.deletedCount === 0) {
        res.status(404).json({ error: 'Task not found or you do not have permission to delete it.' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /api/tasks/:id error:', err);
      res.status(500).json({ error: 'Failed to delete task. Please try again.' });
    }
  });

  return router;
}
