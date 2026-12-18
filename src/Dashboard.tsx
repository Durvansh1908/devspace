import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { LogoIcon, LogoFull } from "./Logo";
import ChillZone from "./components/ChillZone";
import MeetingRoom from "./components/MeetingRoom";
import TasksAnalytics from "./components/TasksAnalytics";
import ProjectChat from "./components/ProjectChat";
import { api } from "./api/client";

const CodeEditor = lazy(() => import("./CodeEditor"));

type Domain = "Frontend" | "Backend" | "Database" | "DevOps" | "UI/UX";
type ActiveView = "home" | "projects" | "team" | "tasks" | "chat" | "chill" | "settings";

interface Member {
  id: string;
  userId?: string;
  name: string;
  email?: string;
  domain: string | null;
  role?: "owner" | "editor" | "viewer";
  online?: boolean;
}

interface Project {
  id: string;
  name: string;
  description?: string;
  members: Member[];
  createdAt: string;
  ownerId: string;
}

export default function Dashboard({ userName, userId, userEmail, onLogout }: {
  userName?: string;
  userId?: string;
  userEmail?: string;
  onLogout: () => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [creating, setCreating] = useState(false);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>("home");
  const [editorDomain, setEditorDomain] = useState<string | null>(null);
  const [showMeeting, setShowMeeting] = useState(false);
  const [allDomainCode, setAllDomainCode] = useState<Record<string, string>>({});
  const [pageError, setPageError] = useState("");
  const [inviteLinks, setInviteLinks] = useState<Array<{ email: string; url: string; emailSent: boolean }>>([]);
  const [copyMessage, setCopyMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const loadProjects = async () => {
      try {
        const fetched = await api.getProjects();
        if (cancelled) return;
        const normalized = fetched as Project[];
        setProjects(normalized);
        setActiveProject(normalized[0] ?? null);

        const params = new URLSearchParams(window.location.search);
        const meetingRoomId = params.get("meeting");
        if (meetingRoomId) {
          const targetProject = normalized.find((p) => p.id === meetingRoomId) ?? normalized[0] ?? null;
          if (targetProject) {
            setActiveProject(targetProject);
            setShowMeeting(true);
            window.history.replaceState({}, "", window.location.pathname);
          }
        }

        const inviteToken = params.get("invite");
        if (inviteToken) {
          const accepted = await api.acceptInvitation(inviteToken);
          if (cancelled) return;
          setProjects((current) => current.some((item) => item.id === accepted.id)
            ? current.map((item) => item.id === accepted.id ? accepted : item)
            : [accepted, ...current]);
          setActiveProject(accepted);
          const assignedDomain = accepted.members.find((member) => member.userId === userId)?.domain;
          if (assignedDomain) {
            setEditorDomain(assignedDomain);
          }
          setActiveView("home");
          window.history.replaceState({}, "", window.location.pathname);
        }
      } catch (error) {
        if (!cancelled) setPageError(error instanceof Error ? error.message : "Could not load projects");
      }
    };
    void loadProjects();
    return () => { cancelled = true; };
  }, []);

  const inviteMember = async (projectId: string, email: string, domain: string) => {
    const result = await api.inviteToProject(projectId, email, domain || undefined);
    setInviteLinks((current) => [
      ...current.filter((invite) => invite.email !== email),
      { email, url: result.inviteUrl, emailSent: result.emailSent },
    ]);
    setPageError(result.message);
  };

  const availableDomains = activeProject
    ? activeProject.ownerId === userId
      ? DOMAINS
      : [activeProject.members.find((member) => member.userId === userId)?.domain].filter((domain): domain is string => !!domain)
    : ["Frontend", "Backend"];

  const handleCodeChange = useCallback((domain: string, code: string) => {
    setAllDomainCode((prev) => ({ ...prev, [domain]: code }));
  }, []);

  // Meeting room
  if (showMeeting && activeProject) {
    return (
      <MeetingRoom
        roomId={activeProject.id}
        userName={userName ?? "Developer"}
        onLeave={() => setShowMeeting(false)}
      />
    );
  }

  // Code editor
  if (editorDomain) {
    return (
      <Suspense fallback={<div className="spline-loading">Loading editor...</div>}>
        <CodeEditor
          domain={editorDomain}
          memberName={userName ?? "Developer"}
          projectId={activeProject?.id}
          userId={userId}
          allDomainCode={allDomainCode}
          onCodeChange={handleCodeChange}
          onBack={() => setEditorDomain(null)}
        />
      </Suspense>
    );
  }

  return (
    <div className="dashboard">
      <aside className="icon-sidebar">
        <div className="icon-logo"><LogoIcon size={36} /></div>
        <div className="icon-divider" />
        {projects.map((p) => (
          <button
            key={p.id}
            className={`icon-project ${activeProject?.id === p.id ? "active" : ""}`}
            onClick={() => setActiveProject(p)}
            title={p.name}
          >
            {p.name[0].toUpperCase()}
          </button>
        ))}
        <button className="icon-add" onClick={() => setCreating(true)} title="New Project">+</button>
      </aside>

      <aside className="channel-sidebar">
        <div className="channel-header">
          {!activeProject ? <LogoFull size={18} /> : <h3>{activeProject.name}</h3>}
          <span className="online-badge">● Online</span>
        </div>
        <div className="channel-sections">
          <div className="channel-section">
            <p className="channel-label">WORKSPACE</p>
            <button className={`channel-item ${activeView === "home" ? "active" : ""}`} onClick={() => setActiveView("home")}>🏠 Overview</button>
            <button className={`channel-item ${activeView === "projects" ? "active" : ""}`} onClick={() => setActiveView("projects")}>📁 Projects</button>
            <button className={`channel-item ${activeView === "team" ? "active" : ""}`} onClick={() => setActiveView("team")}>👥 Team</button>
            <button className={`channel-item ${activeView === "tasks" ? "active" : ""}`} onClick={() => setActiveView("tasks")}>📋 Tasks &amp; Analytics</button>
            <button className={`channel-item ${activeView === "chat" ? "active" : ""}`} onClick={() => setActiveView("chat")}>💬 Team Chat</button>
          </div>
          <div className="channel-section">
            <p className="channel-label">DOMAINS</p>
            {availableDomains.map((domain) => (
              <button key={domain} className="channel-item domain-channel" onClick={() => setEditorDomain(domain)}>
                <span className={`domain-dot ${domain.toLowerCase().replace("/", "")}`} />{domain}
              </button>
            ))}
          </div>
          <div className="channel-section">
            <p className="channel-label">SOCIAL</p>
            <button className={`channel-item ${activeView === "chill" ? "active" : ""}`} onClick={() => setActiveView("chill")}>🎮 Chill Zone</button>
            {activeProject && (
              <button className="channel-item" onClick={() => setShowMeeting(true)}>📹 Start Meeting</button>
            )}
          </div>
        </div>
        <div className="channel-user">
          <div className="user-avatar-sm">{userName?.[0] ?? "D"}</div>
          <div className="channel-user-info">
            <span>{userName ?? "Developer"}</span>
            {userEmail && <span className="user-status">{userEmail}</span>}
            <span className="user-status">● Active</span>
          </div>
          <button className="settings-btn" onClick={() => setActiveView("settings")}>⚙️</button>
          <button className="logout-btn" onClick={onLogout} title="Log out" aria-label="Log out">
            <span aria-hidden="true">↪</span> Log out
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        {creating && (
          <CreateProject
            onClose={() => setCreating(false)}
            onCreate={async (name, description, invites) => {
              const created = await api.createProject(name, description);
              const project = created as Project;
              setProjects((current) => [project, ...current]);
              setCreating(false);
              setActiveProject(project);
              for (const invite of invites) {
                try {
                  await inviteMember(project.id, invite.email, invite.domain);
                } catch (error) {
                  setPageError(error instanceof Error ? error.message : "Project created, but an invitation failed");
                }
              }
            }}
          />
        )}
        {pageError && (
          <div className="dashboard-notice" role="status">
            {pageError}
            <button onClick={() => setPageError("")} aria-label="Dismiss">✕</button>
            {inviteLinks.map((invite) => (
              <div className="dashboard-invite-link" key={invite.email}>
                <label htmlFor={`invite-link-${invite.email}`}>Invite link for {invite.email}</label>
                <div>
                  <input id={`invite-link-${invite.email}`} readOnly value={invite.url} onFocus={(event) => event.currentTarget.select()} />
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(invite.url);
                        setCopyMessage(`Copied invite link for ${invite.email}`);
                      } catch {
                        setCopyMessage("Select and copy the invitation link above.");
                      }
                    }}
                  >
                    Copy link
                  </button>
                </div>
              </div>
            ))}
            {copyMessage && <p>{copyMessage}</p>}
          </div>
        )}
        {!creating && activeView === "tasks" && activeProject && (
          <TasksAnalytics projectId={activeProject.id} />
        )}
        {!creating && activeView === "chat" && activeProject && (
          <ProjectChat projectId={activeProject.id} />
        )}
        {!creating && activeView === "home" && (
          <HomeView
            projects={projects}
            activeProject={activeProject}
            onCreateProject={() => setCreating(true)}
            onSelectProject={setActiveProject}
            onStartMeeting={() => setShowMeeting(true)}
          />
        )}
        {!creating && activeView === "projects" && (
          <ProjectsView
            projects={projects}
            onCreateProject={() => setCreating(true)}
            onSelectProject={(p) => { setActiveProject(p); setActiveView("home"); }}
          />
        )}
        {!creating && activeView === "team" && (
          <TeamView
            members={activeProject?.members ?? []}
            canInvite={!!activeProject && activeProject.ownerId === userId}
            onInvite={async (email, domain) => {
              if (!activeProject) return;
              await inviteMember(activeProject.id, email, domain);
            }}
          />
        )}
        {!creating && activeView === "chill" && <ChillZone />}
        {!creating && activeView === "settings" && <SettingsView onLogout={onLogout} />}
      </main>

      <aside className="members-panel">
        <h4>TEAM MEMBERS</h4>
        {activeProject ? (
          <div className="members-section">
            <p className="members-label">ONLINE — {activeProject.members.length}</p>
            {activeProject.members.map((m) => (
              <div key={m.id} className="member-row">
                <div className="member-avatar-wrap">
                  <div className="user-avatar-sm">{m.name[0]}</div>
                  <span className="online-dot" />
                </div>
                <div className="member-info">
                  <span className="member-name-text">{m.name}</span>
                  <span className="member-domain-text">{m.domain ?? "Unassigned"}</span>
                </div>
              </div>
            ))}
            <button
              className="btn-primary"
              style={{ marginTop: "12px", width: "100%", fontSize: "13px" }}
              onClick={() => setShowMeeting(true)}
            >
              📹 Start Meeting
            </button>
          </div>
        ) : (
          <div className="no-members">
            <span>👥</span>
            <p>Create a project to see your team here</p>
          </div>
        )}
      </aside>
    </div>
  );
}

