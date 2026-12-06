<script setup lang="ts">
import { onMounted } from "vue";
import { useAuth } from "../composables/useAuth";

const { user, isAuthenticated, fetchMe, logout } = useAuth();

onMounted(() => {
  // 直接刷新 /skills 或从登录页跳转时，都确保头部能拿到用户名。
  if (isAuthenticated() && !user.value) {
    fetchMe().catch(() => {
      // 401 已由 authFetch 处理；其他错误不阻塞页面。
    });
  }
});
</script>

<template>
  <header class="app-header">
    <div class="brand">
      <span class="brand__mark">A</span>
      <span class="brand__name">Agent</span>
    </div>
    <nav class="nav">
      <router-link to="/chat" class="nav__link">对话</router-link>
      <router-link to="/skills" class="nav__link">技能库</router-link>
    </nav>
    <div class="user-area">
      <span v-if="user" class="user-info">{{ user.username }}</span>
      <button class="logout-btn" @click="logout">Logout</button>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: flex;
  align-items: center;
  gap: 1.25rem;
  padding: 0.5rem 1rem;
  background: #16213e;
  border-bottom: 1px solid #0f3460;
  flex-shrink: 0;
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.brand__mark {
  display: grid;
  place-items: center;
  width: 1.6rem;
  height: 1.6rem;
  border-radius: 0.45rem;
  background: #e94560;
  color: #fff;
  font-size: 0.8rem;
  font-weight: 800;
}
.brand__name {
  color: #f5f7ff;
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.nav {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.nav__link {
  padding: 0.35rem 0.75rem;
  border-radius: 6px;
  color: #a9b4d0;
  font-size: 0.85rem;
  text-decoration: none;
  transition: color 0.15s, background 0.15s;
}
.nav__link:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}
.nav__link.router-link-active {
  color: #fff;
  background: rgba(233, 69, 96, 0.18);
}
.user-area {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-left: auto;
}
.user-info {
  color: #e0e0e0;
  font-size: 0.9rem;
}
.logout-btn {
  padding: 0.375rem 1rem;
  border: 1px solid #e94560;
  border-radius: 4px;
  background: transparent;
  color: #e94560;
  cursor: pointer;
  font-size: 0.85rem;
}
.logout-btn:hover {
  background: #e94560;
  color: #fff;
}

@media (max-width: 640px) {
  .app-header {
    gap: 0.5rem;
    padding: 0.5rem 0.65rem;
  }
  .brand__name,
  .user-info {
    display: none;
  }
}
</style>
