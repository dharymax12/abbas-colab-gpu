import axios from 'axios';
import WebSocket from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { ExecutionLog, GPUVerificationResult } from '@abbas-colab-gpu/shared';
import { getAxiosProxyConfig } from '../utils/proxy-agent';

export interface JupyterConnectionOptions {
  url: string;
  proxyToken: string;
}

export class JupyterExecutor {
  private baseUrl: string;
  private proxyToken: string;

  constructor(options: JupyterConnectionOptions) {
    // Normalise baseUrl, strip trailing slash
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.proxyToken = options.proxyToken;
  }

  private get authHeaders() {
    return {
      'X-Colab-Runtime-Proxy-Token': this.proxyToken,
      'Authorization': `Bearer ${this.proxyToken}`,
      'Content-Type': 'application/json',
    };
  }

  /**
   * Creates a new Jupyter kernel or reuses an existing active kernel.
   * Retries on transient 404/502/503/504 while Colab proxy finishes warming up.
   */
  async getOrCreateKernel(forceNew: boolean = false): Promise<string> {
    const maxAttempts = 7;
    const delays = [3000, 4000, 5000, 6000, 8000, 10000];
    let lastErr: any;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (!forceNew) {
          // 1. Try listing active healthy kernels — allow up to 60 s for a cold Colab runtime
          const listRes = await axios.get(`${this.baseUrl}/api/kernels`, {
            headers: this.authHeaders,
            timeout: 60000,
            ...getAxiosProxyConfig(),
          });

          if (Array.isArray(listRes.data) && listRes.data.length > 0) {
            const healthy = listRes.data.find(
              (k: any) => k?.id && k.execution_state !== 'dead' && k.execution_state !== 'restarting'
            );
            if (healthy) {
              return healthy.id;
            }
          }
        }

        // 2. Create new kernel
        const createRes = await axios.post(
          `${this.baseUrl}/api/kernels`,
          { name: 'python3' },
          { headers: this.authHeaders, timeout: 60000, ...getAxiosProxyConfig() }
        );

        return createRes.data.id;
      } catch (err: any) {
        lastErr = err;
        const status = err.response?.status;
        const isTransient = status === 404 || status === 502 || status === 503 || status === 504;
        console.warn(
          `[JupyterExecutor] getOrCreateKernel attempt ${attempt}/${maxAttempts} failed (${status || err.code || err.message}) for ${this.baseUrl}/api/kernels`
        );
        if (!isTransient || attempt === maxAttempts) {
          break;
        }
        await new Promise((r) => setTimeout(r, delays[attempt - 1] || 5000));
      }
    }

    const status = lastErr?.response?.status;
    throw new Error(
      `Failed to initialize Jupyter kernel: ${lastErr?.message}${status === 404 ? ' (بيئة Colab غير متصلة أو انتهت صلاحيتها — جرب إنهاء البيئة وتخصيص بيئة جديدة)' : ''}`
    );
  }

  /** Best-effort delete a broken kernel and create a brand-new one */
  async recreateKernel(oldKernelId: string): Promise<string> {
    await axios
      .delete(`${this.baseUrl}/api/kernels/${encodeURIComponent(oldKernelId)}`, {
        headers: this.authHeaders,
        timeout: 15000,
        ...getAxiosProxyConfig(),
      })
      .catch(() => {});
    return this.getOrCreateKernel(true);
  }

  /**
   * Executes Python code on the Jupyter kernel using WebSocket channels.
   * Automatically recreates a fresh kernel once on 404 or premature 1006 WebSocket closure.
   */
  async executeCode(
    kernelId: string,
    code: string,
    onLog?: (log: ExecutionLog) => void,
    timeoutMs: number = 300000
  ): Promise<{
    stdout: string;
    stderr: string;
    result: string | null;
    logs: ExecutionLog[];
    status: 'ok' | 'error' | 'timeout';
  }> {
    try {
      const first = await this.executeCodeOnce(kernelId, code, onLog, timeoutMs);
      if (first.status === 'error' && first.stderr.includes('code 1006')) {
        console.warn(`[JupyterExecutor] WebSocket 1006 on kernel ${kernelId}, creating fresh kernel and retrying...`);
        const newKernelId = await this.recreateKernel(kernelId);
        return await this.executeCodeOnce(newKernelId, code, onLog, timeoutMs);
      }
      return first;
    } catch (err: any) {
      if (String(err?.message || '').includes('404')) {
        console.warn(`[JupyterExecutor] Kernel ${kernelId} returned 404 on WebSocket, creating fresh kernel and retrying...`);
        const newKernelId = await this.recreateKernel(kernelId);
        return await this.executeCodeOnce(newKernelId, code, onLog, timeoutMs);
      }
      throw err;
    }
  }

  private async executeCodeOnce(
    kernelId: string,
    code: string,
    onLog?: (log: ExecutionLog) => void,
    timeoutMs: number = 300000
  ): Promise<{
    stdout: string;
    stderr: string;
    result: string | null;
    logs: ExecutionLog[];
    status: 'ok' | 'error' | 'timeout';
  }> {
    const sessionMsgId = uuidv4();
    const wsUrl =
      this.baseUrl.replace(/^http/, 'ws') +
      `/api/kernels/${kernelId}/channels?session_id=${encodeURIComponent(sessionMsgId)}`;
    const logs: ExecutionLog[] = [];
    let stdout = '';
    let stderr = '';
    let result: string | null = null;
    let executionStatus: 'ok' | 'error' | 'timeout' = 'ok';

    const appendLog = (type: ExecutionLog['type'], text: string) => {
      const entry: ExecutionLog = {
        type,
        text,
        timestamp: new Date().toISOString(),
      };
      logs.push(entry);
      if (onLog) onLog(entry);
    };

    return new Promise((resolve, reject) => {
      const msgId = uuidv4();

      const ws = new WebSocket(wsUrl, {
        headers: {
          'X-Colab-Runtime-Proxy-Token': this.proxyToken,
          'Authorization': `Bearer ${this.proxyToken}`,
        },
      });

      let completed = false;
      let opened = false;
      let msgCount = 0;
      let drainTimer: ReturnType<typeof setTimeout> | null = null;

      // Send standard Jupyter JSON kernel_info_request every 15s to keep proxy WS alive
      const heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN && !completed) {
          try {
            ws.send(
              JSON.stringify({
                header: {
                  msg_id: uuidv4(),
                  username: 'colab_user',
                  session: sessionMsgId,
                  msg_type: 'kernel_info_request',
                  version: '5.3',
                },
                parent_header: {},
                metadata: {},
                content: {},
                channel: 'shell',
              })
            );
          } catch {}
        }
      }, 15000);

      const cleanupTimers = () => {
        clearTimeout(timeout);
        clearInterval(heartbeatTimer);
        if (drainTimer) clearTimeout(drainTimer);
      };

      const finishExecution = () => {
        if (completed) return;
        completed = true;
        cleanupTimers();
        try { ws.close(); } catch {}
        resolve({
          stdout,
          stderr,
          result,
          logs,
          status: executionStatus,
        });
      };

      const timeout = setTimeout(() => {
        completed = true;
        cleanupTimers();
        try {
          ws.close();
        } catch {}
        appendLog('error', `Execution timed out after ${Math.round(timeoutMs / 1000)} seconds`);
        resolve({
          stdout,
          stderr,
          result,
          logs,
          status: 'timeout',
        });
      }, timeoutMs);

      ws.on('open', () => {
        opened = true;
        appendLog('status', 'Jupyter WebSocket channel connected.');
        const executeMsg = {
          header: {
            msg_id: msgId,
            username: 'colab_user',
            session: sessionMsgId,
            msg_type: 'execute_request',
            version: '5.3',
          },
          parent_header: {},
          metadata: {},
          content: {
            code,
            silent: false,
            store_history: true,
            user_expressions: {},
            allow_stdin: false,
            stop_on_error: true,
          },
          channel: 'shell',
        };
        ws.send(JSON.stringify(executeMsg));
      });

      ws.on('message', (data: Buffer | string) => {
        msgCount++;
        try {
          const msg = JSON.parse(data.toString());
          const msgType = msg.msg_type || msg.header?.msg_type;

          if (msgType === 'stream') {
            const text = msg.content?.text || '';
            if (msg.content?.name === 'stdout') {
              stdout += text;
              appendLog('stdout', text);
            } else if (msg.content?.name === 'stderr') {
              stderr += text;
              appendLog('stderr', text);
            }
          } else if (msgType === 'execute_result' || msgType === 'display_data') {
            const dataObj = msg.content?.data;
            const plainText = dataObj?.['text/plain'] || JSON.stringify(dataObj);
            result = plainText;
            appendLog('result', plainText);
          } else if (msgType === 'error') {
            executionStatus = 'error';
            const ename = msg.content?.ename || 'Error';
            const evalue = msg.content?.evalue || '';
            const traceback = (msg.content?.traceback || []).join('\n');
            const errText = `${ename}: ${evalue}\n${traceback}`;
            stderr += errText;
            appendLog('error', errText);
          } else if (msgType === 'execute_reply' && msg.parent_header?.msg_id === msgId) {
            if (msg.content?.status === 'error') {
              executionStatus = 'error';
            }
            // Allow 300ms for any trailing iopub stream messages before completing
            if (!drainTimer) {
              drainTimer = setTimeout(finishExecution, 300);
            }
          } else if (msgType === 'status') {
            const executionState = msg.content?.execution_state;
            if (
              executionState === 'idle' &&
              msg.parent_header?.msg_id === msgId
            ) {
              finishExecution();
            }
          }
        } catch (e: any) {
          appendLog('error', `Failed to parse message: ${e.message}`);
        }
      });

      ws.on('error', (err) => {
        completed = true;
        cleanupTimers();
        appendLog('error', `WebSocket error: ${err.message}`);
        reject(err);
      });

      ws.on('close', (code) => {
        cleanupTimers();
        if (!completed) {
          executionStatus = 'error';
          const msg = `WebSocket closed prematurely (code ${code}, opened=${opened}, msgs=${msgCount}) before execution finished.`;
          stderr = stderr ? `${stderr}\n${msg}` : msg;
          appendLog('error', msg);
        }
        resolve({
          stdout,
          stderr,
          result,
          logs,
          status: executionStatus,
        });
      });
    });
  }

  /**
   * Run the official T4 GPU verification script
   */
  async verifyGPU(): Promise<GPUVerificationResult> {
    const pythonCode = `import torch
import subprocess
import json

result = {
  "cuda_available": torch.cuda.is_available(),
  "gpu_name": None,
  "gpu_memory_gb": None
}

if torch.cuda.is_available():
  result["gpu_name"] = torch.cuda.get_device_name(0)
  result["gpu_memory_gb"] = round(
    torch.cuda.get_device_properties(0).total_memory / 1024**3, 2
  )

print(json.dumps(result, indent=2))
assert result["cuda_available"], "CUDA is unavailable"
assert "T4" in result["gpu_name"], "Expected NVIDIA T4"
`;

    const kernelId = await this.getOrCreateKernel();
    const execution = await this.executeCode(kernelId, pythonCode);

    let parsedResult: any = null;
    try {
      // Find JSON block in stdout
      const jsonMatch = execution.stdout.match(/\{[\s\S]*"cuda_available"[\s\S]*\}/);
      if (jsonMatch) {
        parsedResult = JSON.parse(jsonMatch[0]);
      }
    } catch {}

    const cudaAvailable = Boolean(parsedResult?.cuda_available);
    const gpuName = parsedResult?.gpu_name || null;
    const gpuMemoryGb = parsedResult?.gpu_memory_gb || null;
    const verified =
      cudaAvailable &&
      typeof gpuName === 'string' &&
      gpuName.toUpperCase().includes('T4') &&
      execution.status === 'ok';

    return {
      cuda_available: cudaAvailable,
      gpu_name: gpuName,
      gpu_memory_gb: gpuMemoryGb,
      raw_output: execution.stdout + (execution.stderr ? `\n[STDERR]: ${execution.stderr}` : ''),
      error: execution.status !== 'ok' ? (execution.stderr || 'GPU verification assertion failed') : undefined,
      verified,
    };
  }
}
