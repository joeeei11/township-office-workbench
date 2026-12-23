import type { WeeklySummaryStats } from '../../shared/types.js';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface LlmPolishInput {
  config: LlmConfig;
  periodStart: string;
  periodEnd: string;
  ruleDraftText: string;
  stats: WeeklySummaryStats;
}

export interface LlmTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface LlmClient {
  polishSummary(input: LlmPolishInput): Promise<string>;
  testConnection(config: LlmConfig): Promise<LlmTestResult>;
}

export type LlmErrorCode = 'LLM_NOT_CONFIGURED' | 'LLM_TIMEOUT' | 'LLM_REQUEST_FAILED';

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status: 400 | 502 | 504;

  constructor(code: LlmErrorCode, message: string) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    this.status = code === 'LLM_NOT_CONFIGURED' ? 400 : code === 'LLM_TIMEOUT' ? 504 : 502;
  }
}

export class OpenAiCompatibleLlmClient implements LlmClient {
  private readonly timeoutMs: number;

  constructor(timeoutMs = 25000) {
    this.timeoutMs = timeoutMs;
  }

  private buildEndpoint(baseUrl: string): string {
    const cleaned = baseUrl.trim().replace(/\/+$/, '');
    if (cleaned.endsWith('/chat/completions')) return cleaned;
    return `${cleaned}/chat/completions`;
  }

  async polishSummary(input: LlmPolishInput): Promise<string> {
    const { config, periodStart, periodEnd, ruleDraftText, stats } = input;
    if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
      throw new LlmError('LLM_NOT_CONFIGURED', '未配置大模型接口地址、API Key 或模型名称');
    }

    const endpoint = this.buildEndpoint(config.baseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    const systemPrompt = [
      '你是乡镇党政办公室资深公文材料起草人员。',
      '请在不改变任何统计数字、日期、人名、事项名称和事实的前提下，对用户提供的周工作小结初稿进行润色。',
      '严格要求：',
      '1. 保留四段式结构（总体情况、重点督办推进、存在问题与滞后事项、下周工作打算）；',
      '2. 语言庄重简洁、符合基层政务口径，避免空话套话；',
      '3. 严禁修改、编造或删减任何数字和台账事项；',
      '4. 直接输出润色后的纯文本正文，不要附加解释或 Markdown 代码块。',
    ].join('\n');

    const userPrompt = [
      `统计周期：${periodStart} 至 ${periodEnd}`,
      `核定统计数字（禁止改动）：常规已完成 ${stats.routineDone} 项、临时已完成 ${stats.adhocDone} 项、督办已办结 ${stats.supervisionDone} 项、督办在办 ${stats.supervisionActive} 项、滞后/逾期 ${stats.delayedOrOverdueCount} 项、来源台账共 ${stats.totalSourceCount} 条。`,
      '',
      '待润色规则初稿：',
      ruleDraftText,
    ].join('\n');

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: config.model.trim(),
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new LlmError('LLM_REQUEST_FAILED', `大模型接口返回异常 (${res.status})`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new LlmError('LLM_REQUEST_FAILED', '大模型未返回有效文本');
      }
      return content;
    } catch (err) {
      if (err instanceof LlmError) throw err;
      if ((err as Error).name === 'AbortError') {
        throw new LlmError('LLM_TIMEOUT', 'AI 润色请求超时，已保留当前初稿');
      }
      throw new LlmError('LLM_REQUEST_FAILED', 'AI 服务连接失败，已保留当前初稿');
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(config: LlmConfig): Promise<LlmTestResult> {
    if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
      return {
        ok: false,
        latencyMs: 0,
        message: '请完整填写接口地址、模型名称与 API Key',
      };
    }

    const endpoint = this.buildEndpoint(config.baseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, 15000));
    const start = Date.now();

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: config.model.trim(),
          max_tokens: 4,
          messages: [{ role: 'user', content: 'ping' }],
        }),
        signal: controller.signal,
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          ok: false,
          latencyMs,
          message: `接口返回 HTTP ${res.status}，请核对地址、模型名或 API Key`,
        };
      }
      return {
        ok: true,
        latencyMs,
        message: `连通成功（耗时 ${latencyMs} ms）`,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      if ((err as Error).name === 'AbortError') {
        return { ok: false, latencyMs, message: '连接超时，请检查网络或接口地址' };
      }
      return { ok: false, latencyMs, message: '连接失败，无法访问目标接口' };
    } finally {
      clearTimeout(timer);
    }
  }
}
