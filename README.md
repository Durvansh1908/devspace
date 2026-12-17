# ⌨️ DevSpace

> The all-in-one collaborative IDE built for student dev teams.

DevSpace eliminates the context-switching problem — no more juggling VS Code, Zoom, Slack, and Jira in separate windows. Everything lives in one native desktop app.

## ✨ Features

- **Live Collaborative Editor** — Monaco with Socket.IO live updates and MongoDB-backed shared editor state
- **Built-in Voice & Video** — WebRTC calls embedded directly in the workspace, no Zoom needed
- **Domain Workspaces** — assign teammates to project domains and collaborate in the same project
- **Email Invitations** — owners can invite teammates to a project by email
- **Project Management** — create projects and manage team access from the dashboard
- **Chill Zone** — a dedicated social space for the team separate from the work environment

## 🛠 Tech Stack

| Layer | Technology |
|---|---|
| Desktop Shell | Tauri (Rust) |
| Frontend | React + TypeScript + Vite |
| Code Editor | Monaco Editor |
| Real-time Sync | Socket.io + MongoDB |
| Voice/Video | WebRTC |
| Backend | Node.js + Express |
| Database | MongoDB + Mongoose |
| 3D Elements | Three.js + Spline |

## 🚀 Getting Started

```bash
git clone https://github.com/YourUsername/devspace.git
cd devspace
npm install
npm run start
```

## 🌐 Deployment-ready setup

Before launching this app in a real environment:

- Use a managed MongoDB service such as MongoDB Atlas.
- Set `MONGO_URI` (or `MONGODB_URI`) and `JWT_SECRET` in `server/.env`.
- Set `VITE_API_URL` in the root `.env` to your deployed backend URL.
- Set `APP_URL` and a production `CORS_ORIGIN` for the hosted frontend.
- For automatic email invitations, set a Resend `RESEND_API_KEY` and a verified `EMAIL_FROM`. Without them, DevSpace creates an expiring invitation link you can copy and send manually.
- For AI, set `OPENROUTER_API_KEY` (or `ANTHROPIC_API_KEY`) on the server only.
- Enable HTTPS and never commit `.env` files or put provider keys in `VITE_*` variables.

Run the API from `server/` with `npm run build` and `npm start`. Project endpoints require a signed-in user; projects and invitation links are limited to their members. Invitation links expire after seven days and can only be accepted by the invited email address.

The desktop editor stores each project's domain workspace in the user's home directory under `devspace-projects/`. Local files are not automatically copied between team members' computers; Socket.IO shares live editor changes while users are in a project room.

## 📍 Roadmap

- [x] Landing screen with 3D particle background
- [x] Login/Signup with interactive 3D Spline scenes
- [x] Dashboard with Discord-style layout
- [x] MongoDB-backed projects and authenticated project membership
- [x] Email invitations (requires Resend configuration)
- [x] Real-time shared editor state (basic last-write updates, not CRDT merging)
- [x] Built-in WebRTC voice/video
- [x] Monaco editor integration
- [ ] GitHub sync

## 👨‍💻 Built by

Durvansh — solving the group project problem every CS student faces.
