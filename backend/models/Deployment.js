const mongoose = require("mongoose");

const deploymentSchema = new mongoose.Schema(
  {
    clientName: {
      type: String,
      required: true,
      trim: true,
    },
    domain: {
      type: String,
      required: true,
      trim: true,
    },
    image: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["Pending", "Running", "Completed", "Failed"],
      default: "Pending",
    },
    logs: [
      {
        timestamp: { type: Date, default: Date.now },
        message: String,
        level: { type: String, enum: ["info", "error", "success"], default: "info" },
      },
    ],
    containerId: {
      type: String,
      default: null,
    },
    lambdaRequestId: {
      type: String,
      default: null,
    },
    errorMessage: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Deployment", deploymentSchema);
