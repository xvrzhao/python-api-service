<script setup lang="ts">
import { ref } from "vue";
import { useAuth } from "../composables/useAuth";

const { register } = useAuth();

const username = ref("");
const email = ref("");
const password = ref("");
const confirmPassword = ref("");
const error = ref("");
const loading = ref(false);

async function handleSubmit() {
  error.value = "";
  if (!username.value.trim() || !email.value.trim() || !password.value) {
    error.value = "Please fill in all fields";
    return;
  }
  if (username.value.trim().length < 3) {
    error.value = "Username must be at least 3 characters";
    return;
  }
  if (password.value.length < 6) {
    error.value = "Password must be at least 6 characters";
    return;
  }
  if (password.value !== confirmPassword.value) {
    error.value = "Passwords do not match";
    return;
  }
  loading.value = true;
  try {
    await register(username.value.trim(), email.value.trim(), password.value);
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
      <h1>Register</h1>
      <form @submit.prevent="handleSubmit">
        <div class="field">
          <label for="username">Username</label>
          <input
            id="username"
            v-model="username"
            type="text"
            placeholder="Choose a username"
            autocomplete="username"
          />
        </div>
        <div class="field">
          <label for="email">Email</label>
          <input
            id="email"
            v-model="email"
            type="email"
            placeholder="Enter your email"
            autocomplete="email"
          />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password"
            v-model="password"
            type="password"
            placeholder="At least 6 characters"
            autocomplete="new-password"
          />
        </div>
        <div class="field">
          <label for="confirm">Confirm Password</label>
          <input
            id="confirm"
            v-model="confirmPassword"
            type="password"
            placeholder="Re-enter password"
            autocomplete="new-password"
          />
        </div>
        <p v-if="error" class="error">{{ error }}</p>
        <button type="submit" :disabled="loading">
          {{ loading ? "Creating account..." : "Register" }}
        </button>
      </form>
      <p class="switch">
        Already have an account? <router-link to="/login">Login</router-link>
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
