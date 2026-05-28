import React from "react";

function StatusBadge({ status }) {
  return (
    <span className={`status-badge badge-${status?.toLowerCase()}`}>
      {status}
    </span>
  );
}

export default StatusBadge;
