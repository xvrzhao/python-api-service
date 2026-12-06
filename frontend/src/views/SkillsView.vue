<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { useRoute } from "vue-router";
import AppHeader from "../components/AppHeader.vue";
import {
  createSkill,
  deleteSkill,
  getSkill,
  listSkills,
  updateSkill,
  type SkillDetail,
  type SkillInput,
  type SkillSummary,
} from "../api/skills";

const MAX_SKILLS = 50;
const NAME_MAX = 64;
const DESCRIPTION_MAX = 300;
const CONTENT_MAX = 20_000;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

type Mode = "empty" | "view" | "create" | "edit";

const route = useRoute();

const skills = ref<SkillSummary[]>([]);
const selectedId = ref<number | null>(null);
const detail = ref<SkillDetail | null>(null);
const mode = ref<Mode>("empty");
const search = ref("");

const listLoading = ref(false);
const detailLoading = ref(false);
const saving = ref(false);
const deleting = ref(false);
const error = ref("");
const notice = ref("");

const form = reactive<SkillInput>({ name: "", description: "", content: "" });
const fieldErrors = reactive({ name: "", description: "", content: "" });
const preview = ref(false);

const filteredSkills = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return skills.value;
  return skills.value.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q),
  );
});

const isDirty = computed(() => {
  if (mode.value === "create") {
    return Boolean(form.name || form.description || form.content);
  }
  if (mode.value === "edit" && detail.value) {
    return (
      form.name !== detail.value.name ||
      form.description !== detail.value.description ||
      form.content !== detail.value.content
    );
  }
  return false;
});

const formTitle = computed(() =>
  mode.value === "create" ? "新建技能" : "编辑技能",
);
const canCreate = computed(() => skills.value.length < MAX_SKILLS);
const previewHtml = computed(
  () => renderMarkdown(form.content) || '<p class="muted">还没有内容。</p>',
);

function clearMessages() {
  error.value = "";
  notice.value = "";
}

function setError(e: unknown) {
  error.value = e instanceof Error ? e.message : String(e);
  notice.value = "";
}

function setNotice(message: string) {
  notice.value = message;
  error.value = "";
}

function clearFieldErrors() {
  fieldErrors.name = "";
  fieldErrors.description = "";
  fieldErrors.content = "";
}

