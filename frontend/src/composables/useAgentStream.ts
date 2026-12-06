/**
 * useAgentStream
 * ----------------
 * 与自建 FastAPI 后端（backend/main.py）对接的 SSE 流式对话 composable。
 *
 * 为什么不用浏览器原生 EventSource？
 * EventSource 只支持 GET 请求、不能带 JSON body，而我们需要把用户消息
 * POST 给后端。因此这里用 fetch + ReadableStream 手动读取响应流，
 * 按 SSE 协议（"event: xxx\ndata: {...}\n\n"）自行切帧解析。
 */

import { reactive, ref } from "vue";
import { authFetch, getApiBase, readErrorMessage } from "./apiClient";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string; // 推理/思考内容（DeepSeek 的 chain-of-thought）
  tools?: ToolCallInfo[]; // 本轮工具调用记录（关联到所属的助手消息）
}

export interface ToolCallInfo {
  id: string;
  name: string;
  run_id?: string;  // 用于精确匹配 tool_start / tool_end
  input?: unknown;
  output?: string;
  status: "running" | "done";
}

// ---- 人工介入相关类型 ----

export interface ActionRequest {
  name: string;
  args: Record<string, unknown>;
  description: string;
}

export interface ReviewConfig {
  action_name: string;
  allowed_decisions: string[];
}

/** tool_approval 类型的中断项 */
export interface ToolApprovalItem {
  type: "tool_approval";
  action_requests: ActionRequest[];
  review_configs: ReviewConfig[];
}

/** choice 类型的中断项：供用户从多个选项中单选 */
export interface ChoiceItem {
  type: "choice";
  question: string;
  options: string[];
}

export type InterruptItem = ToolApprovalItem | ChoiceItem;

/** 单条工具决策 */
export interface Decision {
  type: "approve" | "edit" | "reject" | "respond";
  edited_action?: {
    name: string;
    args: Record<string, unknown>;
  };
  message?: string;
}

/** POST /agent/chat/resume 的请求体 */
export interface ResumePayload {
  /** tool_approval 类型中断的决策列表 */
  decisions?: Decision[];
  /** choice 类型中断的选中项（按中断项顺序） */
  selections?: string[];
}

// ---- SSE 解析 ----

interface SSEFrame {
  event: string;
  data: string;
}

function parseSSEChunk(buffer: string): { frames: SSEFrame[]; rest: string } {
  const frames: SSEFrame[] = [];
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";

  for (const part of parts) {
    if (!part.trim()) continue;
    let event = "message";
    let data = "";
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    frames.push({ event, data });
  }

  return { frames, rest };
}

// ----

export function useAgentStream(threadId: string) {
  const messages = reactive<ChatMessage[]>([]);
  const isLoading = ref(false);
  const isInterrupted = ref(false);
  const interruptData = ref<InterruptItem[]>([]);
  const error = ref<string | null>(null);

  let abortController: AbortController | null = null;
  let currentAssistantMsg: ChatMessage | null = null;

  function resetTransientState() {
    error.value = null;
    isInterrupted.value = false;
    interruptData.value = [];
  }

  function handleFrame(frame: SSEFrame, assistantMsg: ChatMessage) {
    if (!frame.data) return;

    let payload: any;
    try {
      payload = JSON.parse(frame.data);
    } catch {
      return;
    }

    switch (frame.event) {
      case "token":
        assistantMsg.content += payload.content ?? "";
        break;

      case "reasoning":
        assistantMsg.reasoning = (assistantMsg.reasoning ?? "") + (payload.content ?? "");
        break;

      case "tool_start":
        assistantMsg.tools = assistantMsg.tools ?? [];
        assistantMsg.tools.push({
          id: crypto.randomUUID(),
          name: payload.name,
          run_id: payload.run_id,
          input: payload.input,
          status: "running",
        });
        break;

      case "tool_end": {
        const tools = assistantMsg.tools ?? [];
        // 优先用 run_id 精确匹配，降级为 name 匹配
        const call = payload.run_id
          ? tools.find((t) => t.run_id === payload.run_id && t.status === "running")
          : [...tools].reverse().find((t) => t.name === payload.name && t.status === "running");
        if (call) {
          call.output = payload.output;
          call.status = "done";
        }
        break;
      }

      case "interrupt":
        // 兼容两种后端格式：{"items": [...]}（新版） / {"data": [...]}（旧版）
        interruptData.value = (payload.items ?? payload.data ?? []) as InterruptItem[];
        isInterrupted.value = true;
        break;

      case "error":
        error.value = payload.message ?? "未知错误";
        break;

      case "done":
        break;
    }
  }

  async function readStream(response: Response, assistantMsg: ChatMessage) {
    if (!response.ok) {
      throw new Error(await readErrorMessage(response));
    }
    if (!response.body) {
      throw new Error("服务端没有返回流式响应");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const { frames, rest } = parseSSEChunk(buffer);
      buffer = rest;

      for (const frame of frames) {
        handleFrame(frame, assistantMsg);
      }
    }

    // 某些代理会在最后一个事件后不补 "\n\n"，这里兜底处理剩余缓冲。
    buffer += decoder.decode();
    if (buffer.trim()) {
      const { frames } = parseSSEChunk(`${buffer}\n\n`);
      for (const frame of frames) {
        handleFrame(frame, assistantMsg);
      }
    }
  }

  async function submit(userText: string) {
    if (!userText.trim() || isLoading.value) return;

    resetTransientState();
    isLoading.value = true;

    messages.push({ id: crypto.randomUUID(), role: "user", content: userText });
    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
    };
    messages.push(assistantMsg);
    const reactiveMsg = messages[messages.length - 1];
    currentAssistantMsg = reactiveMsg;

    abortController = new AbortController();

    try {
      const resp = await authFetch(`${getApiBase()}/api/agent/agent/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({ thread_id: threadId, message: userText }),
        signal: abortController.signal,
      });

      await readStream(resp, reactiveMsg);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        error.value = (e as Error).message;
      }
    } finally {
      isLoading.value = false;
      abortController = null;
    }
  }

  async function resume(payload: any) {
    if (isLoading.value || !isInterrupted.value) return;

    resetTransientState();
    isLoading.value = true;

    const reactiveMsg = currentAssistantMsg;
    if (!reactiveMsg) return;

    abortController = new AbortController();

    try {
      const resp = await authFetch(`${getApiBase()}/api/agent/agent/chat/resume`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({ thread_id: threadId, resume_value: payload }),
        signal: abortController.signal,
      });

      await readStream(resp, reactiveMsg);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        error.value = (e as Error).message;
      }
    } finally {
      isLoading.value = false;
      abortController = null;
    }
  }

  function stop() {
    abortController?.abort();
  }

  return { messages, isLoading, isInterrupted, interruptData, error, submit, resume, stop };
}
