// Basalt (github.com/jesdga95/basalt): /v1/models for every configured model, /props?model=<id> per model for
// context, vision, chat template and capabilities (works for unloaded models without loading them).

import { NO_THINKING, thinkingFromTemplate, type ThinkingSpec } from "../core/levels.ts";
import { inputModalities, listData, positiveInt, type DiscoveredModel, type EngineAdapter } from "./types.ts";

interface BasaltProps {
	chat_template?: unknown;
	chat_template_caps?: {
		supports_reasoning_effort?: unknown;
		supports_preserve_reasoning?: unknown;
	};
	modalities?: { vision?: unknown };
	default_generation_settings?: { n_ctx?: unknown };
}

export const basaltAdapter: EngineAdapter = {
	id: "basalt",
	thinkingWire: "chat-template",
	budgetField: "reasoning_budget_tokens",
	async discover({ origin, fetchJson, timeoutMs, headers }) {
		const models = await fetchJson(`${origin}/v1/models`, { timeoutMs, headers });
		const ids = listData(models)
			.filter((m) => typeof m.id === "string" && typeof m.alias_of !== "string")
			.map((m) => m.id as string);
		const entries = await Promise.all(
			ids.map(async (id): Promise<[string, unknown]> => {
				const url = `${origin}/props?model=${encodeURIComponent(id)}`;
				const props = await fetchJson(url, { timeoutMs, headers }).catch(() => undefined);
				return [id, props];
			}),
		);
		return parseBasaltModels(models, Object.fromEntries(entries));
	},
};

export function thinkingFromBasaltProps(props: unknown): ThinkingSpec {
	const p = (props ?? {}) as BasaltProps;
	const template = typeof p.chat_template === "string" ? p.chat_template : undefined;
	const fromTemplate = thinkingFromTemplate(template);
	if (fromTemplate) return fromTemplate;

	const caps = p.chat_template_caps;
	const preserve = caps?.supports_preserve_reasoning === true;
	if (template) {
		if (/^qwen4\s+encoder\b/i.test(template)) {
			return { kind: "levels", levels: ["low", "high", "xhigh"], canTurnOff: true, preserveThinking: true, source: "basalt encoder" };
		}
		if (/^deepseek41\s+encoder\b/i.test(template)) {
			return { kind: "levels", levels: ["low", "high", "max"], canTurnOff: true, preserveThinking: true, source: "basalt encoder" };
		}
		if (/^ernie55\s+encoder\b/i.test(template)) {
			return { kind: "levels", levels: ["low", "medium", "high"], canTurnOff: true, preserveThinking: preserve, source: "basalt encoder" };
		}
	}
	if (caps?.supports_reasoning_effort === true) {
		return { kind: "levels", levels: ["low", "medium", "high"], canTurnOff: true, preserveThinking: preserve, source: "server capabilities" };
	}
	return NO_THINKING;
}

export function parseBasaltModels(models: unknown, propsById: Record<string, unknown> = {}): DiscoveredModel[] {
	return listData(models).flatMap((m): DiscoveredModel[] => {
		if (typeof m.id !== "string" || typeof m.alias_of === "string") return [];
		const p = (propsById[m.id] ?? {}) as BasaltProps;
		const meta = (m.meta ?? {}) as { n_ctx?: unknown };
		const input = inputModalities(m);
		if (p.modalities?.vision === true && !input.includes("image")) input.push("image");
		return [
			{
				id: m.id,
				contextWindow: positiveInt(meta.n_ctx) ?? positiveInt(p.default_generation_settings?.n_ctx),
				input,
				thinking: thinkingFromBasaltProps(p),
			},
		];
	});
}
