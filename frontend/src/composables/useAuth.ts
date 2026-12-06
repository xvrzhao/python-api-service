import { ref, readonly } from "vue";
import { useRouter } from "vue-router";
import { authFetch, getApiBase, readErrorMessage } from "./apiClient";

export interface User {
  id: number;
  username: string;
  email: string;
  created_at: string;
}

// ---- module-level reactive state (shared across all useAuth() callers) ----

const accessToken = ref<string | null>(localStorage.getItem("access_token"));
const user = ref<User | null>(null);

export function useAuth() {
  const isAuthenticated = () => !!localStorage.getItem("access_token");
  const router = useRouter();

  function persistToken(token: string) {
    accessToken.value = token;
    localStorage.setItem("access_token", token);
  }

  function clearAuth() {
    accessToken.value = null;
    user.value = null;
    localStorage.removeItem("access_token");
  }

  async function login(identifier: string, password: string) {
    const resp = await fetch(`${getApiBase()}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    });
    if (!resp.ok) {
      throw new Error((await readErrorMessage(resp)) || "Login failed");
    }
    const data = await resp.json();
    persistToken(data.access_token);
    router.push({ name: "Chat" });
  }

  async function register(username: string, email: string, password: string) {
    const resp = await fetch(`${getApiBase()}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, password }),
    });
    if (!resp.ok) {
      throw new Error((await readErrorMessage(resp)) || "Registration failed");
    }
    const data = await resp.json();
    persistToken(data.access_token);
    router.push({ name: "Chat" });
  }

  async function fetchMe(): Promise<User> {
    const resp = await authFetch(`${getApiBase()}/api/auth/me`);
    if (!resp.ok) {
      throw new Error(await readErrorMessage(resp));
    }
    const u = (await resp.json()) as User;
    user.value = u;
    return u;
  }

  function logout() {
    clearAuth();
    router.push({ name: "Login" });
  }

  return {
    accessToken: readonly(accessToken),
    user: readonly(user),
    isAuthenticated,
    login,
    register,
    fetchMe,
    logout,
  };
}
