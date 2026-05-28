import { io } from "socket.io-client";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://localhost:5000";

let socket = null;

export const getSocket = () => {
  if (!socket) {
    socket = io(BACKEND_URL, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
    });

    socket.on("connect", () => {
      console.log("🔌 Socket.IO connected:", socket.id);
    });

    socket.on("disconnect", () => {
      console.log("🔌 Socket.IO disconnected");
    });

    socket.on("connect_error", (err) => {
      console.warn("Socket connection error:", err.message);
    });
  }
  return socket;
};

export const subscribeToDeployment = (deploymentId, callback) => {
  const s = getSocket();
  s.emit("subscribe:deployment", deploymentId);
  s.on("deployment:update", (data) => {
    if (data.id === deploymentId) {
      callback(data);
    }
  });
};

export const unsubscribeFromDeployment = () => {
  if (socket) {
    socket.off("deployment:update");
  }
};

export default getSocket;
