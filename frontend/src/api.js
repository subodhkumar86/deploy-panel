import axios from "axios";

const BASE_URL = process.env.REACT_APP_BACKEND_URL || "http://localhost:5000";

const api = axios.create({
  baseURL: `${BASE_URL}/api`,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

export const deployClient = async ({ clientName, domain, image }) => {
  const response = await api.post("/deploy", { clientName, domain, image });
  return response.data;
};

export const getDeploymentStatus = async (id) => {
  const response = await api.get(`/status/${id}`);
  return response.data;
};

export const getAllDeployments = async () => {
  const response = await api.get("/deployments");
  return response.data;
};

export const deleteDeployment = async (id) => {
  const response = await api.delete(`/deployments/${id}`);
  return response.data;
};

export default api;