function resetForm(value?: SkillDetail | null) {
  form.name = value?.name ?? "";
  form.description = value?.description ?? "";
  form.content = value?.content ?? "";
  preview.value = false;
  clearFieldErrors();
}

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function renderMarkdown(text: string): string {
  if (!text.trim()) return "";
  const html = marked.parse(text, { async: false }) as string;
  // 技能内容由用户输入，渲染前必须清洗 HTML，防止 XSS。
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

function confirmDiscard(): boolean {
  if (!isDirty.value) return true;
  return window.confirm("当前有未保存的修改，确定放弃吗？");
}

async function loadList() {
  listLoading.value = true;
  try {
    skills.value = await listSkills();
  } catch (e) {
    setError(e);
  } finally {
    listLoading.value = false;
  }
}

async function selectSkill(id: number) {
  if (selectedId.value === id && mode.value === "view") return;
  if (!confirmDiscard()) return;

  clearMessages();
  selectedId.value = id;
  detail.value = null;
  mode.value = "view";
  detailLoading.value = true;
  try {
    const loaded = await getSkill(id);
    if (selectedId.value !== id) return;
    detail.value = loaded;
    resetForm(loaded);
  } catch (e) {
    setError(e);
    selectedId.value = null;
    mode.value = "empty";
  } finally {
    detailLoading.value = false;
  }
}

function startCreate() {
  if (!canCreate.value) {
    setError(`最多只能创建 ${MAX_SKILLS} 个技能。`);
    return;
  }
  if (!confirmDiscard()) return;

  clearMessages();
  selectedId.value = null;
  detail.value = null;
  mode.value = "create";
  resetForm(null);
}

function startEdit() {
  if (!detail.value) return;
  clearMessages();
  resetForm(detail.value);
  mode.value = "edit";
}

function cancelEdit() {
  if (!confirmDiscard()) return;
  clearMessages();
  resetForm(detail.value);
  mode.value = detail.value ? "view" : "empty";
}

function normalizeName() {
  form.name = form.name.trim().toLowerCase();
  if (form.name && !NAME_RE.test(form.name)) {
    fieldErrors.name =
      "只能使用小写字母、数字和连字符，并以字母或数字开头（1-64 字符）";
  } else {
    fieldErrors.name = "";
  }
}

function validateForm(): boolean {
  form.name = form.name.trim().toLowerCase();
  form.description = form.description.trim();

  fieldErrors.name = "";
  fieldErrors.description = "";
  fieldErrors.content = "";

  if (!form.name) {
    fieldErrors.name = "请填写技能名称";
  } else if (!NAME_RE.test(form.name)) {
    fieldErrors.name =
      "只能使用小写字母、数字和连字符，并以字母或数字开头（1-64 字符）";
  }

  if (!form.description) {
    fieldErrors.description = "请填写技能描述";
  } else if (form.description.length > DESCRIPTION_MAX) {
    fieldErrors.description = `描述不能超过 ${DESCRIPTION_MAX} 个字符`;
  }

  if (!form.content.trim()) {
    fieldErrors.content = "请填写技能内容";
  } else if (form.content.length > CONTENT_MAX) {
    fieldErrors.content = `内容不能超过 ${CONTENT_MAX} 个字符`;
  }

  return !fieldErrors.name && !fieldErrors.description && !fieldErrors.content;
}

async function save() {
  if (saving.value || !validateForm()) return;

  clearMessages();
  saving.value = true;
  const payload: SkillInput = {
    name: form.name,
    description: form.description,
    content: form.content,
  };

  try {
    let saved: SkillDetail;
    if (mode.value === "create") {
      saved = await createSkill(payload);
      setNotice(`技能「${saved.name}」已创建。`);
    } else if (mode.value === "edit" && selectedId.value !== null) {
      saved = await updateSkill(selectedId.value, payload);
      setNotice(`技能「${saved.name}」已保存。`);
    } else {
      return;
    }

    await loadList();
    selectedId.value = saved.id;
    detail.value = saved;
    mode.value = "view";
    resetForm(saved);
  } catch (e) {
    setError(e);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!detail.value || deleting.value) return;

  const name = detail.value.name;
  if (!window.confirm(`确定删除技能「${name}」吗？此操作不可撤销。`)) return;

  clearMessages();
  deleting.value = true;
  try {
    await deleteSkill(detail.value.id);
    selectedId.value = null;
    detail.value = null;
    mode.value = "empty";
    resetForm(null);
    setNotice(`技能「${name}」已删除。`);
    await loadList();
  } catch (e) {
    setError(e);
  } finally {
    deleting.value = false;
  }
}

function handleContentTab(e: KeyboardEvent) {
  if (e.key !== "Tab" || e.shiftKey) return;
  e.preventDefault();
  const el = e.target as HTMLTextAreaElement;
  const start = el.selectionStart;
  const end = el.selectionEnd;
  form.content = `${form.content.slice(0, start)}  ${form.content.slice(end)}`;
  requestAnimationFrame(() => {
    el.selectionStart = el.selectionEnd = start + 2;
  });
}

onMounted(async () => {
  await loadList();

  const raw = route.query.id;
  const id = typeof raw === "string" ? Number(raw) : NaN;
  if (Number.isInteger(id) && id > 0 && skills.value.some((s) => s.id === id)) {
    await selectSkill(id);
  }
});
</script>

<template>
  <div class="skills-page">
    <AppHeader />

    <main class="skills-main">
      <aside class="sidebar">
        <div class="sidebar__head">
          <div>
            <h1>技能库</h1>
            <p class="muted">{{ skills.length }} / {{ MAX_SKILLS }} 个技能</p>
          </div>
          <button
            class="btn btn--primary btn--small"
            :disabled="!canCreate"
            @click="startCreate"
          >
            + 新建
          </button>
        </div>

        <input
          v-model="search"
          class="search"
          type="search"
          placeholder="搜索名称或描述…"
          aria-label="搜索技能"
        />

        <div v-if="listLoading" class="state">正在加载技能…</div>
        <div v-else-if="!filteredSkills.length" class="state state--sidebar">
          <template v-if="!skills.length">
            <p>还没有技能。</p>
            <p>创建一个，让 Agent 学会你的工作方式。</p>
          </template>
          <p v-else>没有匹配的技能。</p>
        </div>
        <ul v-else class="skill-list">
          <li v-for="s in filteredSkills" :key="s.id">
            <button
              class="skill-item"
              :class="{
                'skill-item--active':
                  selectedId === s.id && (mode === 'view' || mode === 'edit'),
              }"
              @click="selectSkill(s.id)"
            >
              <span class="skill-item__name">{{ s.name }}</span>
              <span class="skill-item__desc">{{ s.description }}</span>
              <span class="skill-item__date">
                更新于 {{ formatDate(s.updated_at) }}
              </span>
            </button>
          </li>
        </ul>

        <p v-if="!canCreate" class="limit">
          已达到 {{ MAX_SKILLS }} 个技能上限，删除后才能继续创建。
        </p>
      </aside>

      <section class="panel">
        <div v-if="error" class="banner banner--error">{{ error }}</div>
        <div v-if="notice" class="banner banner--success">{{ notice }}</div>

        <div v-if="mode === 'empty'" class="empty">
          <div class="empty__icon">🧠</div>
          <h2>把你的经验变成 Agent 的技能</h2>
          <p>
            技能由名称、描述和 Markdown 内容组成。Agent 先看到名称和描述，
            需要时再通过 <code>load_skill</code> 加载完整内容。
          </p>
          <button
            class="btn btn--primary"
            :disabled="!canCreate"
            @click="startCreate"
          >
            创建第一个技能
          </button>
        </div>

        <div v-else-if="detailLoading" class="state state--large">
          正在加载技能…
        </div>

        <article v-else-if="mode === 'view' && detail" class="detail">
          <div class="detail__head">
            <div>
              <div class="detail__eyebrow">技能详情</div>
              <h2 class="detail__name">{{ detail.name }}</h2>
              <p class="detail__desc">{{ detail.description }}</p>
            </div>
            <div class="detail__actions">
              <button class="btn" @click="startEdit">编辑</button>
              <button
                class="btn btn--danger"
                :disabled="deleting"
                @click="remove"
              >
                {{ deleting ? "删除中…" : "删除" }}
              </button>
            </div>
          </div>

          <dl class="meta">
            <div>
              <dt>创建时间</dt>
              <dd>{{ formatDate(detail.created_at) }}</dd>
            </div>
            <div>
              <dt>更新时间</dt>
              <dd>{{ formatDate(detail.updated_at) }}</dd>
            </div>
          </dl>

          <div class="content-head">
            <span>Markdown 内容</span>
            <span class="muted">{{ detail.content.length }} 字符</span>
          </div>
          <div class="markdown" v-html="renderMarkdown(detail.content)"></div>
        </article>

        <form v-else class="editor" @submit.prevent="save">
          <div class="editor__head">
            <h2>{{ formTitle }}</h2>
            <span class="muted">保存后，下一轮对话即可使用</span>
          </div>

          <label class="field">
            <span class="field__label">名称 <em>必填</em></span>
            <input
              v-model="form.name"
              class="input input--mono"
              :class="{ 'input--error': fieldErrors.name }"
              :maxlength="NAME_MAX"
              placeholder="code-review"
              @blur="normalizeName"
            />
            <span
              class="field__hint"
              :class="{ 'field__hint--error': fieldErrors.name }"
            >
              {{
                fieldErrors.name ||
                "小写字母、数字、连字符，例如 code-review。保存时会自动转小写。"
              }}
            </span>
            <span class="field__count">{{ form.name.length }} / {{ NAME_MAX }}</span>
          </label>

          <label class="field">
            <span class="field__label">描述 <em>必填</em></span>
            <textarea
              v-model="form.description"
              class="textarea textarea--desc"
              :class="{ 'input--error': fieldErrors.description }"
              :maxlength="DESCRIPTION_MAX"
              rows="3"
              placeholder="告诉 Agent 什么时候该用这个技能，例如：当用户要求做代码审查时使用。"
            ></textarea>
            <span
              class="field__hint"
              :class="{ 'field__hint--error': fieldErrors.description }"
            >
              {{
                fieldErrors.description ||
                "这段描述会进入系统提示词，是 Agent 发现技能的依据。"
              }}
            </span>
            <span class="field__count">
              {{ form.description.length }} / {{ DESCRIPTION_MAX }}
            </span>
          </label>

          <div class="field">
            <div class="editor__toolbar">
              <span class="field__label">内容（Markdown） <em>必填</em></span>
              <button
                type="button"
                class="link-btn"
                @click="preview = !preview"
              >
                {{ preview ? "继续编辑" : "预览" }}
              </button>
            </div>
            <textarea
              v-if="!preview"
              v-model="form.content"
              class="textarea"
              :class="{ 'input--error': fieldErrors.content }"
              rows="18"
              placeholder="# 技能说明&#10;&#10;写下具体的步骤、规范和示例…"
              @keydown="handleContentTab"
            ></textarea>
            <div v-else class="markdown markdown--preview" v-html="previewHtml"></div>
            <span
              class="field__hint"
              :class="{ 'field__hint--error': fieldErrors.content }"
            >
              {{
                fieldErrors.content ||
                "完整内容不会进入系统提示词，只有 Agent 调用 load_skill 时才会加载。"
              }}
            </span>
            <span class="field__count">
              {{ form.content.length }} / {{ CONTENT_MAX }}
            </span>
          </div>

          <div class="editor__actions">
            <button type="button" class="btn" :disabled="saving" @click="cancelEdit">
              取消
            </button>
            <button type="submit" class="btn btn--primary" :disabled="saving">
              {{ saving ? "保存中…" : "保存技能" }}
            </button>
          </div>
        </form>
      </section>
    </main>
  </div>
