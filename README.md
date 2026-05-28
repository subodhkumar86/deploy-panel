# Deploy Control Panel

A full-stack hosting control panel with React frontend, Node.js/Express backend, BullMQ job queue, MongoDB, and AWS SDK v3 integration.

## Architecture

```
React Frontend (Port 3000)
       │
       ├── POST /api/deploy       → Save to MongoDB (Pending) + Push to BullMQ
       ├── GET  /api/status/:id   → Poll deployment status
       └── Socket.IO              → Live real-time status updates
                │
Node.js Backend (Port 5000)
       │
       ├── MongoDB                → Stores deployment records
       ├── Redis + BullMQ         → Background job queue
       └── Deployment Worker
              ├── AWS SSM SendCommand  → docker pull + docker run on EC2
              └── AWS Lambda InvokeCommand → Post-deployment setup
```

## Prerequisites

- Node.js 18+
- npm 9+
- Docker Desktop (for MongoDB + Redis via docker-compose)
- AWS account (optional for simulation mode)

---

## Quick Start

### Step 1 — Start MongoDB and Redis

```bash
docker-compose up -d
```

Verify:
```bash
docker ps
# Should show: deploy-panel-mongo and deploy-panel-redis
```

### Step 2 — Configure Backend

```bash
cd backend
cp .env.example .env
```

Edit `.env` with your values:
```env
MONGO_URI=mongodb://localhost:27017/deploy-panel
REDIS_HOST=localhost
REDIS_PORT=6379

# AWS (leave as-is for simulation mode)
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your_access_key_id
AWS_SECRET_ACCESS_KEY=your_secret_access_key

# EC2 — pick one approach:
# Option A: SSM (recommended)
EC2_INSTANCE_ID=i-0123456789abcdef0

# Option B: SSH
EC2_HOST=your-ec2-public-ip
EC2_USER=ubuntu
EC2_KEY_PATH=/path/to/key.pem

# Lambda
LAMBDA_FUNCTION_NAME=post-deployment-setup

PORT=5000
```

> **Simulation Mode**: If `AWS_ACCESS_KEY_ID` is left as `your_access_key_id` OR `EC2_INSTANCE_ID`/`EC2_HOST` are not set, the worker runs in **simulation mode** — it simulates Docker and Lambda responses locally without real AWS calls. Perfect for testing.

### Step 3 — Install and Run Backend

```bash
cd backend
npm install
npm start
```

You should see:
```
✅ MongoDB connected
🔧 Deployment worker started and listening for jobs...
🚀 Deploy Panel Backend running on http://localhost:5000
📡 Socket.IO ready for real-time updates
```

### Step 4 — Install and Run Frontend

Open a **new terminal**:

```bash
cd frontend
npm install
npm start
```

React will open at http://localhost:3000

---

## Using the App

1. Open http://localhost:3000
2. Fill in the **Onboarding Form**:
   - **Client Name**: e.g. `acme-corp`
   - **Domain**: e.g. `acme.ourplatform.com`
   - **Image**: e.g. `nginx:latest`
3. Click **Deploy Container**
4. Watch the **Live Status Dashboard** update in real-time:
   - `Pending` → `Running` → `Completed` (or `Failed`)
5. Click any deployment card to expand and see **live logs**

---

## AWS Setup (for real deployments)

### EC2 via SSM (Recommended)

1. Create an EC2 instance with Docker installed
2. Attach an IAM role with `AmazonSSMManagedInstanceCore` policy
3. Ensure SSM Agent is running on the instance
4. Set `EC2_INSTANCE_ID` in `.env`

### EC2 via SSH (Alternative)

1. Have an EC2 instance with Docker installed
2. Ensure port 22 is open in the security group
3. Set `EC2_HOST`, `EC2_USER`, `EC2_KEY_PATH` in `.env`

### Lambda Function

Create a Lambda function named `post-deployment-setup`:

```javascript
exports.handler = async (event) => {
  console.log("Post-deployment setup for:", event);
  // Add your DNS updates, notifications, etc.
  return { statusCode: 200, body: "Setup complete" };
};
```

Grant your IAM user `lambda:InvokeFunction` permission.

### IAM Permissions Required

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ssm:SendCommand", "ssm:GetCommandInvocation"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": "lambda:InvokeFunction",
      "Resource": "arn:aws:lambda:*:*:function:post-deployment-setup"
    }
  ]
}
```

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/deploy` | Queue a new deployment |
| GET | `/api/status/:id` | Get deployment status + logs |
| GET | `/api/deployments` | List all deployments |
| DELETE | `/api/deployments/:id` | Delete a deployment |
| GET | `/health` | Backend health check |

### POST /api/deploy

**Request:**
```json
{
  "clientName": "acme-corp",
  "domain": "acme.ourplatform.com",
  "image": "nginx:latest"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Deployment queued successfully",
  "deploymentId": "665f1234abc...",
  "jobId": "deploy-665f1234abc..."
}
```

---

## Project Structure

```
deploy-panel/
├── docker-compose.yml         # MongoDB + Redis for local dev
├── README.md
│
├── backend/
│   ├── server.js              # Express + Socket.IO server
│   ├── package.json
│   ├── .env.example
│   ├── config/
│   │   └── queue.js           # BullMQ + Redis connection
│   ├── models/
│   │   └── Deployment.js      # Mongoose schema
│   ├── routes/
│   │   └── deploy.js          # API routes
│   └── workers/
│       └── deploymentWorker.js # BullMQ worker (Docker + Lambda)
│
└── frontend/
    ├── package.json
    ├── public/
    │   └── index.html
    └── src/
        ├── index.js
        ├── index.css
        ├── App.js
        ├── App.css
        ├── api.js             # Axios API service
        ├── socket.js          # Socket.IO client
        └── components/
            ├── DeployForm.js      # Onboarding form
            ├── DeployForm.css
            ├── DeploymentCard.js  # Live status card
            ├── DeploymentCard.css
            └── StatusBadge.js
```

---

## Troubleshooting

**MongoDB connection refused**
- Run `docker-compose up -d` first
- Check: `docker ps | grep mongo`

**Redis connection refused**
- Run `docker-compose up -d`
- Check: `docker ps | grep redis`

**Frontend can't reach backend**
- Ensure backend is running on port 5000
- The frontend `package.json` has `"proxy": "http://localhost:5000"` for CRA
- Or set `REACT_APP_BACKEND_URL=http://localhost:5000` in `frontend/.env`

**Worker not processing jobs**
- Confirm Redis is up: `redis-cli ping` should return `PONG`
- Check backend logs for worker startup message
