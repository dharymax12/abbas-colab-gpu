import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getValidAccessToken } from '../auth/oauth';
import { getSession, saveSession } from '../auth/session';
import { ColabClient } from '../colab/client';
import { JupyterExecutor } from '../colab/jupyter';
import { ensureSession } from './auth';

export const colabRouter = Router();

// Middleware to extract valid Google access token
async function requireAuth(req: Request, res: Response, next: () => void) {
  try {
    const sessionId = (req as any).sessionId;
    const token = await getValidAccessToken(sessionId);
    (req as any).accessToken = token;
    next();
  } catch (err: any) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: err.message,
    });
  }
}

/**
 * GET /api/colab/specs
 * Queries Google Colab runtimespecs API and checks T4 eligibility
 */
colabRouter.get('/specs', ensureSession, requireAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = (req as any).accessToken;
    const client = new ColabClient(accessToken);
    const specsResponse = await client.getRuntimeSpecs();
    res.json(specsResponse);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({
      error: 'SPECS_FETCH_FAILED',
      message: err.message,
      details: err.colabDetails,
    });
  }
});

/**
 * GET /api/colab/status
 * Combined Colab & Runtime status
 */
colabRouter.get('/status', ensureSession, requireAuth, async (req: Request, res: Response) => {
  try {
    const sessionId = (req as any).sessionId;
    const session = getSession(sessionId);
    const accessToken = (req as any).accessToken;
    const client = new ColabClient(accessToken);

    const [specs, runtimes] = await Promise.all([
      client.getRuntimeSpecs(),
      client.listRuntimes().catch(() => []),
    ]);

    let activeRuntime = null;
    if (session?.lastActiveRuntimeName) {
      try {
        activeRuntime = await client.getRuntime(session.lastActiveRuntimeName);
      } catch {
        // active runtime may have been deleted or expired
      }
    }

    res.json({
      apiConnected: true,
      t4Eligible: specs.t4Eligible,
      t4Spec: specs.t4Spec,
      activeRuntime,
      runtimesCount: runtimes.length,
    });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({
      error: 'COLAB_STATUS_FAILED',
      message: err.message,
    });
  }
});

/**
 * GET /api/colab/runtimes
 * Lists all active runtimes for the user
 */
colabRouter.get('/runtimes', ensureSession, requireAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = (req as any).accessToken;
    const client = new ColabClient(accessToken);
    const runtimes = await client.listRuntimes();
    res.json({ runtimes });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({
      error: 'RUNTIMES_FETCH_FAILED',
      message: err.message,
    });
  }
});

/**
 * POST /api/colab/runtime
 * Creates a new T4 runtime with idempotency check
 */
colabRouter.post('/runtime', ensureSession, requireAuth, async (req: Request, res: Response) => {
  const sessionId = (req as any).sessionId;
  const session = getSession(sessionId)!;

  try {
    const accessToken = (req as any).accessToken;
    const client = new ColabClient(accessToken);

    // 1. Discover specs and verify T4 eligibility
    const specsResponse = await client.getRuntimeSpecs();
    if (!specsResponse.t4Eligible || !specsResponse.t4Spec) {
      return res.status(400).json({
        error: 'T4_NOT_ELIGIBLE',
        message: 'NVIDIA T4 is currently not eligible or available for this account on Google Colab.',
        specs: specsResponse.specs,
      });
    }

    // 2. Prevent accidental duplicate creation
    const requestId = req.body?.requestId || uuidv4();
    if (!session.idempotencyKeys) {
      session.idempotencyKeys = new Set();
    }
    if (session.idempotencyKeys.has(requestId)) {
      return res.status(409).json({
        error: 'DUPLICATE_REQUEST',
        message: 'A runtime creation with this requestId is already processed or in progress.',
      });
    }
    session.idempotencyKeys.add(requestId);

    // 3. Initiate creation operation
    const operation = await client.createRuntime(specsResponse.t4Spec, requestId);
    
    // Save operation name to track
    saveSession(session);

    res.json({
      message: 'Runtime creation initiated',
      operation,
      requestId,
    });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({
      error: 'RUNTIME_CREATION_FAILED',
      message: err.message,
      details: err.colabDetails,
    });
  }
});

/**
 * GET /api/colab/runtime/:id
 * Polls runtime creation operation OR retrieves runtime details
 */