<div className="hero-3d-wrapper">
  <div className="hero-cube">
    <div className="cube-face cube-front">{`</>`}</div>
    <div className="cube-face cube-back">DB</div>
    <div className="cube-face cube-left">AI</div>
    <div className="cube-face cube-right">⚡</div>
    <div className="cube-face cube-top">🚀</div>
    <div className="cube-face cube-bottom">∞</div>
  </div>
</div>
function HomeView({ projects, activeProject, onCreateProject, onSelectProject, onStartMeeting }: {
  projects: Project[];
  activeProject: Project | null;
  onCreateProject: () => void;
  onSelectProject: (p: Project) => void;
  onStartMeeting: () => void;
}) {
  return (
    <div className="main-content">
      <div className="main-header">
        <div>
          <h1>{activeProject ? activeProject.name : "Welcome back 👋"}</h1>
          <p>{activeProject ? activeProject.description : "What are we building today?"}</p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          {activeProject && (
            <button className="btn-secondary" onClick={onStartMeeting}>📹 Meet</button>
          )}
          <button className="btn-primary" onClick={onCreateProject}>+ New Project</button>
        </div>
      </div>
      <div className="stats-row">
        <div className="stat-card">
          <span className="stat-icon">📁</span>
          <div className="stat-value">{projects.length}</div>
          <div className="stat-label">Total Projects</div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">👥</span>
          <div className="stat-value">{activeProject?.members.length ?? 0}</div>
          <div className="stat-label">Team Members</div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">⚡</span>
          <div className="stat-value">{activeProject ? [...new Set(activeProject.members.map(m => m.domain).filter(Boolean))].length : 0}</div>
          <div className="stat-label">Active Domains</div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">🔥</span>
          <div className="stat-value">{activeProject?.members.length ?? 0}</div>
          <div className="stat-label">Online Now</div>
        </div>
      </div>
      {projects.length === 0 ? (
        <div className="empty-state">
          <span>🚀</span>
          <h2>No projects yet</h2>
          <p>Create your first project and invite your team</p>
          <button className="btn-primary" onClick={onCreateProject}>Create Project</button>
        </div>
      ) : (
        <>
          <div className="projects-grid">
            {projects.map((p) => (
              <div key={p.id} className={`project-card ${activeProject?.id === p.id ? "selected" : ""}`} onClick={() => onSelectProject(p)}>
                <div className="project-card-header">
                  <h3>{p.name}</h3>
                  <span className="project-status">Active</span>
                </div>
                <p>{p.description}</p>
                <div className="project-members">
                  {p.members.map((m) => (
                    <div key={m.id} className="member-chip">
                      <span className="member-avatar">{m.name[0]}</span>
                      <span>{m.name}</span>
                      {m.domain && <span className="domain-tag">{m.domain}</span>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="activity-feed">
            <h3>Recent Activity</h3>
            <div className="activity-item">
              <span className="activity-dot" />
              <span className="activity-text"><strong>Project created</strong> — {projects[projects.length - 1]?.name}</span>
              <span className="activity-time">Just now</span>
            </div>
            <div className="activity-item">
              <span className="activity-dot" />
              <span className="activity-text"><strong>Team assembled</strong> — {activeProject?.members.length ?? 0} members added</span>
              <span className="activity-time">Just now</span>
            </div>
            <div className="activity-item">
              <span className="activity-dot" />
              <span className="activity-text"><strong>Domains assigned</strong> — workspace ready</span>
              <span className="activity-time">Just now</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ProjectsView({ projects, onCreateProject, onSelectProject }: {
  projects: Project[];
  onCreateProject: () => void;
  onSelectProject: (p: Project) => void;
}) {
  return (
    <div className="main-content">
      <div className="main-header">
        <div>
          <h1>Projects</h1>
          <p>{projects.length} project{projects.length !== 1 ? "s" : ""} total</p>
        </div>
        <button className="btn-primary" onClick={onCreateProject}>+ New Project</button>
      </div>
      <div className="projects-grid">
        {projects.map((p) => (
          <div key={p.id} className="project-card" onClick={() => onSelectProject(p)}>
            <div className="project-card-header">
              <h3>{p.name}</h3>
              <span className="project-status">Active</span>
            </div>
            <p>{p.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function TeamView({ members, canInvite, onInvite }: {
  members: Member[];
  canInvite: boolean;
  onInvite: (email: string, domain: string) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [domain, setDomain] = useState("Frontend");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const handleInvite = async () => {
    if (!email.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      await onInvite(email.trim(), domain);
      setEmail("");
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "Could not send invitation");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="main-content">
      <div className="main-header">
        <div>
          <h1>Team</h1>
          <p>{members.length} member{members.length !== 1 ? "s" : ""}</p>
        </div>
      </div>
      {canInvite && (
        <section className="team-invite-form">
          <h2>Invite a teammate</h2>
          <p>Invites are restricted to the selected domain. If email delivery is configured, the teammate receives a join link; otherwise copy the generated link and share it yourself. They must sign in with the invited email.</p>
          <div className="team-invite-controls">
            <input
              className="auth-input"
              type="email"
              placeholder="teammate@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && void handleInvite()}
            />
            <select className="domain-select" value={domain} onChange={(event) => setDomain(event.target.value)}>
              <option value="">Choose a domain</option>
              {DOMAINS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <button className="btn-primary" onClick={() => void handleInvite()} disabled={sending || !email.trim()}>
              {sending ? "Sending..." : "Send invite"}
            </button>
          </div>
          {error && <p role="alert" className="form-error">{error}</p>}
        </section>
      )}
      {members.length === 0 ? (
        <div className="empty-state">
          <span>👥</span>
          <h2>No team yet</h2>
          <p>Create a project and add team members</p>
        </div>
      ) : (
        <div className="team-grid">
          {members.map((m) => (
            <div key={m.id} className="team-card">
              <div className="team-avatar">{m.name[0]}</div>
              <h3>{m.name}</h3>
              <span className="domain-tag">{m.domain ?? "Unassigned"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SettingsView({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="main-content">
      <div className="main-header">
        <div>
          <h1>Settings</h1>
          <p>Manage your workspace</p>
        </div>
      </div>
      <div className="settings-list">
        <div className="settings-item">
          <div>
            <strong>Profile</strong>
            <p>Update your name and avatar</p>
          </div>
          <button className="btn-secondary">Edit</button>
        </div>
        <div className="settings-item">
          <div>
            <strong>Notifications</strong>
            <p>Manage alerts and pings</p>
          </div>
          <button className="btn-secondary">Configure</button>
        </div>
        <div className="settings-item">
          <div>
            <strong>Theme</strong>
            <p>Dark mode and accent colors</p>
          </div>
          <button className="btn-secondary">Customize</button>
        </div>
        <div className="settings-item">
          <div>
            <strong>Sign out</strong>
            <p>Return to the DevSpace welcome screen</p>
          </div>
          <button className="btn-secondary" onClick={onLogout}>Log out</button>
        </div>
      </div>
    </div>
  );
}

const DOMAINS: Domain[] = ["Frontend", "Backend", "Database", "DevOps", "UI/UX"];

function CreateProject({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (name: string, description: string, invites: Array<{ email: string; domain: string }>) => Promise<void>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [invites, setInvites] = useState<Array<{ id: string; email: string; domain: string }>>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const addInvite = () => setInvites((current) => [...current, { id: crypto.randomUUID(), email: "", domain: "Frontend" }]);
  const updateInvite = (id: string, field: "email" | "domain", value: string) => {
    setInvites((current) => current.map((invite) => invite.id === id ? { ...invite, [field]: value } : invite));
  };
  const handleCreate = async (includeInvites = true) => {
    if (!name.trim() || working) return;
    setWorking(true);
    setError("");
    try {
      await onCreate(name.trim(), description.trim(), includeInvites ? invites.filter((invite) => invite.email.trim()) : []);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create project");
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="create-project-overlay">
      <div className="create-project-modal">
        <div className="modal-header">
          <h2>{step === 1 ? "Name your project" : "Invite your team"}</h2>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-steps">
          {[1, 2].map((s) => <div key={s} className={`modal-step-dot ${step >= s ? "active" : ""}`} />)}
        </div>
        {step === 1 && (
          <div className="modal-body">
            <input className="auth-input" placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} />
            <textarea className="auth-input" placeholder="Short description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
            <button className="btn-primary" disabled={!name.trim()} onClick={() => setStep(2)}>Continue →</button>
          </div>
        )}
        {step === 2 && (
          <div className="modal-body">
            <p>Each teammate is invited to one domain in this shared project. Email delivery needs a configured sender; otherwise you can copy and share the generated link.</p>
            {invites.map((invite) => (
              <div key={invite.id} className="domain-assign-row">
                <input
                  className="auth-input"
                  type="email"
                  placeholder="teammate@example.com"
                  value={invite.email}
                  onChange={(event) => updateInvite(invite.id, "email", event.target.value)}
                />
                <select className="domain-select" value={invite.domain} onChange={(event) => updateInvite(invite.id, "domain", event.target.value)}>
                  {DOMAINS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <button className="btn-secondary" onClick={() => setInvites((current) => current.filter((item) => item.id !== invite.id))} aria-label="Remove invite">×</button>
              </div>
            ))}
            <button className="btn-secondary" onClick={addInvite}>+ Add email</button>
            {error && <p role="alert" className="form-error">{error}</p>}
            <button className="btn-primary" onClick={() => void handleCreate()} disabled={working}>
              {working ? "Creating project..." : "🚀 Create project and send invites"}
            </button>
            <button className="btn-secondary" onClick={() => void handleCreate(false)} disabled={working}>Create without sending invites</button>
          </div>
        )}
      </div>
    </div>
  );
}