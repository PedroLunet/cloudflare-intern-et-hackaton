import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ACCOUNTS, DEMO_PASSWORD, useAuth, type Role } from "../auth";

const HOME: Record<Role, string> = { student: "/student", teacher: "/teacher", admin: "/admin" };

const ROLE_OPTIONS: { role: Role; name: string; icon: ReactNode }[] = [
  {
    role: "student",
    name: "Student",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <circle cx="12" cy="8" r="3.4" />
        <path d="M4.5 19.5c0-3.6 3.4-6 7.5-6s7.5 2.4 7.5 6" />
      </svg>
    ),
  },
  {
    role: "teacher",
    name: "Teacher",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M4 20l1-4L16 5l3 3L8 19l-4 1z" />
        <path d="M14 7l3 3" />
      </svg>
    ),
  },
  {
    role: "admin",
    name: "Administration",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M4 20h16" />
        <rect x="5" y="11" width="3" height="7" />
        <rect x="10.5" y="7" width="3" height="11" />
        <rect x="16" y="13" width="3" height="5" />
      </svg>
    ),
  },
];

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState<Role>("student");
  const [email, setEmail] = useState(ACCOUNTS.student.email);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [error, setError] = useState("");

  function pick(next: Role) {
    setRole(next);
    setEmail(ACCOUNTS[next].email);
    setPassword(DEMO_PASSWORD);
    setError("");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = signIn(email, password);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const account = Object.values(ACCOUNTS).find((a) => a.email.toLowerCase() === email.trim().toLowerCase());
    navigate(HOME[account?.role ?? "student"]);
  }

  return (
    <div className="login-wrap">
      <div className="util-strip">
        <div className="inner">
          <span>
            <strong>República Portuguesa</strong> · Ministério da Educação
          </span>
          <span>Júri Nacional de Exames · 2026</span>
        </div>
      </div>

      <div className="login-main">
        <div className="login-card">
          <div className="login-top">
            <div className="brand-mark" aria-hidden="true"></div>
            <div className="brand-text">
              <strong>Serviço Nacional de Exames</strong>

            </div>
          </div>

          <form className="login-body" onSubmit={submit}>
            <h1>Sign in</h1>
            <p className="lead">Choose how you're taking part, then sign in.</p>

            <div className="role-picker" role="tablist" aria-label="Account type">
              {ROLE_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.role}
                  className={`role-opt${role === option.role ? " active" : ""}`}
                  aria-pressed={role === option.role}
                  onClick={() => pick(option.role)}
                >
                  <span className="ico">{option.icon}</span>
                  <span className="name">{option.name}</span>
                  <span className="desc">{option.desc}</span>
                </button>
              ))}
            </div>

            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>

            {error && <div className="notice bad">{error}</div>}

            <button type="submit" className="btn btn-primary btn-block btn-lg">
              Sign in
            </button>


          </form>
        </div>
      </div>
    </div>
  );
}
