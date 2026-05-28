import React, { useState, useEffect } from "react";
import { getDeploymentStatus } from "../api";
import { subscribeToDeployment, unsubscribeFromDeployment } from "../socket";
import "./DeploymentCard.css";

const STATUS_ICONS = {
  Pending: "◷",
  Running: "⟳",
  Completed: "✓",
  Failed: "✗",
};

function timeAgo(date) {
  const diff = Math.floor((Date.now() - new Date(date)) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function DeploymentCard({ deployment: initialDeployment, isActive, onDelete }) {
  const [deployment, setDeployment] = useState(initialDeployment);
  const [expanded, setExpanded] = useState(isActive);
  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    setDeployment(initialDeployment);
  }, [initialDeployment]);

  useEffect(() => {
    if (isActive) setExpanded(true);
  }, [isActive]);

  useEffect(() => {
    // Subscribe to socket updates for this deployment
    const handler = (update) => {
      if (update.id === deployment._id) {
        setDeployment((prev) => ({ ...prev, ...update, _id: update.id }));
        if (update.logs) setLogs(update.logs);
      }
    };

    const { getSocket } = require("../socket");
    const socket = getSocket();
    socket.on("deployment:update", handler);

    return () => {
      socket.off("deployment:update", handler);
    };
  }, [deployment._id]);

  const handleExpand = async () => {
    setExpanded((prev) => !prev);
    if (!expanded && logs.length === 0) {
      setLoadingLogs(true);
      try {
        const data = await getDeploymentStatus(deployment._id);
        if (data.deployment?.logs) setLogs(data.deployment.logs);
        setDeployment((prev) => ({ ...prev, ...data.deployment }));
      } catch (e) {
        console.error("Failed to fetch logs");
      } finally {
        setLoadingLogs(false);
      }
    }
  };

  const status = deployment.status || "Pending";

  return (
    <div
      className={`deployment-card status-${status.toLowerCase()} ${isActive ? "is-active" : ""}`}
    >
      {/* Card Header */}
      <div className="card-header" onClick={handleExpand}>
        <div className="card-status-col">
          <span className={`status-icon icon-${status.toLowerCase()}`}>
            {STATUS_ICONS[status]}
          </span>
          {status === "Running" && <span className="running-pulse" />}
        </div>

        <div className="card-info">
          <div className="card-row1">
            <span className="card-client">{deployment.clientName}</span>
            <span className={`status-badge badge-${status.toLowerCase()}`}>{status}</span>
          </div>
          <div className="card-row2">
            <span className="card-domain">{deployment.domain}</span>
            <span className="card-image">{deployment.image}</span>
          </div>
        </div>

        <div className="card-actions">
          <span className="card-time">{timeAgo(deployment.createdAt)}</span>
          <button
            className="card-toggle"
            title={expanded ? "Collapse" : "Expand"}
          >
            {expanded ? "▲" : "▼"}
          </button>
          <button
            className="card-delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(deployment._id);
            }}
            title="Delete"
          >
            ×
          </button>
        </div>
      </div>

      {/* Expanded Details */}
      {expanded && (
        <div className="card-body">
          {/* Meta */}
          <div className="card-meta-grid">
            <div className="meta-item">
              <span className="meta-label">Deployment ID</span>
              <code className="meta-value">{deployment._id}</code>
            </div>
            {deployment.containerId && (
              <div className="meta-item">
                <span className="meta-label">Container ID</span>
                <code className="meta-value success">{deployment.containerId}</code>
              </div>
            )}
            {deployment.lambdaRequestId && (
              <div className="meta-item">
                <span className="meta-label">Lambda Request ID</span>
                <code className="meta-value success">{deployment.lambdaRequestId}</code>
              </div>
            )}
            {deployment.errorMessage && (
              <div className="meta-item full-width">
                <span className="meta-label">Error</span>
                <code className="meta-value error">{deployment.errorMessage}</code>
              </div>
            )}
          </div>

          {/* Logs */}
          <div className="logs-section">
            <div className="logs-header">
              <span>Deployment Logs</span>
              {status === "Running" && <span className="live-badge">● LIVE</span>}
            </div>
            <div className="logs-terminal">
              {loadingLogs ? (
                <div className="logs-loading">Loading logs...</div>
              ) : logs.length === 0 ? (
                <div className="logs-empty">No logs available yet.</div>
              ) : (
                logs.map((log, idx) => (
                  <div key={idx} className={`log-line log-${log.level}`}>
                    <span className="log-time">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                    <span className="log-level-indicator">
                      {log.level === "error" ? "ERR" : log.level === "success" ? "OK " : "INF"}
                    </span>
                    <span className="log-msg">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default DeploymentCard;
