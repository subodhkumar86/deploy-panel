const express = require("express");
const router = express.Router();
const Deployment = require("../models/Deployment");
const { deploymentQueue } = require("../config/queue");

// ─── POST /api/deploy ─────────────────────────────────────────────────────────
router.post("/deploy", async (req, res) => {
  try {
    const { clientName, domain, image } = req.body;

    // Validate input
    if (!clientName || !domain || !image) {
      return res.status(400).json({
        success: false,
        error: "clientName, domain, and image are required",
      });
    }

    // Save to MongoDB with Pending status
    const deployment = new Deployment({
      clientName: clientName.trim(),
      domain: domain.trim(),
      image: image.trim(),
      status: "Pending",
      logs: [
        {
          message: `Deployment request received for ${clientName}`,
          level: "info",
          timestamp: new Date(),
        },
      ],
    });

    await deployment.save();

    // Push job to BullMQ
    const job = await deploymentQueue.add(
      "deploy",
      {
        deploymentId: deployment._id.toString(),
        clientName: deployment.clientName,
        domain: deployment.domain,
        image: deployment.image,
      },
      {
        jobId: `deploy-${deployment._id}`,
      }
    );

    console.log(`📋 Deployment queued: ${deployment._id} (Job: ${job.id})`);

    // Respond immediately with 200
    return res.status(200).json({
      success: true,
      message: "Deployment queued successfully",
      deploymentId: deployment._id,
      jobId: job.id,
    });
  } catch (error) {
    console.error("Error in /api/deploy:", error);
    return res.status(500).json({
      success: false,
      error: "Internal server error",
      details: error.message,
    });
  }
});

// ─── GET /api/status/:id ──────────────────────────────────────────────────────
router.get("/status/:id", async (req, res) => {
  try {
    const deployment = await Deployment.findById(req.params.id);

    if (!deployment) {
      return res.status(404).json({
        success: false,
        error: "Deployment not found",
      });
    }

    return res.status(200).json({
      success: true,
      deployment: {
        id: deployment._id,
        clientName: deployment.clientName,
        domain: deployment.domain,
        image: deployment.image,
        status: deployment.status,
        logs: deployment.logs,
        containerId: deployment.containerId,
        lambdaRequestId: deployment.lambdaRequestId,
        errorMessage: deployment.errorMessage,
        createdAt: deployment.createdAt,
        updatedAt: deployment.updatedAt,
      },
    });
  } catch (error) {
    console.error("Error in /api/status/:id:", error);
    return res.status(500).json({
      success: false,
      error: "Internal server error",
      details: error.message,
    });
  }
});

// ─── GET /api/deployments ─────────────────────────────────────────────────────
router.get("/deployments", async (req, res) => {
  try {
    const deployments = await Deployment.find()
      .sort({ createdAt: -1 })
      .limit(50)
      .select("-logs"); // Exclude logs for list view

    return res.status(200).json({
      success: true,
      deployments,
    });
  } catch (error) {
    console.error("Error in /api/deployments:", error);
    return res.status(500).json({
      success: false,
      error: "Internal server error",
    });
  }
});

// ─── DELETE /api/deployments/:id ─────────────────────────────────────────────
router.delete("/deployments/:id", async (req, res) => {
  try {
    await Deployment.findByIdAndDelete(req.params.id);
    return res.status(200).json({ success: true, message: "Deployment deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
