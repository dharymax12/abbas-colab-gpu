import test from 'node:test';
import assert from 'node:assert';
import { ColabClient } from '../src/colab/client';
import axios from 'axios';

test('ColabClient T4 filtering logic', async () => {
  const mockSpecsResponse = {
    data: {
      runtimeSpecs: [
        {
          name: 'runtimespecs/standard-cpu',
          displayName: 'Standard CPU',
          variant: 'VARIANT_STANDARD',
          accelerator: 'ACCELERATOR_UNSPECIFIED',
          eligible: true,
        },
        {
          name: 'runtimespecs/gpu-t4',
          displayName: 'T4 GPU',
          variant: 'VARIANT_GPU',
          accelerator: 'T4',
          eligible: true,
        },
        {
          name: 'runtimespecs/gpu-a100',
          displayName: 'A100 GPU',
          variant: 'VARIANT_GPU',
          accelerator: 'A100',
          eligible: false,
          ineligibilityReason: 'RESOURCE_EXHAUSTED',
        },
      ],
    },
  };

  // Mock axios.get
  const originalGet = axios.get;
  (axios as any).get = async () => mockSpecsResponse;

  try {
    const client = new ColabClient('mock-token');
    const result = await client.getRuntimeSpecs();

    assert.strictEqual(result.specs.length, 3);
    assert.strictEqual(result.t4Eligible, true);
    assert.ok(result.t4Spec);
    assert.strictEqual(result.t4Spec?.accelerator, 'T4');
    assert.strictEqual(result.t4Spec?.variant, 'VARIANT_GPU');
  } finally {
    axios.get = originalGet;
  }
});

test('ColabClient handles ineligible T4 correctly', async () => {
  const mockSpecsResponse = {
    data: {
      runtimeSpecs: [
        {
          name: 'runtimespecs/gpu-t4',
          displayName: 'T4 GPU',
          variant: 'VARIANT_GPU',
          accelerator: 'T4',
          eligible: false,
          ineligibilityReason: 'QUOTA_EXCEEDED',
        },
      ],
    },
  };

  const originalGet = axios.get;
  (axios as any).get = async () => mockSpecsResponse;

  try {
    const client = new ColabClient('mock-token');
    const result = await client.getRuntimeSpecs();

    assert.strictEqual(result.t4Eligible, false);
    assert.strictEqual(result.t4Spec, undefined);
  } finally {
    axios.get = originalGet;
  }
});

test('ColabClient parses nested key structure from real Google Colab v1beta response', async () => {
  const mockRealResponse = {
    data: {
      runtimeSpecs: [
        {
          key: { variant: 'VARIANT_GPU', accelerator: 'T4', shape: 'SHAPE_HIGHMEM' },
        },
        {
          eligible: true,
          key: { variant: 'VARIANT_GPU', accelerator: 'T4', shape: 'SHAPE_STANDARD' },
        },
      ],
    },
  };

  const originalGet = axios.get;
  (axios as any).get = async () => mockRealResponse;

  try {
    const client = new ColabClient('mock-token');
    const result = await client.getRuntimeSpecs();

    assert.strictEqual(result.t4Eligible, true);
    assert.ok(result.t4Spec);
    assert.strictEqual(result.t4Spec?.variant, 'VARIANT_GPU');
    assert.strictEqual(result.t4Spec?.accelerator, 'T4');
    assert.strictEqual(result.t4Spec?.shape, 'SHAPE_STANDARD');
  } finally {
    axios.get = originalGet;
  }
});

test('ColabClient createRuntime payload structure', async () => {
  let postedUrl = '';
  let postedBody: any = null;

  const originalPost = axios.post;
  (axios as any).post = async (url: string, body: any) => {
    postedUrl = url;
    postedBody = body;
    return {
      data: {
        name: 'operations/mock-op-12345',
        done: false,
      },
    };
  };

  try {
    const client = new ColabClient('mock-token');
    const op = await client.createRuntime(
      {
        variant: 'VARIANT_GPU',
        accelerator: 'T4',
      },
      'req-id-uuid-test'
    );

    assert.ok(postedUrl.includes('requestId=req-id-uuid-test'));
    assert.strictEqual(postedBody?.runtimeSpec?.variant, 'VARIANT_GPU');
    assert.strictEqual(postedBody?.runtimeSpec?.accelerator, 'T4');
    assert.strictEqual(op.name, 'operations/mock-op-12345');
    assert.strictEqual(op.done, false);
  } finally {
    axios.post = originalPost;
  }
});
