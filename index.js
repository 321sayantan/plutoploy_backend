import express from 'express';
import Docker from 'dockerode';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';

const app = express();
const PORT = process.env.PORT || 9000;

// Middleware
app.use(express.json());

// Initialize Docker
const docker = new Docker();

// Store active container runs
const activeRuns = new Map();

// Logs directory
const LOGS_DIR = path.join(process.cwd(), 'logs');
await fs.promises.mkdir(LOGS_DIR, { recursive: true });

// Docker image name (change this to your image)
const DOCKER_IMAGE = process.env.DOCKER_IMAGE || 'sayantan001/plutoploy:latest';

// Maximum execution time (in milliseconds)
const MAX_EXECUTION_TIME = parseInt(process.env.MAX_EXECUTION_TIME) || 300000; // 5 minutes

/**
 * API Endpoint: POST /api/run
 * Body: { gitUrl: "https://github.com/user/repo.git", projectId: "project-123" }
 */
app.post('/api/run', async (req, res) => {
    const { gitUrl, projectId } = req.body;

    // Validate input
    if (!gitUrl || !projectId) {
        return res.status(400).json({
            error: 'Missing required fields',
            message: 'gitUrl and projectId are required'
        });
    }

    // Validate Git URL
    if (!isValidGitUrl(gitUrl)) {
        return res.status(400).json({
            error: 'Invalid Git URL',
            message: 'Please provide a valid Git repository URL'
        });
    }

    // Generate a unique run ID
    const runId = uuidv4();

    console.log(`[${runId}] Starting container for project: ${projectId}`);
    console.log(`[${runId}] Git URL: ${gitUrl}`);

    // Send immediate response
    res.status(202).json({
        runId,
        projectId,
        status: 'queued',
        message: 'Container run has been queued',
        endpoint: `/api/run/${runId}/status`
    });

    // Process container run asynchronously
    runContainer(gitUrl, projectId, runId).catch(error => {
        console.error(`[${runId}] Container run failed:`, error);
        activeRuns.set(runId, {
            status: 'failed',
            error: error.message,
            timestamp: new Date().toISOString()
        });
    });
});

/**
 * API Endpoint: GET /api/run/:runId/status
 * Get the status of a container run
 */
// app.get('/api/run/:runId/status', (req, res) => {
//     const { runId } = req.params;
//     const runStatus = activeRuns.get(runId);

//     if (!runStatus) {
//         return res.status(404).json({
//             error: 'Run not found',
//             message: `No run found with ID: ${runId}`
//         });
//     }

//     res.json({
//         runId,
//         ...runStatus
//     });
// });

/**
 * API Endpoint: GET /api/run/:runId/logs
 * Get the logs of a container run
 */
// app.get('/api/run/:runId/logs', async (req, res) => {
//     const { runId } = req.params;
//     const runStatus = activeRuns.get(runId);

//     if (!runStatus) {
//         return res.status(404).json({
//             error: 'Run not found',
//             message: `No run found with ID: ${runId}`
//         });
//     }

//     const logFile = path.join(LOGS_DIR, `${runId}.log`);
//     try {
//         const logs = await fs.readFile(logFile, 'utf-8');
//         res.json({
//             runId,
//             logs,
//             timestamp: new Date().toISOString()
//         });
//     } catch (error) {
//         res.json({
//             runId,
//             logs: 'No logs available',
//             timestamp: new Date().toISOString()
//         });
//     }
// });

/**
 * API Endpoint: GET /api/runs
 * Get all container runs
 */
// app.get('/api/runs', (req, res) => {
//     const runs = Array.from(activeRuns.entries()).map(([runId, data]) => ({
//         runId,
//         ...data
//     }));
//     res.json({
//         runs,
//         total: runs.length,
//         timestamp: new Date().toISOString()
//     });
// });

/**
 * API Endpoint: DELETE /api/run/:runId
 * Cancel and cleanup a container run
 */
// app.delete('/api/run/:runId', async (req, res) => {
//     const { runId } = req.params;
//     const runStatus = activeRuns.get(runId);

//     if (!runStatus) {
//         return res.status(404).json({
//             error: 'Run not found',
//             message: `No run found with ID: ${runId}`
//         });
//     }

//     // If container is still running, stop it
//     if (runStatus.containerId) {
//         try {
//             const container = docker.getContainer(runStatus.containerId);
//             await container.stop();
//             await container.remove();
//             console.log(`[${runId}] Container stopped and removed`);
//         } catch (error) {
//             console.error(`[${runId}] Error stopping container:`, error);
//         }
//     }

//     // Update status
//     activeRuns.set(runId, {
//         ...runStatus,
//         status: 'cancelled',
//         cancelledAt: new Date().toISOString()
//     });

//     res.json({
//         message: 'Container run cancelled and cleaned up',
//         runId,
//         timestamp: new Date().toISOString()
//     });
// });

/**
 * Health check endpoint
 */
// app.get('/health', (req, res) => {
//     res.json({
//         status: 'healthy',
//         timestamp: new Date().toISOString()
//     });
// });

/**
 * Main function to run container
 */