</template>

<style scoped>
.skills-page {
  min-height: 100vh;
  background: #f4f6fb;
  color: #172033;
  font-family: -apple-system, "Segoe UI", sans-serif;
}

/* ---- 主体布局 ---- */
.skills-main {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 18px;
  width: min(1120px, calc(100% - 32px));
  margin: 22px auto;
  align-items: start;
}

/* ---- 左侧列表 ---- */
.sidebar {
  background: #fff;
  border: 1px solid #e3e8f2;
  border-radius: 14px;
  padding: 16px;
  box-shadow: 0 1px 2px rgba(20, 30, 60, 0.04);
  position: sticky;
  top: 18px;
}
.sidebar__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}
.sidebar h1 { margin: 0; font-size: 1.15rem; letter-spacing: -0.01em; }
.muted { color: #8a94a8; font-size: 0.78rem; }
.sidebar .muted { margin: 3px 0 0; }

.search {
  width: 100%;
  box-sizing: border-box;
  padding: 0.55rem 0.7rem;
  border: 1px solid #dbe2ef;
  border-radius: 8px;
  font-size: 0.86rem;
  background: #f8faff;
  margin-bottom: 12px;
}
.search:focus { outline: 2px solid #2563eb; outline-offset: 0; background: #fff; }

.skill-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: calc(100vh - 230px);
  overflow-y: auto;
}
.skill-item {
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  padding: 10px 11px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: background 0.15s, border-color 0.15s;
}
.skill-item:hover { background: #f5f8ff; }
.skill-item--active {
  background: #eff5ff;
  border-color: #bfd3ff;
}
.skill-item__name {
  font-family: "SF Mono", "Fira Code", monospace;
  font-size: 0.86rem;
  font-weight: 700;
  color: #1d4ed8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.skill-item__desc {
  color: #5b657a;
  font-size: 0.8rem;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.skill-item__date { color: #a0a8b8; font-size: 0.7rem; }
.limit { color: #b45309; font-size: 0.76rem; margin: 12px 0 0; }

/* ---- 右侧面板 ---- */
.panel {
  background: #fff;
  border: 1px solid #e3e8f2;
  border-radius: 14px;
  padding: 24px;
  min-height: 560px;
  box-shadow: 0 1px 2px rgba(20, 30, 60, 0.04);
}

.banner {
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 0.84rem;
  margin-bottom: 14px;
  line-height: 1.5;
}
.banner--error { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; }
.banner--success { background: #f0fdf4; border: 1px solid #bbf7d0; color: #15803d; }

.state { color: #8a94a8; font-size: 0.85rem; padding: 12px 4px; }
.state--sidebar { line-height: 1.6; }
.state--sidebar p { margin: 0 0 4px; }
.state--large { padding: 80px 0; text-align: center; }

.empty {
  min-height: 510px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
}
.empty__icon {
  width: 64px; height: 64px;
  display: grid; place-items: center;
  border-radius: 18px;
  background: #f0f5ff;
  font-size: 30px;
  margin-bottom: 16px;
}
.empty h2 { margin: 0 0 8px; font-size: 1.2rem; }
.empty p {
  max-width: 440px;
  color: #66708a;
  font-size: 0.88rem;
  line-height: 1.7;
  margin: 0 0 20px;
}
.empty code, .detail code {
  background: #eef2fa;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 0.82em;
}

/* ---- 详情 ---- */
.detail__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}
.detail__eyebrow {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #8a94a8;
  text-transform: uppercase;
}
.detail__name {
  margin: 4px 0 6px;
  font-family: "SF Mono", "Fira Code", monospace;
  font-size: 1.35rem;
  color: #172033;
  word-break: break-word;
}
.detail__desc { margin: 0; color: #5b657a; font-size: 0.9rem; line-height: 1.6; }
.detail__actions { display: flex; gap: 8px; flex-shrink: 0; }

.meta {
  display: flex;
  gap: 28px;
  margin: 20px 0;
  padding: 14px 16px;
  background: #f8faff;
  border: 1px solid #e8edf7;
  border-radius: 10px;
}
.meta div { display: flex; flex-direction: column; gap: 3px; }
.meta dt { color: #8a94a8; font-size: 0.7rem; }
.meta dd { margin: 0; font-size: 0.8rem; color: #3f4a60; }

.content-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid #edf0f7;
  font-size: 0.8rem;
  font-weight: 700;
  color: #3f4a60;
}

/* ---- Markdown ---- */
.markdown {
  margin-top: 14px;
  line-height: 1.7;
  font-size: 0.9rem;
  color: #2b3448;
  overflow-wrap: anywhere;
}
.markdown :deep(h1),
.markdown :deep(h2),
.markdown :deep(h3) {
  line-height: 1.35;
  margin: 1.1em 0 0.45em;
}
.markdown :deep(h1) { font-size: 1.3rem; }
.markdown :deep(h2) { font-size: 1.12rem; }
.markdown :deep(h3) { font-size: 1rem; }
.markdown :deep(p) { margin: 0 0 0.7em; }
.markdown :deep(ul), .markdown :deep(ol) { padding-left: 1.4em; margin: 0.4em 0 0.8em; }
.markdown :deep(pre) {
  background: #f4f6fb;
  border: 1px solid #e3e8f2;
  border-radius: 8px;
  padding: 10px 12px;
  overflow-x: auto;
  font-size: 0.8rem;
}
.markdown :deep(code) {
  background: #eef2fa;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 0.82em;
}
.markdown :deep(pre code) { background: none; padding: 0; }
.markdown :deep(blockquote) {
  margin: 0.6em 0;
  padding-left: 12px;
  border-left: 3px solid #c7d4ef;
  color: #5b657a;
}
.markdown :deep(.muted) { color: #8a94a8; }
.markdown--preview {
  min-height: 380px;
  border: 1px solid #dbe2ef;
  border-radius: 10px;
  padding: 14px 16px;
  background: #fff;
}

/* ---- 表单 ---- */
.editor { display: flex; flex-direction: column; gap: 18px; }
.editor__head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.editor__head h2 { margin: 0; font-size: 1.2rem; }
.field { display: flex; flex-direction: column; position: relative; gap: 6px; }
.field__label { font-size: 0.8rem; font-weight: 700; color: #3f4a60; }
.field__label em {
  font-style: normal;
  color: #e94560;
  font-size: 0.68rem;
  font-weight: 600;
  margin-left: 2px;
}
.input, .textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #dbe2ef;
  border-radius: 9px;
  background: #fbfcff;
  color: #172033;
  font-size: 0.88rem;
  padding: 0.65rem 0.75rem;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.input:focus, .textarea:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.13);
  background: #fff;
}
.input--mono { font-family: "SF Mono", "Fira Code", monospace; }
.textarea {
  resize: vertical;
  min-height: 320px;
  line-height: 1.6;
  font-family: "SF Mono", "Fira Code", monospace;
  font-size: 0.82rem;
}
.textarea--desc {
  min-height: 74px;
  font-family: inherit;
  font-size: 0.88rem;
}
.input--error { border-color: #ef4444; background: #fffafa; }
.field__hint {
  color: #8a94a8;
  font-size: 0.74rem;
  line-height: 1.45;
  padding-right: 64px;
}
.field__hint--error { color: #dc2626; }
.field__count {
  position: absolute;
  right: 2px;
  bottom: 0;
  color: #a0a8b8;
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
}
.editor__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.link-btn {
  border: none;
  background: none;
  color: #2563eb;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}
.link-btn:hover { text-decoration: underline; }
.editor__actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 4px;
}

/* ---- 按钮 ---- */
.btn {
  border: 1px solid #d5deee;
  background: #fff;
  color: #33415c;
  border-radius: 8px;
  padding: 0.55rem 1rem;
  font-size: 0.84rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, transform 0.1s;
}
.btn:hover:not(:disabled) { background: #f5f8ff; border-color: #b9c9e6; }
.btn:active:not(:disabled) { transform: translateY(1px); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn--primary { background: #2563eb; border-color: #2563eb; color: #fff; }
.btn--primary:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; }
.btn--danger { color: #dc2626; border-color: #f3c1c1; }
.btn--danger:hover:not(:disabled) { background: #fef2f2; border-color: #ef4444; }
.btn--small { padding: 0.42rem 0.7rem; font-size: 0.78rem; }

/* ---- 响应式 ---- */
@media (max-width: 860px) {
  .skills-main {
    grid-template-columns: 1fr;
    width: min(760px, calc(100% - 24px));
    margin: 14px auto;
  }
  .sidebar { position: static; }
  .skill-list { max-height: 260px; }
  .panel { min-height: 420px; padding: 18px; }
  .empty { min-height: 360px; }
  .detail__head { flex-direction: column; }
  .detail__actions { align-self: flex-end; }
}
@media (max-width: 640px) {
  .meta { flex-direction: column; gap: 10px; }
}
</style>
