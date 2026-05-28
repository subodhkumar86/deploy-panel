const { Worker } = require("bullmq");
const { SSMClient, SendCommandCommand } = require("@aws-sdk/client-ssm");
const { LambdaClient, InvokeCommand } = require("@aws-sdk/client-lambda");
const { NodeSSH } = require("node-ssh");
const Deployment = require("../models/Deployment");
const { redisConnection } = require("../config/queue");
require("dotenv").config();

// AWS Clients
const ssmClient = new SSMClient({
  region: process.env.AWS_REGION || "us-east-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const lambdaClient = new LambdaClient({
  region: process.env.AWS_REGION || "us-east-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

// ─── Helper: Add a log entry to the deployment ───────────────────────────────
async function addLog(deploymentId, message, level = "info") {
  console.log(`[${level.toUpperCase()}] [${deploymentId}] ${message}`);
  await Deployment.findByIdAndUpdate(deploymentId, {
    $push: { logs: { message, level, timestamp: new Date() } },
  });
}

// ─── Step 1: Run Docker container on EC2 via SSM SendCommand ─────────────────
async function deployDockerViaSSM(deploymentId, { image, domain, clientName }) {
  await addLog(deploymentId, `Starting Docker deployment via SSM for client: ${clientName}`);

  const containerName = `client-${clientName.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}`;

  // Build nginx config and run docker command
  const dockerCommand = [
    `docker pull ${image}`,
    `docker stop ${containerName} 2>/dev/null || true`,
    `docker rm ${containerName} 2>/dev/null || true`,
    `docker run -d --name ${containerName} --restart unless-stopped ` +
      `-e VIRTUAL_HOST=${domain} ` +
      `-e CLIENT_NAME=${clientName} ` +
      `${image}`,
    `docker ps --filter name=${containerName} --format "{{.ID}}"`,
  ].join(" && ");

  const command = new SendCommandCommand({
    InstanceIds: [process.env.EC2_INSTANCE_ID],
    DocumentName: "AWS-RunShellScript",
    Parameters: {
      commands: [dockerCommand],
    },
    Comment: `Deploy ${image} for ${clientName} on ${domain}`,
  });

  const response = await ssmClient.send(command);
  const commandId = response.Command.CommandId;

  await addLog(deploymentId, `SSM Command sent. CommandId: ${commandId}`);

  // Poll SSM for command completion
  const containerId = await pollSSMCommand(deploymentId, commandId);
  return { containerId, containerName };
}

// ─── Step 1 (Alt): Run Docker container on EC2 via SSH ───────────────────────
async function deployDockerViaSSH(deploymentId, { image, domain, clientName }) {
  await addLog(deploymentId, `Starting Docker deployment via SSH for client: ${clientName}`);

  const ssh = new NodeSSH();

  await ssh.connect({
    host: process.env.EC2_HOST,
    username: process.env.EC2_USER || "ubuntu",
    privateKeyPath: process.env.EC2_KEY_PATH,
  });

  await addLog(deploymentId, `SSH connection established to ${process.env.EC2_HOST}`);

  const containerName = `client-${clientName.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}`;

  // Pull image
  const pullResult = await ssh.execCommand(`docker pull ${image}`);
  if (pullResult.code !== 0) {
    throw new Error(`Docker pull failed: ${pullResult.stderr}`);
  }
  await addLog(deploymentId, `Image ${image} pulled successfully`, "success");

  // Stop and remove any existing container with the same name
  await ssh.execCommand(`docker stop ${containerName} 2>/dev/null; docker rm ${containerName} 2>/dev/null`);

  // Run container
  const runCommand =
    `docker run -d --name ${containerName} --restart unless-stopped ` +
    `-e VIRTUAL_HOST=${domain} ` +
    `-e CLIENT_NAME=${clientName} ` +
    `${image}`;

  const runResult = await ssh.execCommand(runCommand);
  if (runResult.code !== 0) {
    throw new Error(`Docker run failed: ${runResult.stderr}`);
  }

  const containerId = runResult.stdout.trim().substring(0, 12);
  await addLog(deploymentId, `Container started. ID: ${containerId}`, "success");

  ssh.dispose();
  return { containerId, containerName };
}

// ─── Step 2: Invoke Lambda for post-deployment setup ─────────────────────────
async function invokeLambda(deploymentId, payload) {
  await addLog(deploymentId, `Invoking Lambda: ${process.env.LAMBDA_FUNCTION_NAME}`);

  const command = new InvokeCommand({
    FunctionName: process.env.LAMBDA_FUNCTION_NAME || "post-deployment-setup",
    InvocationType: "RequestResponse",
    Payload: JSON.stringify(payload),
  });

  const response = await lambdaClient.send(command);

  const lambdaRequestId = response.$metadata.requestId;
  const statusCode = response.StatusCode;

  if (response.FunctionError) {
    const errorPayload = Buffer.from(response.Payload).toString("utf-8");
    throw new Error(`Lambda error: ${errorPayload}`);
  }

  const resultPayload = JSON.parse(Buffer.from(response.Payload).toString("utf-8"));
  await addLog(
    deploymentId,
    `Lambda invoked successfully. RequestId: ${lambdaRequestId}, StatusCode: ${statusCode}`,
    "success"
  );

  return { lambdaRequestId, resultPayload };
}

// ─── Helper: Poll SSM command until complete ─────────────────────────────────
async function pollSSMCommand(deploymentId, commandId, maxAttempts = 20) {
  const { SSMClient: SSM, GetCommandInvocationCommand } = require("@aws-sdk/client-ssm");

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 3000));

    try {
      const invocationCommand = new GetCommandInvocationCommand({
        CommandId: commandId,
        InstanceId: process.env.EC2_INSTANCE_ID,
      });

      const result = await ssmClient.send(invocationCommand);

      if (result.Status === "Success") {
        const output = result.StandardOutputContent || "";
        const containerId = output.trim().split("\n").pop().trim().substring(0, 12);
        await addLog(deploymentId, `SSM Command completed. Container ID: ${containerId}`, "success");
        return containerId;
      } else if (result.Status === "Failed" || result.Status === "TimedOut") {
        throw new Error(`SSM Command ${result.Status}: ${result.StandardErrorContent}`);
      }

      await addLog(deploymentId, `SSM Command status: ${result.Status} (attempt ${attempt + 1}/${maxAttempts})`);
    } catch (err) {
      if (err.name !== "InvocationDoesNotExist") throw err;
    }
  }

  throw new Error("SSM command polling timed out");
}

