# Architecture Document — Abbas Colab GPU

## 1. Architecture Overview
```
+--------------------------------------------------------------+
|                     React Frontend (RTL)                    |
|      Arabic UI | OAuth Actions | Specs View | Terminal       |
+------------------------------+-------------------------------+
                               | HTTP (Cookie Session / REST)
                               v
+--------------------------------------------------------------+
|                   Backend API (Express / TS)                 |
|  - Auth Controller (OAuth 2.0 + PKCE, Token Refresh)        |
|  - Token Vault (AES-256-GCM Encryption)                     |
|  - Colab API Client (REST v1beta, LRO Poller)               |
|  - Jupyter Gateway (WebSocket Client & Kernel Runner)        |
+--------------+-------------------------------+---------------+
               | Google OAuth 2.0              | Colab REST / Jupyter WS
               v                               v
+------------------------------+ +-----------------------------+
|    Google Identity Service   | |   Google Colab v1beta API   |
|   (OAuth Authorization &     | |  - runtimespecs             |
|    Token Refresh Endpoint)   | |  - runtimes & operations    |
|                              | |  - Jupyter Runtime Proxy    |
+------------------------------+ +-----------------------------+
```

## 2. Component Responsibilities
- **`apps/web`**: Provides the Arabic user interface, initiates OAuth flows, displays real-time GPU eligibility, provides interactive controls for runtime creation/testing, and streams outputs.
- **`services/api`**:
  - Handles the Google OAuth2 flow, exchanging authorization codes for tokens with PKCE.
  - Safely stores and refreshes access tokens using AES-256-GCM.
  - Directly queries `https://colaboratory.googleapis.com/v1beta/runtimespecs`.
  - Dispatches runtime creation and polls Google Cloud long-running operations.
  - Proxies Jupyter kernel execution commands to the runtime proxy endpoint using `X-Colab-Runtime-Proxy-Token`.
- **`packages/shared`**: Houses TypeScript definitions for Colab specifications, runtimes, status states, and API responses.
- **`apps/mobile`**: Placeholder for mobile client implementation (Phase 2).
