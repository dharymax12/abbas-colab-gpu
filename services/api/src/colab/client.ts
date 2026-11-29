import axios, { AxiosError } from 'axios';
import {
  ColabOperation,
  ColabRuntime,
  ColabRuntimeSpec,
  ColabRuntimeSpecsResponse,
  REQUIRED_ACCELERATOR,
  REQUIRED_VARIANT,
} from '@abbas-colab-gpu/shared';
import { getAxiosProxyConfig } from '../utils/proxy-agent';

const COLAB_API_BASE = 'https://colaboratory.googleapis.com/v1beta';

export class ColabClient {
  constructor(private readonly accessToken: string) {}

  private get headers() {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  /**
   * GET /v1beta/runtimespecs
   * Retrieves available runtime configurations and user eligibility.
   */
  async getRuntimeSpecs(): Promise<ColabRuntimeSpecsResponse> {
    try {
      const response = await axios.get(`${COLAB_API_BASE}/runtimespecs`, {
        headers: this.headers,
        ...getAxiosProxyConfig(),
      });

      const data = response.data;
      console.log('[Colab API] runtimespecs response:', JSON.stringify(data));
      // Google Colab v1beta runtimespecs might return { runtimeSpecs: [...] } or an array
      const rawSpecs: any[] = data.runtimeSpecs || data.specs || (Array.isArray(data) ? data : []);

      const specs: ColabRuntimeSpec[] = rawSpecs.map((item) => {
        const variant = item.key?.variant ?? item.variant;
        const accelerator = item.key?.accelerator ?? item.accelerator;
        const shape = item.key?.shape ?? item.shape;
        const generatedName = [variant, accelerator, shape].filter(Boolean).join(' / ');

        return {
          ...item,
          name: item.name || generatedName,
          displayName: item.displayName || item.name || generatedName,
          description: item.description,
          variant,
          accelerator,
          shape,
          eligible: Boolean(item.eligible),
          ineligibilityReason: item.ineligibilityReason,
        };
      });

      // Find T4 specification matching exact Google requirements
      const t4Spec = specs.find(
        (s) =>
          (s.variant === REQUIRED_VARIANT || (s.variant && s.variant.toUpperCase().includes('GPU'))) &&
          (s.accelerator === REQUIRED_ACCELERATOR || (s.accelerator && s.accelerator.toUpperCase().includes('T4'))) &&
          s.eligible === true
      );

      return {
        specs,
        raw: data,
        t4Eligible: Boolean(t4Spec),
        t4Spec: t4Spec || undefined,
      };
    } catch (error) {
      throw this.handleColabError(error, 'Failed to fetch runtime specifications');
    }
  }

  /**
   * GET /v1beta/runtimes
   * Lists existing runtimes for the user
   */
  async listRuntimes(): Promise<ColabRuntime[]> {
    try {
      const response = await axios.get(`${COLAB_API_BASE}/runtimes`, {
        headers: this.headers,
        ...getAxiosProxyConfig(),
      });
      const data = response.data;
      const runtimes: any[] = data.runtimes || (Array.isArray(data) ? data : []);
      return runtimes as ColabRuntime[];
    } catch (error) {
      throw this.handleColabError(error, 'Failed to list runtimes');
    }
  }

  /**
   * POST /v1beta/runtimes
   * Starts runtime creation operation using the discovered spec.
   */
  async createRuntime(t4Spec: ColabRuntimeSpec, requestId: string): Promise<ColabOperation> {
    try {
      // Build request body according to official schema:
      // runtimeSpec should mirror the discovered specification parameters
      const body: any = {
        runtimeSpec: {
          variant: t4Spec.variant || REQUIRED_VARIANT,
          accelerator: t4Spec.accelerator || REQUIRED_ACCELERATOR,
          ...(t4Spec.shape ? { shape: t4Spec.shape } : {}),
        },
      };

      // Pass requestId query parameter for idempotency if supported
      const response = await axios.post(`${COLAB_API_BASE}/runtimes?requestId=${encodeURIComponent(requestId)}`, body, {
        headers: this.headers,
        ...getAxiosProxyConfig(),
      });

      console.log('[Colab API] createRuntime response:', JSON.stringify(response.data));
      return response.data as ColabOperation;
    } catch (error) {
      throw this.handleColabError(error, 'Failed to create runtime');
    }
  }

  /**
   * GET /v1beta/{operation_name}
   * Polls long-running operation status
   */
  async getOperation(operationName: string): Promise<ColabOperation> {
    try {
      // Google operation name might already contain the path or relative name
      const url = operationName.startsWith('http')
        ? operationName
        : `${COLAB_API_BASE}/${operationName.replace(/^\/?(v1beta\/)?/, '')}`;

      const response = await axios.get(url, { headers: this.headers, ...getAxiosProxyConfig() });
      return response.data as ColabOperation;
    } catch (error) {
      throw this.handleColabError(error, `Failed to poll operation ${operationName}`);
    }
  }

  /**
   * GET /v1beta/{runtime_name}
   * Retrieves runtime details and connection info.
   */
  async getRuntime(runtimeName: string): Promise<ColabRuntime> {
    try {
      const url = runtimeName.startsWith('http')
        ? runtimeName
        : `${COLAB_API_BASE}/${runtimeName.replace(/^\/?(v1beta\/)?/, '')}`;

      const response = await axios.get(url, { headers: this.headers, ...getAxiosProxyConfig() });
      return response.data as ColabRuntime;
    } catch (error) {
      throw this.handleColabError(error, `Failed to fetch runtime ${runtimeName}`);
    }
  }

  /**
   * DELETE /v1beta/{runtime_name}
   * Deletes / releases the allocated runtime
   */
  async deleteRuntime(runtimeName: string): Promise<any> {
    try {
      const url = runtimeName.startsWith('http')
        ? runtimeName
        : `${COLAB_API_BASE}/${runtimeName.replace(/^\/?(v1beta\/)?/, '')}`;

      const response = await axios.delete(url, { headers: this.headers, ...getAxiosProxyConfig() });
      return response.data;
    } catch (error) {
      throw this.handleColabError(error, `Failed to delete runtime ${runtimeName}`);
    }
  }

  private handleColabError(error: any, fallbackMessage: string): Error {
    if (axios.isAxiosError(error)) {
      const axiosErr = error as AxiosError<any>;
      const status = axiosErr.response?.status;
      const data = axiosErr.response?.data;
      const apiMessage = data?.error?.message || data?.message || axiosErr.message;
      const statusText = data?.error?.status || `HTTP_${status}`;

      let arabicTip = '';
      if (status === 401) {
        arabicTip = 'انتهت صلاحية جلسة Google أو تم إلغاؤها. يرجى إعادة تسجيل الدخول.';
      } else if (status === 403) {
        arabicTip = 'تم رفض الوصول. تأكد من تفعيل Colaboratory API ومنح صلاحية colaboratory المطلوبة.';
      } else if (status === 429 || statusText === 'RESOURCE_EXHAUSTED') {
        arabicTip = 'تم تجاوز حصة Google Colab (Resource Exhausted). يرجى الانتظار حتى يتم تجديد الحصة.';
      } else if (statusText === 'FAILED_PRECONDITION') {
        arabicTip = 'شروط البيئة غير مستوفاة (Failed Precondition).';
      }

      const err = new Error(
        `[${statusText}] ${fallbackMessage}: ${apiMessage} ${arabicTip ? `(${arabicTip})` : ''}`
      );
      (err as any).statusCode = status;
      (err as any).colabDetails = data;
      return err;
    }
    return error instanceof Error ? error : new Error(fallbackMessage);
  }
}
