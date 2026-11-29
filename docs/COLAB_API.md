# Google Colab REST API Reference & Integration — Abbas Colab GPU

## 1. Overview
The Google Colab v1beta REST API provides programmatic access to allocate, inspect, and terminate Google Colab runtimes.

Official Base URL:
`https://colaboratory.googleapis.com/v1beta`

Required OAuth Scope:
`https://www.googleapis.com/auth/colaboratory`

## 2. API Endpoints

### 2.1 Get Runtime Specifications
- **URL**: `GET https://colaboratory.googleapis.com/v1beta/runtimespecs`
- **Headers**:
  `Authorization: Bearer <ACCESS_TOKEN>`
- **Response**: List of available specs (`variants`, `acceleratorTypes`, eligibility status).

### 2.2 List Existing Runtimes
- **URL**: `GET https://colaboratory.googleapis.com/v1beta/runtimes`
- **Headers**:
  `Authorization: Bearer <ACCESS_TOKEN>`

### 2.3 Create Runtime
- **URL**: `POST https://colaboratory.googleapis.com/v1beta/runtimes`
- **Headers**:
  `Authorization: Bearer <ACCESS_TOKEN>`
  `Content-Type: application/json`
- **Body**:
  ```json
  {
    "runtimeSpec": {
      "variant": "VARIANT_GPU",
      "accelerator": "T4"
    }
  }
  ```
- **Returns**: A Long Running Operation (LRO) object with `name`.

### 2.4 Poll Long Running Operation
- **URL**: `GET https://colaboratory.googleapis.com/v1beta/{operation_name}`
- **Headers**:
  `Authorization: Bearer <ACCESS_TOKEN>`
- **Returns**: Operation status (`done: boolean`, `response` or `error`).

### 2.5 Get Runtime & Connection Information
- **URL**: `GET https://colaboratory.googleapis.com/v1beta/{runtime_name}`
- **Headers**:
  `Authorization: Bearer <ACCESS_TOKEN>`
- **Returns**: Runtime info including `connectionInfo`:
  - `url`: Direct Jupyter proxy endpoint
  - `token`: Bearer/runtime authentication token

### 2.6 Delete Runtime
- **URL**: `DELETE https://colaboratory.googleapis.com/v1beta/{runtime_name}`
- **Headers**:
  `Authorization: Bearer <ACCESS_TOKEN>`

## 3. Jupyter Protocol Communication
Once `connectionInfo` is obtained:
- Endpoint: `connectionInfo.url`
- Header: `X-Colab-Runtime-Proxy-Token: <token>`
- Protocol:
  1. POST `/api/kernels` to create a Python 3 kernel.
  2. Connect to `ws://.../api/kernels/<kernel_id>/channels` via WebSocket.
  3. Send `execute_request` message and listen for `stream` (stdout/stderr) and `execute_result`.
