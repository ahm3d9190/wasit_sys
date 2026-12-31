import { apiRequest } from "./api.ts";

export const DEFAULT_DRIVE_EMAIL = "wasitaltaoun@gmail.com";
const DRIVE_FOLDER_NAME = "WASIT Candidate CVs";

export class GoogleDriveNotConfiguredError extends Error {
  missingKeys: string[];
  constructor(message: string, missingKeys: string[]) {
    super(message);
    this.name = "GoogleDriveNotConfiguredError";
    this.missingKeys = missingKeys;
  }
}

// Strictly in-memory OAuth access token cache (NEVER persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedAccountEmail: string | null = null;
let cachedFolderId: string | null = null;

type DriveAuthListener = (state: { connected: boolean; email: string | null }) => void;
const listeners = new Set<DriveAuthListener>();

function emitState() {
  const snapshot = getGoogleDriveConnectionState();
  listeners.forEach((fn) => fn(snapshot));
}

export function subscribeGoogleDriveState(listener: DriveAuthListener): () => void {
  listeners.add(listener);
  listener(getGoogleDriveConnectionState());
  return () => {
    listeners.delete(listener);
  };
}

export function getGoogleDriveConnectionState(): { connected: boolean; email: string | null } {
  return {
    connected: Boolean(cachedAccessToken),
    email: cachedAccountEmail,
  };
}

export async function hydrateGoogleDriveStatus(): Promise<{ connected: boolean; email: string | null }> {
  try {
    const res = await apiRequest<{
      connected: boolean;
      email: string | null;
      accessToken: string | null;
    }>("/integrations/google-drive/status", { skipOfflineCache: true });

    if (res.connected && res.accessToken) {
      cachedAccessToken = res.accessToken;
      cachedAccountEmail = res.email || DEFAULT_DRIVE_EMAIL;
      emitState();
    } else {
      cachedAccessToken = null;
      cachedAccountEmail = null;
      emitState();
    }
    return getGoogleDriveConnectionState();
  } catch {
    return getGoogleDriveConnectionState();
  }
}

export async function signInGoogleDrive(loginHintEmail: string = DEFAULT_DRIVE_EMAIL): Promise<{
  accessToken: string;
  email: string;
}> {
  const hint = (loginHintEmail || DEFAULT_DRIVE_EMAIL).trim();
  const res = await apiRequest<{
    configured: boolean;
    authUrl?: string;
    redirectUri?: string;
    missingKeys?: string[];
    messageAr?: string;
  }>(`/integrations/google-drive/auth?login_hint=${encodeURIComponent(hint)}`, {
    skipOfflineCache: true,
  });

  if (!res.configured || !res.authUrl) {
    throw new GoogleDriveNotConfiguredError(
      res.messageAr || "مفاتيح Google Drive OAuth 2.0 غير مضبوطة على الخادم بعد.",
      res.missingKeys || ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]
    );
  }

  if (!res.authUrl.startsWith("https://accounts.google.com/o/oauth2/v2/auth")) {
    throw new Error("رابط تفويض Google Drive غير صالح.");
  }

  return new Promise((resolve, reject) => {
    const popup = window.open(
      res.authUrl,
      "wasit_google_drive_oauth",
      "width=520,height=640,menubar=no,toolbar=no,status=no"
    );
    if (!popup) {
      reject(new Error("يرجى السماح بالنوافذ المنبثقة لإتمام ربط Google Drive."));
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(closedCheck);
    };

    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const data = ev.data as {
        type?: string;
        ok?: boolean;
        accessToken?: string;
        email?: string;
        error?: string;
      } | null;
      if (!data || (data.type !== "WASIT_DRIVE_OAUTH_SUCCESS" && data.type !== "WASIT_DRIVE_OAUTH_ERROR")) {
        return;
      }
      settled = true;
      cleanup();
      if (data.ok && data.accessToken) {
        cachedAccessToken = data.accessToken;
        cachedAccountEmail = data.email || hint;
        cachedFolderId = null;
        emitState();
        resolve({ accessToken: data.accessToken, email: cachedAccountEmail });
      } else {
        reject(new Error(data.error || "تعذر إتمام ربط Google Drive."));
      }
    };

    const closedCheck = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error("تم إغلاق نافذة تفويض Google Drive قبل اكتمال الربط."));
      }
    }, 500);

    window.addEventListener("message", onMessage);
  });
}

export async function signOutGoogleDrive(): Promise<void> {
  try {
    await apiRequest("/integrations/google-drive/disconnect", { method: "POST" });
  } catch {
    // ignore network error while clearing local state
  }
  cachedAccessToken = null;
  cachedAccountEmail = null;
  cachedFolderId = null;
  emitState();
}

async function ensureDriveFolder(accessToken: string): Promise<string> {
  if (cachedFolderId) return cachedFolderId;

  const query = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (searchRes.status === 401 || searchRes.status === 403) {
    cachedAccessToken = null;
    emitState();
    throw new Error("انتهت صلاحية جلسة Google Drive، يرجى إعادة تسجيل الدخول.");
  }
  if (searchRes.ok) {
    const data = await searchRes.json();
    if (Array.isArray(data.files) && data.files.length > 0 && data.files[0].id) {
      cachedFolderId = data.files[0].id as string;
      return cachedFolderId;
    }
  }

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!createRes.ok) {
    throw new Error("تعذر إنشاء مجلد أرشفة السير الذاتية في Google Drive");
  }
  const created = await createRes.json();
  cachedFolderId = created.id as string;
  return cachedFolderId;
}

export interface DriveArchiveResult {
  driveFileId: string;
  driveWebViewLink: string;
  driveAccountEmail: string;
}

export async function archiveCvToGoogleDrive(params: {
  file: File;
  candidateName?: string;
  candidateCode?: string;
  interactiveSignIn?: boolean;
  loginHintEmail?: string;
}): Promise<DriveArchiveResult | null> {
  let token = cachedAccessToken;
  let email = cachedAccountEmail || DEFAULT_DRIVE_EMAIL;

  if (!token) {
    if (!params.interactiveSignIn) {
      return null;
    }
    const authRes = await signInGoogleDrive(params.loginHintEmail || DEFAULT_DRIVE_EMAIL);
    token = authRes.accessToken;
    email = authRes.email;
  }

  const folderId = await ensureDriveFolder(token);
  const safePrefix = [params.candidateCode, params.candidateName]
    .filter(Boolean)
    .join(" - ")
    .replace(/[\\/:*?"<>|]/g, "")
    .trim();
  const uploadName = safePrefix ? `${safePrefix} — ${params.file.name}` : params.file.name;

  const metadata = {
    name: uploadName,
    parents: [folderId],
    description: "Archived Candidate CV from WASIT AL TAOUN Recruitment ERP",
  };

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", params.file);

  const uploadRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );

  if (uploadRes.status === 401 || uploadRes.status === 403) {
    cachedAccessToken = null;
    emitState();
    throw new Error("انتهت صلاحية تفويض Google Drive، يرجى تسجيل الدخول مجدداً لإتمام الأرشفة.");
  }

  if (!uploadRes.ok) {
    throw new Error("تعذر رفع ملف السيرة الذاتية إلى Google Drive");
  }

  const uploaded = await uploadRes.json();
  const fileId = String(uploaded.id || "");
  const webViewLink =
    String(uploaded.webViewLink || "") || `https://drive.google.com/file/d/${fileId}/view`;

  return {
    driveFileId: fileId,
    driveWebViewLink: webViewLink,
    driveAccountEmail: email,
  };
}
