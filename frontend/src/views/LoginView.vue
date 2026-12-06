<script setup lang="ts">
import { ref } from "vue";
import { useAuth } from "../composables/useAuth";

const { login } = useAuth();

const identifier = ref("");
const password = ref("");
const error = ref("");
const loading = ref(false);

async function handleSubmit() {
  error.value = "";
  if (!identifier.value.trim() || !password.value) {
    error.value = "Please fill in all fields";
    return;
  }
  loading.value = true;
  try {
    await login(identifier.value.trim(), password.value);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="auth-container">
    <div class="auth-card">
      <h1>Login</h1>
      <form @submit.prevent="handleSubmit">
        <div class="field">
          <label for="identifier">Username or Email</label>
          <input
            id="identifier"
            v-model="identifier"
            type="text"
            placeholder="Enter username or email"
            autocomplete="username"
          />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password"
            v-model="password"
            type="password"
            placeholder="Enter password"
            autocomplete="current-password"
          />
        </div>
        <p v-if="error" class="error">{{ error }}</p>
        <button type="submit" :disabled="loading">
          {{ loading ? "Logging in..." : "Login" }}
        </button>
      </form>
      <p class="switch">
        Don't have an account? <router-link to="/register">Register</router-link>
      </p>
    </div>
  </div>
</template>

<style scoped>
.auth-container {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 100vh;
  background: #1a1a2e;
}
.auth-card {
  background: #16213e;
  padding: 2rem;
  border-radius: 12px;
  width: 100%;
  max-width: 400px;
  color: #e0e0e0;
}
.auth-card h1 {
  margin: 0 0 1.5rem;
  text-align: center;
  font-size: 1.5rem;
}
.field {
  margin-bottom: 1rem;
}
.field label {
  display: block;
  margin-bottom: 0.25rem;
  font-size: 0.875rem;
  color: #a0a0b0;
}
.field input {
  width: 100%;
  padding: 0.625rem;
  border: 1px solid #333;
  border-radius: 6px;
  background: #0f3460;
  color: #e0e0e0;
  font-size: 0.95rem;
  box-sizing: border-box;
}
.field input::placeholder {
  color: #666;
}
.error {
  color: #ff6b6b;
  font-size: 0.85rem;
  margin: 0.5rem 0;
}
button {
  width: 100%;
  padding: 0.75rem;
  border: none;
  border-radius: 6px;
  background: #e94560;
  color: #fff;
  font-size: 1rem;
  cursor: pointer;
  margin-top: 0.5rem;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.switch {
  text-align: center;
  margin-top: 1rem;
  font-size: 0.85rem;
  color: #a0a0b0;
}
.switch a {
  color: #e94560;
}
</style>