colabRouter.get('/runtime/:id(*)', ensureSession, requireAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = (req as any).accessToken;
    const resourceId = req.params.id;
    const client = new ColabClient(accessToken);
    const sessionId = (req as any).sessionId;
    const session = getSession(sessionId);

    // If it's an operation
    if (resourceId.includes('operations')) {
      try {
        const operation = await client.getOperation(resourceId);

        // If done and contains response, store runtime name in session
        if (operation.done && (operation.response as any)?.name) {
          if (session) {
            session.lastActiveRuntimeName = (operation.response as any).name;
            saveSession(session);
          }
        }

        return res.json({ type: 'operation', data: operation });
      } catch (opErr: any) {
        // Some Colab v1beta operations return 404 once finalized or if polled via /operations;
        // check listRuntimes() to see if the runtime was provisioned.
        if (opErr.statusCode === 404) {
          const runtimes = await client.listRuntimes().catch(() => []);
          const latestRuntime = runtimes.find((r) => r.state !== 'TERMINATING' && r.state !== 'FAILED') || runtimes[0];
          if (latestRuntime) {
            const fullRuntime = latestRuntime.connectionInfo
              ? latestRuntime
              : await client.getRuntime(latestRuntime.name).catch(() => latestRuntime);
            if (session) {
              session.lastActiveRuntimeName = fullRuntime.name;
              saveSession(session);
            }
            return res.json({ type: 'runtime', data: fullRuntime });
          }
        }
        throw opErr;
      }
    }

    // Otherwise, it's a runtime
    const runtime = await client.getRuntime(resourceId);
    if (session) {
      session.lastActiveRuntimeName = runtime.name;
      saveSession(session);
    }
    return res.json({ type: 'runtime', data: runtime });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({
      error: 'RUNTIME_FETCH_FAILED',
      message: err.message,
    });
  }
});

/**
 * DELETE /api/colab/runtime/:id
 * Terminates the specified runtime
 */
colabRouter.delete('/runtime/:id(*)', ensureSession, requireAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = (req as any).accessToken;
    const runtimeName = req.params.id;
    const client = new ColabClient(accessToken);
    const sessionId = (req as any).sessionId;
    const session = getSession(sessionId);

    let result: any = null;
    let alreadyDeleted = false;
    try {
      result = await client.deleteRuntime(runtimeName);
    } catch (delErr: any) {
      // If Colab already reclaimed/terminated this runtime (404 NOT_FOUND), treat as ended cleanly
      if (delErr.statusCode === 404 || String(delErr.message || '').includes('NOT_FOUND')) {
        alreadyDeleted = true;
      } else {
        throw delErr;
      }
    }

    if (session && session.lastActiveRuntimeName === runtimeName) {
      session.lastActiveRuntimeName = undefined;
      saveSession(session);
    }

    res.json({
      success: true,
      alreadyDeleted,
      message: alreadyDeleted ? 'تم إنهاء بيئة العمل (كانت منتهية مسبقاً من Google Colab)' : 'تم إنهاء بيئة العمل بنجاح',
      result,
    });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({
      error: 'RUNTIME_DELETE_FAILED',
      message: err.message,
    });
  }
});

/**
 * POST /api/colab/test-gpu
 * Connects to active runtime via Jupyter REST/WS and runs real CUDA T4 test
 */
colabRouter.post('/test-gpu', ensureSession, requireAuth, async (req: Request, res: Response) => {
  try {
    const sessionId = (req as any).sessionId;
    const session = getSession(sessionId);
    const accessToken = (req as any).accessToken;
    const client = new ColabClient(accessToken);

    const runtimeName = req.body?.runtimeName || session?.lastActiveRuntimeName;
    if (!runtimeName) {
      return res.status(400).json({
        error: 'NO_ACTIVE_RUNTIME',
        message: 'No active runtime found. Please create or connect to a T4 runtime first.',
      });
    }

    // Fetch current runtime connection info from Google
    const runtime = await client.getRuntime(runtimeName);
    const connectionInfo = runtime.connectionInfo;

    if (!connectionInfo || !connectionInfo.url || !connectionInfo.token) {
      return res.status(502).json({
        error: 'RUNTIME_NOT_READY',
        message: 'Runtime connection information is not yet available. Please wait until state is RUNNING.',
        runtimeState: runtime.state,
      });
    }

    // Connect via Jupyter WebSocket
    const executor = new JupyterExecutor({
      url: connectionInfo.url,
      proxyToken: connectionInfo.token,
    });

    const verificationResult = await executor.verifyGPU();

    res.json({
      success: verificationResult.verified,
      result: verificationResult,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'GPU_TEST_FAILED',
      message: err.message,
    });
  }
});
