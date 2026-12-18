import { useState, useEffect } from "react";
import "./App.css";
import ParticleBackground from "./ParticleBackground";
import { LogoFull } from "./Logo";
import Dashboard from "./Dashboard";
import type { User } from "./types/shared";
import { api } from "./api/client";

type Screen = "landing" | "login" | "signup" | "dashboard";

const API_ORIGIN = (import.meta.env.VITE_API_URL || "http://localhost:3001").replace(/\/+$/, "").replace(/\/api$/, "");
const API_BASE = `${API_ORIGIN}/api`;

function App() {
  const [savedUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem("user");
      return raw ? JSON.parse(raw) as User : null;
    } catch {
      localStorage.removeItem("user");
      return null;
    }
  });
  const [screen, setScreen] = useState<Screen>(() => api.getToken() && savedUser ? "dashboard" : "landing");
  const [user, setUser] = useState<User | null>(savedUser);

  const handleLogout = () => {
    api.logout();
    localStorage.removeItem("user");
    setUser(null);
    setScreen("landing");
  };

  useEffect(() => {
    const handleExpiredSession = () => handleLogout();
    window.addEventListener("devspace:session-expired", handleExpiredSession);
    if (screen !== "dashboard") {
      return () => window.removeEventListener("devspace:session-expired", handleExpiredSession);
    }
    api.getMe()
      .then((currentUser) => {
        localStorage.setItem("user", JSON.stringify(currentUser));
        setUser(currentUser);
      })
      .catch(() => handleLogout());
    return () => window.removeEventListener("devspace:session-expired", handleExpiredSession);
  }, []);

  return (
    <div className="app">
      {screen === "landing" && <Landing onLogin={() => setScreen("login")} onSignup={() => setScreen("signup")} />}
      {screen === "login" && <Login onBack={() => setScreen("landing")} onSuccess={(nextUser) => { setUser(nextUser); setScreen("dashboard"); }} />}
      {screen === "signup" && <Signup onBack={() => setScreen("landing")} onSuccess={(nextUser) => { setUser(nextUser); setScreen("dashboard"); }} />}
      {screen === "dashboard" && user && (
        <Dashboard userName={user.name} userId={user.id} userEmail={user.email} onLogout={handleLogout} />
      )}
    </div>
  );
}

