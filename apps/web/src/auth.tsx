import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

export type Role = "student" | "teacher" | "admin";

export interface Account {
  role: Role;
  email: string;
  name: string;
  /** Short line shown in the top bar under the name. */
  context: string;
}

interface StoredSession {
  email: string;
}

/** Three demo accounts — one working login per role. Password is the same for all. */
export const DEMO_PASSWORD = "12345678";

export const ACCOUNTS: Record<Role, Account> = {
  student: {
    role: "student",
    email: "student@gmail.com",
    name: "Inês Duarte",
    context: "Candidate · exam nº 2026 000 001",
  },
  teacher: {
    role: "teacher",
    email: "teacher@gmail.com",
    name: "Marta Nunes",
    context: "Accredited grader · Matemática A",
  },
  admin: {
    role: "admin",
    email: "admin@gmail.com",
    name: "Direção JNE",
    context: "Júri Nacional de Exames · Operations",
  },
};

const BY_EMAIL: Record<string, Account> = Object.fromEntries(
  Object.values(ACCOUNTS).map((account) => [account.email.toLowerCase(), account]),
);

const STORAGE_KEY = "sne.session";

interface AuthValue {
  user: Account | null;
  signIn: (email: string, password: string) => { ok: true } | { ok: false; error: string };
  signOut: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

function readSession(): Account | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    return BY_EMAIL[parsed.email?.toLowerCase()] ?? null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>(() => readSession());

  const value = useMemo<AuthValue>(
    () => ({
      user,
      signIn(email, password) {
        const account = BY_EMAIL[email.trim().toLowerCase()];
        if (!account) return { ok: false, error: "No account matches that email address." };
        if (password !== DEMO_PASSWORD) return { ok: false, error: "Incorrect password." };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ email: account.email }));
        } catch {
          /* ignore storage errors */
        }
        setUser(account);
        return { ok: true };
      },
      signOut() {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          /* ignore */
        }
        setUser(null);
      },
    }),
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
