export interface UserProfile {
  email: string;
  name?: string;
  picture?: string;
  sub: string;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  user?: UserProfile;
  hasColabScope: boolean;
  hasDriveScope?: boolean;
  expiresInSeconds?: number;
}

export interface ColabRuntimeSpec {
  name?: string;
  displayName?: string;
  description?: string;
  variant?: 'VARIANT_UNSPECIFIED' | 'VARIANT_STANDARD' | 'VARIANT_CPU' | 'VARIANT_GPU' | 'VARIANT_TPU' | string;
  accelerator?: 'ACCELERATOR_UNSPECIFIED' | 'NONE' | 'T4' | 'V100' | 'A100' | 'L4' | string;
  shape?: 'SHAPE_UNSPECIFIED' | 'SHAPE_STANDARD' | 'SHAPE_HIGHMEM' | string;
  key?: {
    variant?: string;
    accelerator?: string;
    shape?: string;
  };
  eligible?: boolean;
  ineligibilityReason?: string;
  [key: string]: unknown;
}

export interface ColabRuntimeSpecsResponse {
  specs: ColabRuntimeSpec[];
  raw?: unknown;
  t4Eligible: boolean;
  t4Spec?: ColabRuntimeSpec;
}

export interface ColabRuntimeConnectionInfo {
  url?: string;
  token?: string;
  expiresAt?: string;
}

export interface ColabRuntime {
  name: string;
  state?: 'STATE_UNSPECIFIED' | 'STOPPED' | 'STARTING' | 'RUNNING' | 'TERMINATING' | 'FAILED' | string;
  connectionInfo?: ColabRuntimeConnectionInfo;
  createTime?: string;
  updateTime?: string;
  runtimeSpec?: ColabRuntimeSpec;
  [key: string]: unknown;
}

export interface ColabOperation {
  name: string;
  done?: boolean;
  error?: {
    code: number;
    message: string;
    details?: unknown[];
  };
  response?: unknown;
  metadata?: unknown;
}

export interface GPUVerificationResult {
  cuda_available: boolean;
  gpu_name: string | null;
  gpu_memory_gb: number | null;
  raw_output?: string;
  error?: string;
  verified: boolean;
}

export type VoiceEngine = 'xtts' | 'seedvc' | 'fish-speech';

export interface ExecutionLog {
  type: 'stdout' | 'stderr' | 'error' | 'status' | 'result';
  text: string;
  timestamp: string;
}