// ─── Main Worker ─────────────────────────────────────────────────────────────
const deploymentWorker = new Worker(
  "deployment-queue",
  async (job) => {
    const { deploymentId, clientName, domain, image } = job.data;

    console.log(`\n🚀 Processing deployment job: ${job.id} for ${clientName}`);

    try {
      // Update status to Running
      await Deployment.findByIdAndUpdate(deploymentId, { status: "Running" });
      await addLog(deploymentId, `Deployment job started. Image: ${image}, Domain: ${domain}`);

      // Step 1: Deploy Docker container on EC2
      let containerId, containerName;

      // Use SSM if EC2_INSTANCE_ID is set, else fall back to SSH
      if (process.env.EC2_INSTANCE_ID) {
        ({ containerId, containerName } = await deployDockerViaSSM(deploymentId, {
          image,
          domain,
          clientName,
        }));
      } else if (process.env.EC2_HOST) {
        ({ containerId, containerName } = await deployDockerViaSSH(deploymentId, {
          image,
          domain,
          clientName,
        }));
      } else {
        // Simulation mode for local testing
        await addLog(deploymentId, "No EC2 config found — running in simulation mode");
        await new Promise((r) => setTimeout(r, 2000));
        containerId = "simulated-" + Math.random().toString(36).substr(2, 8);
        containerName = `client-${clientName.toLowerCase().replace(/\s+/g, "-")}`;
        await addLog(deploymentId, `[SIMULATION] Docker container started: ${containerId}`, "success");
      }

      await Deployment.findByIdAndUpdate(deploymentId, { containerId });

      // Step 2: Invoke AWS Lambda for post-deployment setup
      let lambdaRequestId = null;

      if (process.env.LAMBDA_FUNCTION_NAME && process.env.AWS_ACCESS_KEY_ID !== "your_access_key_id") {
        const lambdaResult = await invokeLambda(deploymentId, {
          deploymentId,
          clientName,
          domain,
          image,
          containerId,
          containerName,
        });
        lambdaRequestId = lambdaResult.lambdaRequestId;
      } else {
        await addLog(deploymentId, "[SIMULATION] Lambda invoked for post-deployment setup", "success");
        lambdaRequestId = "simulated-lambda-" + Math.random().toString(36).substr(2, 8);
      }

      // Step 3: Mark as Completed
      await Deployment.findByIdAndUpdate(deploymentId, {
        status: "Completed",
        containerId,
        lambdaRequestId,
      });
      await addLog(
        deploymentId,
        `✅ Deployment completed! Container: ${containerId}, Lambda: ${lambdaRequestId}`,
        "success"
      );

      return { success: true, containerId, lambdaRequestId };
    } catch (error) {
      console.error(`❌ Deployment failed for ${clientName}:`, error.message);

      await Deployment.findByIdAndUpdate(deploymentId, {
        status: "Failed",
        errorMessage: error.message,
      });
      await addLog(deploymentId, `❌ Deployment failed: ${error.message}`, "error");

      throw error; // BullMQ will retry based on job options
    }
  },
  {
    connection: redisConnection,
    concurrency: 3,
  }
);

deploymentWorker.on("completed", (job, result) => {
  console.log(`✅ Job ${job.id} completed:`, result);
});

deploymentWorker.on("failed", (job, err) => {
  console.error(`❌ Job ${job.id} failed:`, err.message);
});

deploymentWorker.on("error", (err) => {
  console.error("Worker error:", err);
});

console.log("🔧 Deployment worker started and listening for jobs...");

module.exports = deploymentWorker;