function Landing({ onLogin, onSignup }: { onLogin: () => void; onSignup: () => void }) {
  return (
    <div className="landing">
      <ParticleBackground />
      <div className="landing-content">
        <div className="badge">✦ Built for developers, by developers</div>
        <div className="logo-area">
          <LogoFull size={56} />
        </div>
        <p className="tagline">Code together. Ship together.<br />No switching tabs.</p>
        <p className="sub-tagline">The all-in-one collaborative IDE for student dev teams.<br />Editor, voice, domains, and accountability — in one place.</p>
        <div className="landing-buttons">
          <button className="btn-primary" onClick={onSignup}>Get Started Free</button>
          <button className="btn-secondary" onClick={onLogin}>Log In</button>
        </div>
        <div className="features">
          <div className="feature">
            <span className="feature-icon">🖥️</span>
            <div className="feature-text">
              <strong>Live Collaborative Editor</strong>
              <span>Code together in real time</span>
            </div>
          </div>
          <div className="feature">
            <span className="feature-icon">🎙️</span>
            <div className="feature-text">
              <strong>Built-in Voice & Video</strong>
              <span>No Zoom, no switching apps</span>
            </div>
          </div>
          <div className="feature">
            <span className="feature-icon">🗂️</span>
            <div className="feature-text">
              <strong>Domain Workspaces</strong>
              <span>Frontend & backend, isolated</span>
            </div>
          </div>
          <div className="feature">
            <span className="feature-icon">📊</span>
            <div className="feature-text">
              <strong>Contribution Tracking</strong>
              <span>No more one-man shows</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Login({ onBack, onSuccess }: { onBack: () => void; onSuccess: (user: User) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (data.token) {
        localStorage.setItem("token", data.token);
        localStorage.setItem("user", JSON.stringify(data.user));
        onSuccess(data.user as User);
      } else {
        setError(data.error || "Login failed");
      }
    } catch {
      setError("Cannot connect to server. Is it running?");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-screen">
      <button className="back-btn" onClick={onBack}>← Back</button>
      <div className="auth-screen-inner">
        <div className="spline-side" style={{ display: "flex", alignItems: "center", justifyContent: "center", background: "radial-gradient(circle at center, rgba(108,99,255,0.22), #06060f 75%)" }}>
          <div style={{ textAlign: "center", padding: "32px", maxWidth: "360px" }}>
            <LogoFull />
            <p style={{ color: "#9ca3af", marginTop: "16px", fontSize: "14px", lineHeight: 1.6 }}>
              Code, call, and ship together in one unified workspace.
            </p>
          </div>
        </div>
        <div className="auth-box">
          <div className="auth-logo"><LogoFull size={28} /></div>
          <h2>Welcome back</h2>
          <p>Log in to your workspace</p>
          {error && <p style={{ color: "#f87171", fontSize: "13px" }}>{error}</p>}
          <input
            type="email"
            placeholder="Email address"
            className="auth-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder="Password"
            className="auth-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLogin()}
          />
          <button className="btn-primary" onClick={handleLogin} disabled={loading}>
            {loading ? "Logging in..." : "Log In"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Signup({ onBack, onSuccess }: { onBack: () => void; onSuccess: (user: User) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSignup = async () => {
    if (!name.trim() || !email.trim() || !password.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password })
      });
      const data = await res.json();
      if (data.token) {
        localStorage.setItem("token", data.token);
        localStorage.setItem("user", JSON.stringify(data.user));
        onSuccess(data.user as User);
      } else {
        setError(data.error || "Signup failed");
      }
    } catch {
      setError("Cannot connect to server. Is it running?");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-screen">
      <button className="back-btn" onClick={onBack}>← Back</button>
      <div className="auth-screen-inner">
        <div className="spline-side" style={{ display: "flex", alignItems: "center", justifyContent: "center", background: "radial-gradient(circle at center, rgba(108,99,255,0.22), #06060f 75%)" }}>
          <div style={{ textAlign: "center", padding: "32px", maxWidth: "360px" }}>
            <LogoFull />
            <p style={{ color: "#9ca3af", marginTop: "16px", fontSize: "14px", lineHeight: 1.6 }}>
              Code, call, and ship together in one unified workspace.
            </p>
          </div>
        </div>
        <div className="auth-box">
          <div className="auth-logo"><LogoFull size={28} /></div>
          <h2>Create your account</h2>
          <p>Let's get you set up</p>
          {error && <p style={{ color: "#f87171", fontSize: "13px" }}>{error}</p>}
          <div className={`form-step ${step >= 1 ? "visible" : ""}`}>
            <input type="text" placeholder="Full Name" className="auth-input" value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && name.trim() && setStep(2)} />
            {step === 1 && name.trim() && (
              <button className="btn-primary" onClick={() => setStep(2)}>Continue →</button>
            )}
          </div>
          <div className={`form-step ${step >= 2 ? "visible" : "hidden"}`}>
            <input type="email" placeholder="Email address" className="auth-input" value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && email.trim() && setStep(3)} />
            {step === 2 && email.trim() && (
              <button className="btn-primary" onClick={() => setStep(3)}>Continue →</button>
            )}
          </div>
          <div className={`form-step ${step >= 3 ? "visible" : "hidden"}`}>
            <input type="password" placeholder="Create password" className="auth-input" value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && password.trim() && handleSignup()} />
            {step === 3 && password.trim() && (
              <button className="btn-primary" onClick={handleSignup} disabled={loading}>
                {loading ? "Creating account..." : "Get Started Free 🚀"}
              </button>
            )}
          </div>
          <div className="step-dots">
            <span className={`dot ${step >= 1 ? "active" : ""}`} />
            <span className={`dot ${step >= 2 ? "active" : ""}`} />
            <span className={`dot ${step >= 3 ? "active" : ""}`} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;