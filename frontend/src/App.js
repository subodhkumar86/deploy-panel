import React, { useState, useEffect, useCallback } from "react";
import DeployForm from "./components/DeployForm";
import DeploymentCard from "./components/DeploymentCard";
import StatusBadge from "./components/StatusBadge";
import { getAllDeployments, deleteDeployment } from "./api";
import { getSocket } from "./socket";
import "./App.css";

function App() {
  const [deployments, setDeployments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeDeploymentId, setActiveDeploymentId] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);

  const fetchDeployments = useCallback(async () => {
    try {
      const data = await getAllDeployments();
      setDeployments(data.deployments || []);
    } catch (err) {
      console.error("Failed to fetch deployments:", err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDeployments();

    // Socket.IO for live updates
    const socket = getSocket();

    socket.on("connect", () => setSocketConnected(true));
    socket.on("disconnect", () => setSocketConnected(false));
    setSocketConnected(socket.connected);

    // Listen for any deployment update and refresh list
    socket.on("deployment:update", (update) => {
      setDeployments((prev) =>
        prev.map((d) =>
          d._id === update.id
            ? {
                ...d,
                status: update.status,
                containerId: update.containerId,
                lambdaRequestId: update.lambdaRequestId,
                errorMessage: update.errorMessage,
                updatedAt: update.updatedAt,
              }
            : d
        )
      );
    });

    // Polling fallback every 10s
    const interval = setInterval(fetchDeployments, 10000);

    return () => {
      socket.off("deployment:update");
      clearInterval(interval);
    };
  }, [fetchDeployments]);

  const handleDeploySuccess = (deployment) => {
    setDeployments((prev) => [deployment, ...prev]);
    setActiveDeploymentId(deployment._id || deployment.deploymentId);
  };

  const handleDelete = async (id) => {
    try {
      await deleteDeployment(id);
      setDeployments((prev) => prev.filter((d) => d._id !== id));
    } catch (err) {
      console.error("Delete failed:", err.message);
    }
  };

  const stats = {
    total: deployments.length,
    pending: deployments.filter((d) => d.status === "Pending").length,
    running: deployments.filter((d) => d.status === "Running").length,
    completed: deployments.filter((d) => d.status === "Completed").length,
    failed: deployments.filter((d) => d.status === "Failed").length,
  };

  return (
    <div className="app">
      {/* Header */}
      <header className="app-header">
        <div className="header-content">
          <div className="header-brand">
            <div className="brand-icon">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                <rect x="2" y="2" width="10" height="10" rx="2" fill="var(--accent)" opacity="0.9" />
                <rect x="16" y="2" width="10" height="10" rx="2" fill="var(--accent)" opacity="0.5" />
                <rect x="2" y="16" width="10" height="10" rx="2" fill="var(--accent)" opacity="0.5" />
                <rect x="16" y="16" width="10" height="10" rx="2" fill="var(--accent)" opacity="0.2" />
              </svg>
            </div>
            <div>
              <h1 className="brand-title">DEPLOY PANEL</h1>
              <span className="brand-sub">Hosting Control Center</span>
            </div>
          </div>

          <div className="header-meta">
            <div className={`socket-status ${socketConnected ? "connected" : "disconnected"}`}>
              <span className="socket-dot" />
              <span>{socketConnected ? "Live" : "Polling"}</span>
            </div>

            <div className="stat-pills">
              {stats.running > 0 && (
                <span className="stat-pill running">{stats.running} running</span>
              )}
              {stats.pending > 0 && (
                <span className="stat-pill pending">{stats.pending} pending</span>
              )}
              <span className="stat-pill total">{stats.total} total</span>
            </div>
          </div>
        </div>

        {/* Stats bar */}
        <div className="stats-bar">
          <div className="stat-item">
            <span className="stat-value">{stats.completed}</span>
            <span className="stat-label">Completed</span>
          </div>
          <div className="stat-divider" />
          <div className="stat-item">
            <span className="stat-value running-text">{stats.running}</span>
            <span className="stat-label">Running</span>
          </div>
          <div className="stat-divider" />
          <div className="stat-item">
            <span className="stat-value pending-text">{stats.pending}</span>
            <span className="stat-label">Pending</span>
          </div>
          <div className="stat-divider" />
          <div className="stat-item">
            <span className="stat-value failed-text">{stats.failed}</span>
            <span className="stat-label">Failed</span>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <main className="app-main">
        {/* Left: Form */}
        <aside className="sidebar">
          <DeployForm onSuccess={handleDeploySuccess} />
        </aside>

        {/* Right: Deployments */}
        <section className="deployments-section">
          <div className="section-header">
            <h2 className="section-title">
              <span className="mono">//</span> Deployments
            </h2>
            <button className="refresh-btn" onClick={fetchDeployments} title="Refresh">
              ↻
            </button>
          </div>

          {loading ? (
            <div className="empty-state">
              <div className="loader" />
              <p>Loading deployments...</p>
            </div>
          ) : deployments.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">⬡</div>
              <p>No deployments yet.</p>
              <p className="empty-sub">Submit the form to deploy your first container.</p>
            </div>
          ) : (
            <div className="deployments-grid">
              {deployments.map((dep) => (
                <DeploymentCard
                  key={dep._id}
                  deployment={dep}
                  isActive={activeDeploymentId === dep._id}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
