import React, { useState } from "react";
import { deployClient, getDeploymentStatus } from "../api";
import { subscribeToDeployment, unsubscribeFromDeployment } from "../socket";
import "./DeployForm.css";

const PRESET_IMAGES = [
  "nginx:latest",
  "node:18-alpine",
  "python:3.11-slim",
  "redis:alpine",
  "postgres:15-alpine",
  "httpd:alpine",
];

function DeployForm({ onSuccess }) {
  const [form, setForm] = useState({ clientName: "", domain: "", image: "" });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [lastDeployment, setLastDeployment] = useState(null);

  const validate = () => {
    const e = {};
    if (!form.clientName.trim()) e.clientName = "Client name is required";
    if (!form.domain.trim()) e.domain = "Domain is required";
    else if (!/^[a-zA-Z0-9][a-zA-Z0-9-_.]+\.[a-zA-Z]{2,}$/.test(form.domain.trim()))
      e.domain = "Enter a valid domain (e.g. test.ourplatform.com)";
    if (!form.image.trim()) e.image = "Docker image is required";
    return e;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: "" }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setSubmitting(true);
    setErrors({});

    try {
      const result = await deployClient(form);
      const deploymentId = result.deploymentId;

      // Optimistic deployment object
      const newDeployment = {
        _id: deploymentId,
        clientName: form.clientName,
        domain: form.domain,
        image: form.image,
        status: "Pending",
        createdAt: new Date().toISOString(),
      };

      setLastDeployment(newDeployment);
      onSuccess(newDeployment);

      // Subscribe to live updates via socket
      unsubscribeFromDeployment();
      subscribeToDeployment(deploymentId, (update) => {
        setLastDeployment((prev) => prev ? { ...prev, ...update, _id: update.id } : null);
      });

      // Reset form
      setForm({ clientName: "", domain: "", image: "" });
    } catch (err) {
      setErrors({
        submit:
          err.response?.data?.error || "Deployment failed. Is the backend running?",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="deploy-form-container">
      <div className="form-header">
        <div className="form-header-icon">⬡</div>
        <div>
          <h2 className="form-title">New Deployment</h2>
          <p className="form-subtitle">Onboard a new client container</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="deploy-form">
        {/* Client Name */}
        <div className={`field ${errors.clientName ? "has-error" : ""}`}>
          <label className="field-label">
            <span className="label-prefix">01</span> Client Name
          </label>
          <input
            type="text"
            name="clientName"
            value={form.clientName}
            onChange={handleChange}
            placeholder="acme-corp"
            className="field-input"
            disabled={submitting}
            autoComplete="off"
          />
          {errors.clientName && <span className="field-error">{errors.clientName}</span>}
        </div>

        {/* Domain */}
        <div className={`field ${errors.domain ? "has-error" : ""}`}>
          <label className="field-label">
            <span className="label-prefix">02</span> Domain
          </label>
          <input
            type="text"
            name="domain"
            value={form.domain}
            onChange={handleChange}
            placeholder="acme.ourplatform.com"
            className="field-input"
            disabled={submitting}
            autoComplete="off"
          />
          {errors.domain && <span className="field-error">{errors.domain}</span>}
        </div>

        {/* Docker Image */}
        <div className={`field ${errors.image ? "has-error" : ""}`}>
          <label className="field-label">
            <span className="label-prefix">03</span> Docker Image
          </label>
          <input
            type="text"
            name="image"
            value={form.image}
            onChange={handleChange}
            placeholder="nginx:latest"
            className="field-input"
            disabled={submitting}
            autoComplete="off"
            list="image-presets"
          />
          <datalist id="image-presets">
            {PRESET_IMAGES.map((img) => (
              <option key={img} value={img} />
            ))}
          </datalist>
          {errors.image && <span className="field-error">{errors.image}</span>}
        </div>

        {/* Preset quick-select */}
        <div className="presets">
          <span className="presets-label">Quick select:</span>
          <div className="preset-chips">
            {PRESET_IMAGES.slice(0, 4).map((img) => (
              <button
                key={img}
                type="button"
                className="preset-chip"
                onClick={() => {
                  setForm((prev) => ({ ...prev, image: img }));
                  setErrors((prev) => ({ ...prev, image: "" }));
                }}
                disabled={submitting}
              >
                {img}
              </button>
            ))}
          </div>
        </div>

        {errors.submit && (
          <div className="submit-error">
            <span>⚠</span> {errors.submit}
          </div>
        )}

        <button type="submit" className="deploy-btn" disabled={submitting}>
          {submitting ? (
            <>
              <span className="btn-spinner" />
              Queuing Deployment...
            </>
          ) : (
            <>
              <span className="btn-icon">▶</span>
              Deploy Container
            </>
          )}
        </button>
      </form>

      {/* Live status of last submitted deployment */}
      {lastDeployment && (
        <div className={`last-deploy-status status-${lastDeployment.status?.toLowerCase()}`}>
          <div className="last-deploy-header">
            <span className="last-deploy-label">Last Deployment</span>
            <span className={`inline-badge badge-${lastDeployment.status?.toLowerCase()}`}>
              {lastDeployment.status}
            </span>
          </div>
          <div className="last-deploy-info">
            <span className="ld-client">{lastDeployment.clientName}</span>
            <span className="ld-domain">{lastDeployment.domain}</span>
          </div>
          {lastDeployment.status === "Running" && (
            <div className="ld-progress">
              <div className="ld-progress-bar" />
            </div>
          )}
          {lastDeployment.containerId && (
            <div className="ld-meta">
              Container: <code>{lastDeployment.containerId}</code>
            </div>
          )}
          {lastDeployment.errorMessage && (
            <div className="ld-error">{lastDeployment.errorMessage}</div>
          )}
        </div>
      )}
    </div>
  );
}

export default DeployForm;