async function runContainer(gitUrl, projectId, runId) {
    const logFile = path.join(LOGS_DIR, `${runId}.log`);
    // const logStream = fs.createWriteStream(logFile, { flags: 'a' });

    const log = (message) => {
        const timestamp = new Date().toISOString();
        const logMessage = `[${timestamp}] ${message}\n`;
        // logStream.write(logMessage);
        console.log(`[${runId}] ${message}`);
    };

    let container = null;

    try {
        // Update status
        activeRuns.set(runId, {
            status: 'starting',
            projectId,
            gitUrl,
            timestamp: new Date().toISOString()
        });

        log(`Starting container from image: ${DOCKER_IMAGE}`);
        log(`Project ID: ${projectId}`);
        log(`Git URL: ${gitUrl}`);

        // Check if image exists
        try {
            await docker.getImage(DOCKER_IMAGE).inspect();
        } catch (error) {
            throw new Error(`Docker image '${DOCKER_IMAGE}' not found. Please build it first.`);
        }

        // Create container with environment variables
        log('Creating container...');
        container = await docker.createContainer({
            Image: DOCKER_IMAGE,
            name: `run-${runId}`,
            Env: [
                `GIT_REPOSITORY__URL=${gitUrl}`,
                `PROJECT_ID=${projectId}`,
                // `RUN_ID=${runId}`
            ],
            WorkingDir: '/app',
            HostConfig: {
                AutoRemove: false, // We'll remove manually
                Memory: 1024 * 1024 * 1024, // 1GB memory limit
                MemorySwap: 0,
                CpuShares: 512,
                NetworkMode: 'bridge'
            }
        });

        log(`Container created: ${container.id}`);

        // Update status with container ID
        activeRuns.set(runId, {
            ...activeRuns.get(runId),
            containerId: container.id,
            status: 'running'
        });

        // Start container
        log('Starting container...');
        await container.start();

        // Set up timeout for container execution
        const timeoutId = setTimeout(async () => {
            log(`Container execution exceeded time limit (${MAX_EXECUTION_TIME/1000} seconds)`);
            try {
                await container.stop();
                log('Container stopped due to timeout');
            } catch (error) {
                log(`Error stopping container: ${error.message}`);
            }
        }, MAX_EXECUTION_TIME);

        // Wait for container to finish
        log('Waiting for container to complete...');
        const result = await container.wait();

        // Clear timeout
        clearTimeout(timeoutId);

        // Get container logs
        log('Fetching container logs...');
        const logs = await container.logs({
            stdout: true,
            stderr: true,
            follow: false
        });

        const output = logs.toString('utf-8');
        log(`Container exited with code: ${result.StatusCode}`);
        log(`Container output:\n${output}`);

        // Determine status based on exit code
        const finalStatus = result.StatusCode === 0 ? 'completed' : 'failed';
        const message = result.StatusCode === 0 
            ? 'Container executed successfully' 
            : 'Container execution failed';

        // Update final status
        activeRuns.set(runId, {
            ...activeRuns.get(runId),
            status: finalStatus,
            exitCode: result.StatusCode,
            output: output || 'No output',
            message: message,
            completedAt: new Date().toISOString()
        });

        log(`Container run ${finalStatus} with exit code ${result.StatusCode}`);

        // Stop and remove container
        log('Stopping and removing container...');
        try {
            await container.stop();
        } catch (error) {
            // Ignore "already stopped" errors (HTTP 304)
            if (error.statusCode !== 304) {
                log(`Warning: Error stopping container: ${error.message}`);
            }
        }
        try {
            await container.remove();
        } catch (error) {
            if (error.statusCode !== 304) {
                log(`Warning: Error removing container: ${error.message}`);
            }
        }
        log('Container removed successfully');

        // Clean up log stream
        logStream.end();

        return {
            runId,
            status: finalStatus,
            exitCode: result.StatusCode,
            output
        };

    } catch (error) {
        log(`Error: ${error.message}`);
        log(`Stack: ${error.stack}`);

        // Update status with error
        activeRuns.set(runId, {
            ...activeRuns.get(runId),
            status: 'failed',
            error: error.message,
            failedAt: new Date().toISOString()
        });

        // Cleanup container
        if (container) {
            try {
                log('Cleaning up container...');
                try {
                    await container.stop();
                } catch (error) {
                    // Ignore "already stopped" errors (HTTP 304)
                    if (error.statusCode !== 304) {
                        log(`Cleanup stop error: ${error.message}`);
                    }
                }
                try {
                    await container.remove();
                } catch (error) {
                    if (error.statusCode !== 304) {
                        log(`Cleanup remove error: ${error.message}`);
                    }
                }
                log('Container removed during error cleanup');
            } catch (cleanupError) {
                log(`Container cleanup error: ${cleanupError.message}`);
            }
        }

        logStream.end();
        throw error;
    }
}

/**
 * Validate Git URL
 */
function isValidGitUrl(url) {
    const regex = /^(https?:\/\/|git@)[^\s]+(\.git)?$/;
    return regex.test(url);
}

/**
 * Start the server
 */
app.listen(PORT, () => {
    console.log(`Container Runner API is running on port ${PORT}`);
    console.log(`Using Docker image: ${DOCKER_IMAGE}`);
    console.log(`Maximum execution time: ${MAX_EXECUTION_TIME/1000} seconds`);
    console.log(`Logs directory: ${LOGS_DIR}`);
});