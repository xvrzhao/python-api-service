import { apiUrl, authFetch, readErrorMessage } from "../composables/apiClient";

export interface SkillSummary {
  id: number;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface SkillDetail extends SkillSummary {
  content: string;
}

export interface SkillInput {
  name: string;
  description: string;
  content: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await authFetch(apiUrl(path), { ...init, headers });
  if (!resp.ok) {
    throw new ApiError(resp.status, await readErrorMessage(resp));
  }

  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

export function listSkills(): Promise<SkillSummary[]> {
  return request<SkillSummary[]>("/api/skills");
}

export function getSkill(id: number): Promise<SkillDetail> {
  return request<SkillDetail>(`/api/skills/${id}`);
}

export function createSkill(input: SkillInput): Promise<SkillDetail> {
  return request<SkillDetail>("/api/skills", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateSkill(
  id: number,
  input: Partial<SkillInput>,
): Promise<SkillDetail> {
  return request<SkillDetail>(`/api/skills/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteSkill(id: number): Promise<void> {
  return request<void>(`/api/skills/${id}`, { method: "DELETE" });
}
