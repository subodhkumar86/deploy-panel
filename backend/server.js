const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
const cors = require("cors");
require("dotenv").config();

const deployRoutes = require("./routes/deploy");
const Deployment = require("./models/Deployment");

const app = express();
const server = http.createServer(app);

// ─── Socket.IO Setup ──────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST"],
  },
});

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use("/api", deployRoutes);

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// ─── MongoDB Connection ───────────────────────────────────────────────────────
mongoose
  .connect(process.env.MONGO_URI || "mongodb://localhost:27017/deploy-panel")
  .then(() => {
    console.log("✅ MongoDB connected");

    // Start the deployment worker AFTER DB is connected
    require("./workers/deploymentWorker");

    // ─── MongoDB Change Stream for real-time updates via Socket.IO ────────────
    const deploymentCollection = mongoose.connection.collection("deployments");

    const changeStream = deploymentCollection.watch([], { fullDocument: "updateLookup" });

    changeStream.on("change", (change) => {
      if (change.operationType === "update" || change.operationType === "insert") {
        const doc = change.fullDocument;
        if (doc) {
          io.emit("deployment:update", {
            id: doc._id.toString(),
            status: doc.status,
            logs: doc.logs,
            containerId: doc.containerId,
            lambdaRequestId: doc.lambdaRequestId,
            errorMessage: doc.errorMessage,
            updatedAt: doc.updatedAt,
          });
          console.log(`📡 Socket.IO broadcasted update for deployment ${doc._id}: ${doc.status}`);
        }
      }
    });

    changeStream.on("error", (err) => {
      console.error("Change stream error:", err.message);
    });
  })
  .catch((err) => {
    console.error("❌ MongoDB connection error:", err.message);
    process.exit(1);
  });

// ─── Socket.IO Connection Handler ────────────────────────────────────────────
io.on("connection", (socket) => {
  console.log(`🔌 Client connected: ${socket.id}`);

  // Allow client to subscribe to a specific deployment
  socket.on("subscribe:deployment", async (deploymentId) => {
    socket.join(`deployment:${deploymentId}`);
    console.log(`Socket ${socket.id} subscribed to deployment ${deploymentId}`);

    // Immediately send current status
    try {
      const deployment = await Deployment.findById(deploymentId);
      if (deployment) {
        socket.emit("deployment:update", {
          id: deployment._id.toString(),
          status: deployment.status,
          logs: deployment.logs,
          containerId: deployment.containerId,
          lambdaRequestId: deployment.lambdaRequestId,
          errorMessage: deployment.errorMessage,
          updatedAt: deployment.updatedAt,
        });
      }
    } catch (err) {
      console.error("Error sending initial status:", err.message);
    }
  });

  socket.on("disconnect", () => {
    console.log(`🔌 Client disconnected: ${socket.id}`);
  });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`\n🚀 Deploy Panel Backend running on http://localhost:${PORT}`);
  console.log(`📡 Socket.IO ready for real-time updates`);
  console.log(`📋 Health check: http://localhost:${PORT}/health\n`);
});

module.exports = { app, server, io };
