/**
 * AUTO-GENERATED — DO NOT EDIT.
 * This is the shared API contract for this app, regenerated from the plan on
 * every build. Both the frontend (@/contract) and the backend (./contract)
 * import these types so the request/response shapes can never drift.
 */


// ── feature: auth — Sign in & accounts ──

export interface User {
  /** Unique user identifier */
  id: string;
  /** User email address */
  email: string;
  /** ISO timestamp of account creation */
  createdAt: string;
}

export interface OtpCode {
  /** Unique OTP record identifier */
  id: string;
  /** Email the code was sent to */
  email: string;
  /** The one-time code */
  code: string;
  /** ISO timestamp when code expires */
  expiresAt: string;
  /** ISO timestamp when code was created */
  createdAt: string;
}

// ── feature: task-board — Task board ──

export interface Task {
  /** Unique task identifier */
  id: string;
  /** Owner user id */
  userId: string;
  /** Task title */
  title: string;
  /** Optional extra notes */
  notes?: string;
  /** ISO date string for due date */
  dueDate?: string | null;
  /** Priority level */
  priority: 'low' | 'medium' | 'high';
  /** Whether the task is done */
  completed: boolean;
  /** ISO timestamp of creation */
  createdAt: string;
  /** ISO timestamp of last update */
  updatedAt: string;
}

export interface ApiContract {
  "auth-request-code": { method: "POST"; path: "/api/auth/request-code"; request: { email: string }; response: { ok: boolean } };
  "auth-verify-code": { method: "POST"; path: "/api/auth/verify-code"; request: { email: string; code: string }; response: { token: string; user: User } };
  "auth-me": { method: "GET"; path: "/api/auth/me"; request: void; response: User };
  "list-tasks": { method: "GET"; path: "/api/tasks"; request: void; response: Task[] };
  "create-task": { method: "POST"; path: "/api/tasks"; request: Omit<Task, 'id' | 'userId' | 'createdAt' | 'updatedAt'>; response: Task };
  "update-task": { method: "PATCH"; path: "/api/tasks/:id"; request: Partial<Omit<Task, 'id' | 'userId' | 'createdAt'>>; response: Task };
  "delete-task": { method: "DELETE"; path: "/api/tasks/:id"; request: void; response: { ok: boolean } };
}

export const API_ROUTES = {
  "auth-request-code": { method: "POST", path: "/api/auth/request-code" },
  "auth-verify-code": { method: "POST", path: "/api/auth/verify-code" },
  "auth-me": { method: "GET", path: "/api/auth/me" },
  "list-tasks": { method: "GET", path: "/api/tasks" },
  "create-task": { method: "POST", path: "/api/tasks" },
  "update-task": { method: "PATCH", path: "/api/tasks/:id" },
  "delete-task": { method: "DELETE", path: "/api/tasks/:id" },
} as const;
