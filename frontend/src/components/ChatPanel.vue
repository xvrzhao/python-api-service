<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  useAgentStream,
  type InterruptItem,
  type ToolApprovalItem,
  type ChoiceItem,
  type ActionRequest,
  type ReviewConfig,
  type Decision,
} from "../composables/useAgentStream";

// 每个浏览器会话固定一个 thread_id，用于后端多轮上下文记忆
const threadId = crypto.randomUUID();
const { messages, isLoading, isInterrupted, interruptData, error, submit, resume, stop } =
  useAgentStream(threadId);

const input = ref("");

// ---- 自动滚动 ----

const chatBody = ref<HTMLElement | null>(null);

function scrollToBottom() {
  nextTick(() => {
    const el = chatBody.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

// 监听最后一条消息的内容 / 推理 / 工具状态变化，触发滚动
watch(
  () => {
    const msgs = messages;
    if (msgs.length === 0) return "";
    const last = msgs[msgs.length - 1];
    return last.content + (last.reasoning ?? "") + String(last.tools?.length ?? 0);
  },
  () => scrollToBottom(),
);

// ---- 推理 / 工具调用展开状态（默认展开，用户可手动折叠） ----

const collapsedReasoning = ref(new Set<string>());
const collapsedTools = ref(new Set<string>());

function toggleReasoning(msgId: string) {
  const set = new Set(collapsedReasoning.value);
  if (set.has(msgId)) set.delete(msgId);
  else set.add(msgId);
  collapsedReasoning.value = set;
}

function toggleTools(msgId: string) {
  const set = new Set(collapsedTools.value);
  if (set.has(msgId)) set.delete(msgId);
  else set.add(msgId);
  collapsedTools.value = set;
}

/** 从工具返回值中提取 content 字段（兼容 JSON 和 Python repr 两种格式） */
function formatToolOutput(output: string): string {
  // 1) JSON: {"content": "...", ...}
  try {
    const parsed = JSON.parse(output);
    if (parsed && typeof parsed === "object" && "content" in parsed) {
      return String(parsed.content);
    }
  } catch { /* 不是 JSON，继续尝试 */ }

  // 2) Python repr: ToolMessage(content='...', name='...', ...)
  const cm = output.match(/content=(?:'([^']*)'|"([^"]*)")/);
  if (cm) return cm[1] ?? cm[2] ?? output;

  // 3) 原样返回
  return output;
}

function renderMarkdown(text: string): string {
  if (!text) return "";
  const html = marked.parse(text, { async: false }) as string;
  // 技能内容和用户消息都可能包含 HTML；渲染前必须清洗，防止 XSS。
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

function toolIcon(name: string): string {
  return name === "load_skill" ? "🧠" : "🔧";
}

function toolTitle(name: string): string {
  return name === "load_skill" ? "加载技能" : name;
}

function skillNameFromToolInput(input: unknown): string {
  if (input && typeof input === "object" && "name" in input) {
    return String((input as { name: unknown }).name);
  }
  return "";
}

// ---- 聊天输入 ----

function handleSubmit() {
  const text = input.value.trim();
  if (!text || isLoading.value) return;
  input.value = "";
  void submit(text);
}

// ---- 人工介入（Human-in-the-Loop） ----

interface FlattenedAction {
  action: ActionRequest;
  review: ReviewConfig;
}

/** 过滤出 tool_approval 类型的中断项 */
const toolApprovalItems = computed<ToolApprovalItem[]>(() =>
  interruptData.value.filter(
    (item): item is ToolApprovalItem => item.type === "tool_approval",
  ),
);

/** 过滤出 choice 类型的中断项 */
const choiceItems = computed<ChoiceItem[]>(() =>
  interruptData.value.filter(
    (item): item is ChoiceItem => item.type === "choice",
  ),
);

/** 将所有 tool_approval 项的 action_requests 展平为一维数组 */
const flattenedActions = computed<FlattenedAction[]>(() => {
  const result: FlattenedAction[] = [];
  for (const item of toolApprovalItems.value) {
    const actions = item.action_requests ?? [];
    const reviews = item.review_configs ?? [];
    for (let j = 0; j < actions.length; j++) {
      result.push({
        action: actions[j],
        review: reviews[j] ?? {
          action_name: actions[j].name,
          allowed_decisions: ["approve", "reject"],
        },
      });
    }
  }
  return result;
});

/** 每条 action 对应的决策状态 */
interface ActionDecision {
  type: "" | "approve" | "edit" | "reject" | "respond";
  editArgs: string;   // edit 时编辑后的 JSON 字符串
  editError: string;   // JSON 解析错误
  message: string;     // reject / respond 时的附加消息
}

const actionDecisions = ref<ActionDecision[]>([]);

/** choice 类型中断的选中项（按 choiceItems 顺序，存储选中的 option 值） */
const choiceSelections = ref<string[]>([]);

// 当中断数据到达时，自动初始化决策数组和选择数组
watch([flattenedActions, choiceItems], () => {
  if (!isInterrupted.value) return;

  const actionCount = flattenedActions.value.length;
  actionDecisions.value = Array.from({ length: actionCount }, () => ({
    type: "" as const,
    editArgs: "",
    editError: "",
    message: "",
  }));

  const choiceCount = choiceItems.value.length;
  choiceSelections.value = new Array(choiceCount).fill("");
});

/** 用户选择某个决策类型 */
function selectDecision(idx: number, type: string) {
  // 只接受合法的决策类型
  if (!["approve", "edit", "reject", "respond"].includes(type)) return;
  const d = actionDecisions.value[idx];
  if (!d) return;
  d.type = type as ActionDecision["type"];
  d.editArgs = "";
  d.editError = "";
  d.message = "";

  if (type === "edit") {
    // 预填原始参数
    const args = flattenedActions.value[idx]?.action?.args;
    d.editArgs = JSON.stringify(args, null, 2);
  }
}

/** 是否能提交所有决策（tool_approval 项全部选定 + choice 项全部选定） */
const canResume = computed(() => {
  if (!isInterrupted.value) return false;
  const hasActions = flattenedActions.value.length > 0;
  const hasChoices = choiceItems.value.length > 0;
  if (!hasActions && !hasChoices) return false;

  const actionsDone = !hasActions || actionDecisions.value.every((d) => {
    if (!d.type) return false;
    if (d.type === "edit") return d.editArgs.trim() !== "" && !d.editError;
    return true;
  });

  const choicesDone = !hasChoices || choiceSelections.value.every((s) => s !== "");

  return actionsDone && choicesDone;
});

/** 根据决策状态构造 Decision 对象 */
function buildDecision(d: ActionDecision, action: ActionRequest): Decision {
  const base = { type: d.type } as Decision;

  if (d.type === "edit") {
    let args: Record<string, unknown>;
    try {
      args = JSON.parse(d.editArgs);
    } catch {
      args = action.args;
    }
    base.edited_action = { name: action.name, args };
  }

  if (d.type === "reject" || d.type === "respond") {
    if (d.message.trim()) {
      base.message = d.message.trim();
    }
  }

  return base;
}

/** 校验编辑框中的 JSON */
function validateEditJson(idx: number) {
  const d = actionDecisions.value[idx];
  if (!d || d.type !== "edit") return;
  try {
    JSON.parse(d.editArgs);
    d.editError = "";
  } catch (e) {
    d.editError = (e as Error).message;
  }
}

/** 提交人工介入决策 */
function handleResume() {
  if (!canResume.value) return;

  const hasToolApproval = flattenedActions.value.length > 0;
  const hasChoices = choiceItems.value.length > 0;

  if (hasToolApproval && !hasChoices) {
    // 纯 tool_approval → {"decisions": [...]}
    const decisions: Decision[] = actionDecisions.value.map((d, i) =>
      buildDecision(d, flattenedActions.value[i].action),
    );
    void resume({ decisions });
  } else if (hasChoices && !hasToolApproval) {
    // 纯 choice → 直接传选中的选项值（单个字符串或数组）
    const selections = choiceSelections.value.filter((s) => s !== "");
    void resume(selections.length === 1 ? selections[0] : selections);
  } else {
    // 混合（极少数情况）→ 合并
    const decisions: Decision[] = actionDecisions.value.map((d, i) =>
      buildDecision(d, flattenedActions.value[i].action),
    );
    const selections = choiceSelections.value.filter((s) => s !== "");
    void resume({ decisions, selections });
  }
}

// ---- 辅助 ----

const decisionLabels: Record<string, string> = {
  approve: "✅ 批准",
  edit: "✏️ 修改",
  reject: "❌ 拒绝",
  respond: "💬 回复",
};

const decisionColors: Record<string, string> = {
  approve: "decide--approve",
  edit: "decide--edit",
  reject: "decide--reject",
  respond: "decide--respond",
};
</script>

<template>
  <div class="chat">
    <header class="chat__header">
      <h1>Agent 对话</h1>
      <span class="chat__thread">thread: {{ threadId.slice(0, 8) }}</span>
    </header>

    <div ref="chatBody" class="chat__body">
      <p v-if="!messages.length" class="chat__empty">
        试着问一句「北京天气怎么样？」，可以看到工具调用过程。<br />
        在 <router-link to="/skills">技能库</router-link> 创建技能后，Agent
        会根据技能描述自动加载使用。
      </p>

      <div v-for="msg in messages" :key="msg.id" class="msg" :class="msg.role">
        <div class="msg__role">{{ msg.role === "user" ? "我" : "Agent" }}</div>
        <!-- 推理/思考过程（默认折叠） -->
        <div v-if="msg.role === 'assistant' && msg.reasoning" class="reasoning">
          <button class="reasoning__toggle" @click="toggleReasoning(msg.id)">
            {{ collapsedReasoning.has(msg.id) ? "▶" : "▼" }} 思考过程
          </button>
          <div v-if="!collapsedReasoning.has(msg.id)" class="reasoning__content">
            {{ msg.reasoning }}
          </div>
        </div>
        <!-- 消息正文（Markdown 渲染） -->
        <div
          class="msg__content"
          v-html="renderMarkdown(msg.content) || (isLoading ? '…' : '')"
        ></div>
        <!-- 工具调用（默认折叠） -->
        <div v-if="msg.tools?.length" class="tools">
          <button class="tools__toggle" @click="toggleTools(msg.id)">
            {{ collapsedTools.has(msg.id) ? "▶" : "▼" }} 工具调用
          </button>
          <div v-if="!collapsedTools.has(msg.id)" class="tools__body">
            <div v-for="tc in msg.tools" :key="tc.id" class="tool">
              <div class="tool__header">
                <span class="tool__name">
                  {{ toolIcon(tc.name) }} {{ toolTitle(tc.name) }}
                  <code
                    v-if="tc.name === 'load_skill' && skillNameFromToolInput(tc.input)"
                    class="tool__skill"
                  >{{ skillNameFromToolInput(tc.input) }}</code>
                </span>
                <span class="tool__status">{{
                  tc.status === "running" ? "执行中…" : "已完成"
                }}</span>
              </div>
              <div v-if="tc.input" class="tool__kv">
                <span class="tool__label">入参</span>
                <pre class="tool__value">{{ tc.input }}</pre>
              </div>
              <div v-if="tc.output" class="tool__kv">
                <span class="tool__label">返回值</span>
                <pre class="tool__value">{{ formatToolOutput(tc.output) }}</pre>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ============ 人工介入决策卡片 ============ -->
      <div v-if="isInterrupted" class="interrupt">
        <div class="interrupt__header">
          <span class="interrupt__icon">⏸️</span>
          <span class="interrupt__title">Agent 需要你的决定</span>
        </div>
        <p v-if="flattenedActions.length > 0 || choiceItems.length > 0" class="interrupt__hint">
          <template v-if="flattenedActions.length > 0 && choiceItems.length > 0">
            以下操作需要审查，请为每项工具审批做出选择，并回答选项问题：
          </template>
          <template v-else-if="flattenedActions.length > 0">
            以下操作需要审查，请为每一项选择处理方式：
          </template>
          <template v-else>
            请选择：
          </template>
        </p>

        <div
          v-for="(fa, idx) in flattenedActions"
          :key="idx"
          class="interrupt__action"
        >
          <div class="act__header">
            <code class="act__name">{{ fa.action.name }}</code>
            <span v-if="fa.action.description" class="act__desc">
              {{ fa.action.description }}
            </span>
          </div>

          <!-- 当前参数（只读展示） -->
          <div class="act__args">
            <span class="act__label">参数</span>
            <pre class="act__pre">{{ JSON.stringify(fa.action.args, null, 2) }}</pre>
          </div>

          <!-- 决策按钮组 -->
          <div class="act__decisions">
            <button
              v-for="dtype in fa.review.allowed_decisions"
              :key="dtype"
              class="decide"
              :class="[
                decisionColors[dtype] ?? 'decide--default',
                { 'decide--active': actionDecisions[idx]?.type === dtype },
              ]"
              @click="selectDecision(idx, dtype)"
            >
              {{ decisionLabels[dtype] ?? dtype }}
            </button>
          </div>

          <!-- edit: 可编辑的 JSON 参数 -->
          <div
            v-if="actionDecisions[idx]?.type === 'edit'"
            class="act__edit"
          >
            <label class="act__label">编辑参数（JSON）</label>
            <textarea
              class="act__textarea"
              :value="actionDecisions[idx]?.editArgs"
              rows="6"
              @input="
                (e) => {
                  const t = e.target as HTMLTextAreaElement;
                  actionDecisions[idx]!.editArgs = t.value;
                }
              "
              @blur="validateEditJson(idx)"
            ></textarea>
            <p v-if="actionDecisions[idx]?.editError" class="act__jsonerr">
              JSON 解析错误：{{ actionDecisions[idx]?.editError }}
            </p>
          </div>

          <!-- reject / respond: 附加消息输入 -->
          <div
            v-if="actionDecisions[idx]?.type === 'reject' || actionDecisions[idx]?.type === 'respond'"
            class="act__msg"
          >
            <label class="act__label">
              {{ actionDecisions[idx]?.type === 'reject' ? '拒绝原因（可选）' : '回复内容' }}
            </label>
            <input
              class="act__input"
              type="text"
              :placeholder="
                actionDecisions[idx]?.type === 'reject'
                  ? '告知 Agent 为什么拒绝…'
                  : '输入你想回复的内容…'
              "
              :value="actionDecisions[idx]?.message"
              @input="
                (e) => {
                  const t = e.target as HTMLInputElement;
                  actionDecisions[idx]!.message = t.value;
                }
              "
            />
          </div>
        </div>

        <!-- ====== choice 类型中断：多选一 ====== -->
        <div
          v-for="(ci, ciIdx) in choiceItems"
          :key="'choice-' + ciIdx"
          class="interrupt__choice"
        >
          <p class="choice__question">{{ ci.question }}</p>
          <div class="choice__options">
            <label
              v-for="opt in ci.options"
              :key="opt"
              class="choice__opt"
              :class="{ 'choice__opt--selected': choiceSelections[ciIdx] === opt }"
            >
              <input
                type="radio"
                :name="'choice-' + ciIdx"
                :value="opt"
                :checked="choiceSelections[ciIdx] === opt"
                @change="choiceSelections[ciIdx] = opt"
              />
              <span>{{ opt }}</span>
            </label>
          </div>
        </div>

        <!-- 提交按钮 -->
        <button
          class="interrupt__submit"
          :disabled="!canResume || isLoading"
          @click="handleResume"
        >
          {{ isLoading ? "执行中…" : "提交决策，继续执行" }}
        </button>
      </div>

      <p v-if="error" class="error">出错了：{{ error }}</p>
    </div>

    <form class="chat__input" @submit.prevent="handleSubmit">
      <input
        v-model="input"
        type="text"
        placeholder="输入消息，例如：北京天气怎么样？"
        :disabled="isLoading || isInterrupted"
      />
      <button type="submit" :disabled="isLoading || isInterrupted || !input.trim()">
        发送
      </button>
      <button v-if="isLoading" type="button" class="stop" @click="stop">
        停止
      </button>
    </form>
  </div>
</template>

<style scoped>
/* ---- 布局 ---- */
.chat {
  max-width: 680px;
  margin: 0 auto;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  font-family: -apple-system, "Segoe UI", sans-serif;
  color: #1a1a1a;
}
.chat__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 16px;
  border-bottom: 1px solid #e5e5e5;
}
.chat__header h1 { font-size: 18px; margin: 0; }
.chat__thread { font-size: 12px; color: #999; }
.chat__body {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.chat__empty {
  color: #999; font-size: 13px; text-align: center; margin-top: 40px;
  line-height: 1.8;
}
.chat__empty a { color: #2563eb; }

/* ---- 消息 ---- */
.msg {
  max-width: 80%;
  padding: 10px 14px;
  border-radius: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
}
.msg.user { align-self: flex-end; background: #2563eb; color: white; }
.msg.assistant { align-self: flex-start; background: #f1f1f3; color: #1a1a1a; }
.msg__role { font-size: 11px; opacity: 0.6; margin-bottom: 2px; }
.msg__content :deep(p) { margin: 0 0 6px; }
.msg__content :deep(p:last-child) { margin-bottom: 0; }
.msg__content :deep(pre) {
  background: #e5e5e5; border-radius: 6px; padding: 8px 10px;
  overflow-x: auto; font-size: 12px; margin: 6px 0;
}
.msg__content :deep(code) {
  background: #e5e5e5; border-radius: 4px; padding: 1px 4px; font-size: 12px;
}
.msg__content :deep(pre code) { background: none; padding: 0; }
.msg__content :deep(ul), .msg__content :deep(ol) {
  padding-left: 18px; margin: 4px 0;
}
.msg__content :deep(blockquote) {
  border-left: 3px solid #ccc; margin: 6px 0; padding-left: 10px; color: #666;
}

/* ---- 推理 ---- */
.reasoning {
  margin-bottom: 8px; background: #f5f0ff;
  border: 1px solid #e0d6f5; border-radius: 8px; padding: 6px 10px; font-size: 13px;
}
.reasoning__toggle {
  background: none; border: none; cursor: pointer; font-size: 13px;
  color: #7c3aed; padding: 2px 0; width: 100%; text-align: left; font-weight: 600;
}
.reasoning__content {
  margin-top: 4px; padding-top: 4px; border-top: 1px solid #e0d6f5;
  white-space: pre-wrap; color: #4a4a4a; font-style: italic; line-height: 1.5;
}

/* ---- 工具调用 ---- */
.tools { display: flex; flex-direction: column; margin-top: 6px; }
.tools__toggle {
  background: none; border: none; cursor: pointer; font-size: 13px;
  color: #b8860b; padding: 4px 0; width: 100%; text-align: left; font-weight: 600;
}
.tools__body { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
.tool {
  font-size: 13px; background: #fff7e6;
  border: 1px solid #ffe0a3; border-radius: 8px; padding: 8px 10px;
}
.tool__header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
.tool__name { font-weight: 600; display: flex; align-items: center; gap: 6px; }
.tool__skill {
  font-size: 11px; font-weight: 600; color: #92400e;
  background: #fef3c7; border-radius: 4px; padding: 1px 6px;
}
.tool__status { font-size: 12px; color: #b8860b; }
.tool__kv { margin-top: 4px; }
.tool__label {
  font-size: 11px; font-weight: 600; color: #999; text-transform: uppercase;
}
.tool__value {
  margin: 2px 0 0; white-space: pre-wrap; font-size: 12px; color: #555;
  background: #fffdf7; border-radius: 4px; padding: 4px 6px;
  max-height: 120px; overflow-y: auto;
}

/* ======== 人工介入卡片 ======== */
.interrupt {
  align-self: stretch;
  background: #fffbeb;
  border: 2px solid #f59e0b;
  border-radius: 14px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  animation: interrupt-pulse 2.5s ease-in-out infinite;
}
@keyframes interrupt-pulse {
  0%, 100% { border-color: #f59e0b; }
  50%      { border-color: #fbbf24; }
}
.interrupt__header {
  display: flex; align-items: center; gap: 10px;
}
.interrupt__icon { font-size: 28px; }
.interrupt__title { font-size: 16px; font-weight: 700; color: #92400e; }
.interrupt__hint { font-size: 13px; color: #78350f; margin: 0; }

/* 单个待审查 action */
.interrupt__action {
  background: #fff;
  border: 1px solid #fde68a;
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.act__header { display: flex; flex-direction: column; gap: 4px; }
.act__name {
  font-size: 13px; font-weight: 700; color: #92400e;
  background: #fef3c7; padding: 2px 8px; border-radius: 4px;
  align-self: flex-start;
}
.act__desc { font-size: 13px; color: #666; line-height: 1.4; }

.act__args { display: flex; flex-direction: column; gap: 4px; }
.act__label { font-size: 11px; font-weight: 600; color: #999; text-transform: uppercase; }
.act__pre {
  margin: 0; font-size: 12px; color: #555;
  background: #f9fafb; border: 1px solid #e5e7eb;
  border-radius: 6px; padding: 8px 10px;
  max-height: 140px; overflow-y: auto;
  white-space: pre-wrap; word-break: break-all;
}

/* 决策按钮组 */
.act__decisions { display: flex; flex-wrap: wrap; gap: 8px; }

.decide {
  padding: 6px 14px;
  border: 1.5px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  transition: all 0.15s;
}
.decide:hover { transform: translateY(-1px); }
.decide--active { transform: translateY(-1px); }

.decide--approve.decide--active {
  border-color: #16a34a; background: #f0fdf4; color: #15803d;
}
.decide--edit.decide--active {
  border-color: #2563eb; background: #eff6ff; color: #1d4ed8;
}
.decide--reject.decide--active {
  border-color: #dc2626; background: #fef2f2; color: #b91c1c;
}
.decide--respond.decide--active {
  border-color: #7c3aed; background: #f5f3ff; color: #6d28d9;
}
.decide--default.decide--active {
  border-color: #6b7280; background: #f9fafb; color: #374151;
}

/* edit 文本区 */
.act__edit { display: flex; flex-direction: column; gap: 4px; }
.act__textarea {
  width: 100%;
  font-family: "SF Mono", "Fira Code", monospace;
  font-size: 12px;
  line-height: 1.5;
  padding: 10px;
  border: 1px solid #2563eb;
  border-radius: 8px;
  background: #f8faff;
  resize: vertical;
  box-sizing: border-box;
}
.act__textarea:focus { outline: 2px solid #2563eb; outline-offset: 1px; }
.act__jsonerr {
  margin: 0; font-size: 12px; color: #dc2626;
}

/* reject / respond 消息输入 */
.act__msg { display: flex; flex-direction: column; gap: 4px; }
.act__input {
  padding: 8px 10px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 13px;
  box-sizing: border-box;
}
.act__input:focus { outline: 2px solid #2563eb; outline-offset: 1px; }

/* 提交按钮 */
.interrupt__submit {
  align-self: center;
  padding: 12px 32px;
  border: none;
  border-radius: 10px;
  background: #f59e0b;
  color: white;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s;
}
.interrupt__submit:hover:not(:disabled) { background: #d97706; }
.interrupt__submit:disabled { background: #fcd34d; cursor: not-allowed; }

/* ---- choice 多选一 ---- */
.interrupt__choice {
  background: #fff;
  border: 1px solid #e0d6f5;
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.choice__question {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: #5b21b6;
  line-height: 1.5;
}
.choice__options {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.choice__opt {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1.5px solid #e5e7eb;
  border-radius: 8px;
  cursor: pointer;
  font-size: 14px;
  transition: all 0.15s;
  user-select: none;
}
.choice__opt:hover {
  border-color: #a78bfa;
  background: #faf5ff;
}
.choice__opt--selected {
  border-color: #7c3aed;
  background: #f5f3ff;
  color: #5b21b6;
  font-weight: 600;
}
.choice__opt input[type="radio"] {
  accent-color: #7c3aed;
  width: 16px;
  height: 16px;
  margin: 0;
  cursor: pointer;
}

/* ---- 错误 ---- */
.error { color: #d92d20; font-size: 13px; }

/* ---- 底部输入 ---- */
.chat__input {
  display: flex; gap: 8px; padding: 16px; border-top: 1px solid #e5e5e5;
}
.chat__input input {
  flex: 1; padding: 10px 12px; border: 1px solid #ddd;
  border-radius: 8px; font-size: 14px;
}
.chat__input input:focus { outline: 2px solid #2563eb; outline-offset: 1px; }
.chat__input button {
  padding: 10px 16px; border: none; border-radius: 8px;
  background: #2563eb; color: white; cursor: pointer; font-size: 14px;
}
.chat__input button:disabled { background: #a9c2f5; cursor: not-allowed; }
.chat__input .stop { background: #d92d20; }
</style>
