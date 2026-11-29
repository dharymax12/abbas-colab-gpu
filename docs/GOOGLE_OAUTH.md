# Google Cloud OAuth 2.0 Setup Guide — Abbas Colab GPU

Follow these instructions to configure the Google Cloud Console credentials for Abbas Colab GPU.

## Step 1: Create or Select a Google Cloud Project
1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new project (e.g., `abbas-colab-gpu-dev`) or choose an existing project.

## Step 2: Enable the Colaboratory API
1. Navigate to **APIs & Services** > **Library**.
2. Search for **Google Colaboratory API** (`colaboratory.googleapis.com`).
3. Click **Enable**.

## Step 3: Configure the OAuth Consent Screen
1. Navigate to **APIs & Services** > **OAuth consent screen**.
2. Select User Type: **External** (for testing with your developer Google account) or **Internal** (if in Google Workspace).
3. Fill in:
   - App Name: `Abbas Colab GPU`
   - User support email: your email
   - Developer contact information: your email
4. Scopes:
   - Click **Add or Remove Scopes**.
   - Manually enter or select:
     `https://www.googleapis.com/auth/colaboratory`
     `openid`
     `https://www.googleapis.com/auth/userinfo.email`
     `https://www.googleapis.com/auth/userinfo.profile`
5. Test Users (if External and in "Testing" publishing status):
   - Add your Google account email as an authorized test user.

## Step 4: Create OAuth 2.0 Client Credentials
1. Navigate to **APIs & Services** > **Credentials**.
2. Click **Create Credentials** > **OAuth client ID**.
3. Application Type: **Web application**.
4. Name: `Abbas Colab GPU Local Web Client`.
5. Authorized JavaScript origins:
   - `http://localhost:5173`
   - `http://localhost:4000`
6. Authorized redirect URIs:
   - `http://localhost:4000/api/auth/google/callback`
7. Click **Create** and download/copy the Client ID and Client Secret.

## Step 5: Configure `.env`
Create a `.env` file in the root of `abbas-colab-gpu/` (copied from `.env.example`):
```env
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback
PORT=4000
WEB_ORIGIN=http://localhost:5173
SESSION_SECRET=a_very_secure_random_string_of_at_least_32_characters
ENCRYPTION_KEY=64_character_hex_string_representing_32_bytes_random
```
