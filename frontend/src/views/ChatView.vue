<script setup lang="ts">
import AppHeader from "../components/AppHeader.vue";
import ChatPanel from "../components/ChatPanel.vue";
</script>

<template>
  <div class="chat-view">
    <AppHeader />
    <ChatPanel />
  </div>
</template>

<style scoped>
.chat-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
}
</style>
