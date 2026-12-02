import { useAppStore } from "@/store/useAppStore";

const API_BASE = import.meta.env.VITE_API_URL || "/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = useAppStore.getState().token;
  const headers = new Headers(options.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (resp.status === 401) {
    useAppStore.getState().logout();
  }

  if (!resp.ok) {
    let message = `Request failed (${resp.status})`;
    try {
      const data = await resp.json();
      message = data.detail || data.message || message;
    } catch {
      // ignore parse failure
    }
    throw new ApiError(message, resp.status);
  }

  if (resp.status === 204) {
    return undefined as T;
  }
  return resp.json() as Promise<T>;
}

export interface StreamCallbacks {
  onSession?: (data: { stream_id: string; conversation_id: string; title: string }) => void;
  onRouting?: (data: any) => void;
  onDelta?: (delta: string) => void;
  onReplaceContent?: (content: string) => void;
  onEscalation?: (data: any) => void;
  onMetadata?: (meta: any) => void;
  onDone?: (data: any) => void;
  onSaved?: (data: any) => void;
  onError?: (err: string, code?: string) => void;
}

export async function streamChatRequest(
  body: Record<string, any>,
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const token = useAppStore.getState().token;
  const resp = await fetch(`${API_BASE}/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: "include",
    body: JSON.stringify(body),
    signal,
  });

  if (!resp.ok || !resp.body) {
    let message = `Stream failed (${resp.status})`;
    try {
      const err = await resp.json();
      message = err.detail || message;
    } catch {
      // ignore
    }
    throw new ApiError(message, resp.status);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";

    for (const frame of frames) {
      if (!frame.trim()) continue;
      let eventName = "message";
      let dataStr = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      let parsed: any;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      switch (eventName) {
        case "session":
          callbacks.onSession?.(parsed);
          break;
        case "routing":
          callbacks.onRouting?.(parsed);
          break;
        case "delta":
          callbacks.onDelta?.(parsed.delta || "");
          break;
        case "replace_content":
          callbacks.onReplaceContent?.(parsed.content || "");
          break;
        case "escalation":
          callbacks.onEscalation?.(parsed);
          break;
        case "metadata":
          callbacks.onMetadata?.(parsed);
          break;
        case "done":
          callbacks.onDone?.(parsed);
          break;
        case "saved":
          callbacks.onSaved?.(parsed);
          break;
        case "error":
          callbacks.onError?.(parsed.error || "Unknown stream error", parsed.code);
          break;
      }
    }
  }
}

