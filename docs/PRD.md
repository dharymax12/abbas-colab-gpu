# Product Requirements Document (PRD) — Abbas Colab GPU

## 1. Project Overview
**Abbas Colab GPU** is a dedicated developer platform bridging a modern Arabic web interface with Google Cloud's official **Colaboratory REST API v1beta**. It automates T4 GPU runtime verification, life-cycle provisioning, and execution of real Python/CUDA workloads via Jupyter-compatible WebSocket channels.

## 2. Goals & Objectives
- Establish an authenticated and compliant developer connection to Google Colab API using OAuth 2.0 with PKCE.
- Accurately query and display Google-returned runtime specifications (`runtimespecs`).
- Detect NVIDIA Tesla T4 GPU eligibility (`variant: VARIANT_GPU`, `accelerator: T4`, `eligible: true`).
- Provision, monitor (LRO polling), and bind to a real Google Colab runtime for authorized developer accounts.
- Connect to the provisioned runtime using Jupyter REST & WebSocket channels without exposing sensitive proxy tokens to the browser.
- Run real CUDA validation scripts and capture live stdout/stderr/results.
- Provide a clean, modern, dark Arabic RTL user interface.

## 3. Strict Compliance & Legal Requirements
- **Single-User Developer POC**: This project is strictly engineered for personal developer use and evaluation under authorized Google account credentials.
- **No Resale or Public Proxying**: It is not a multi-tenant public GPU resale, rental, or unauthenticated proxy service.
- **Respect Quotas**: Adheres to Google Colab usage boundaries, quota throttles, and runtime lifetimes.
- **No Simulation**: All specifications, operations, and executions represent genuine Google Cloud Colab REST calls.

## 4. Architecture & Key Features
- **Frontend**: React + TypeScript + Vite with RTL Arabic layout and responsive dark dashboard.
- **Backend API**: Node.js + TypeScript + Express with AES-256-GCM token storage and robust Jupyter protocol proxies.
- **Shared Types**: Standardized types across frontend and backend in `packages/shared`.
- **Security**: Strict CSRF protection, secure HTTP-only cookies, no secret leakage to client.
