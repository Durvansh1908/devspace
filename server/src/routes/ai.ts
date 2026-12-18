import { Router, Response } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { authenticateToken, AuthRequest } from "../middleware/auth";

const router = Router();

function getText(response: { content: Array<{ type: string; text?: string }> }): string {
  return response.content.find((part) => part.type === "text")?.text ?? "";
}

router.post("/analyze", authenticateToken, async (req: AuthRequest, res: Response) => {
  const { code, domain, type, message, history } = req.body;
  if (!code && !message) return res.status(400).json({ error: "code or message required" });
  if (typeof code === "string" && code.length > 50_000)
    return res.status(413).json({ error: "Code context is too large (maximum 50,000 characters)" });

  const ollamaApiKey = process.env.OLLAMA_API_KEY;
  const openAiKey = process.env.OPENAI_API_KEY;
  const key = process.env.OPENROUTER_API_KEY || process.env.ANTHROPIC_API_KEY;
  const ollamaUrl = (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/+$/, "");
  const ollamaModel = process.env.OLLAMA_MODEL || "qwen2.5-coder:7b";
  const useOllamaCloud = Boolean(ollamaApiKey);
  const useOpenAI = !useOllamaCloud && Boolean(openAiKey) && !process.env.OLLAMA_MODEL;
  const useOllama = !useOllamaCloud && !useOpenAI && (Boolean(process.env.OLLAMA_MODEL) || !key);

  const useOpenRouter = !useOllamaCloud && !useOpenAI && !useOllama && (Boolean(process.env.OPENROUTER_API_KEY) || Boolean(key?.startsWith("sk-or-")));
  const model = useOllamaCloud
    ? process.env.OLLAMA_CLOUD_MODEL || "deepseek-v4.1-flash"
    : useOpenAI
      ? process.env.OPENAI_MODEL || "gpt-4o-mini"
      : useOllama
        ? ollamaModel
        : useOpenRouter
          ? process.env.OPENROUTER_MODEL || "anthropic/claude-sonnet-4.5"
          : process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";

  let system = `You are an expert ${typeof domain === "string" ? domain : "software"} developer assistant inside DevSpace IDE. Be concise, specific, and actionable.`;
  let userPrompt = "";
  let messages: Array<{ role: "user" | "assistant"; content: string }> = [];

  if (type === "chat") {
    const priorMessages = Array.isArray(history)
      ? history.slice(-6).filter((item: unknown): item is { role: string; text: string } =>
        !!item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string")
        .map((item: { role: string; text: string }) => ({
          role: item.role === "ai" ? "assistant" as const : "user" as const,
          content: item.text.slice(0, 4000),
        }))
      : [];
    messages = [
      ...priorMessages,
      { role: "user", content: `Current code context:\n\`\`\`\n${String(code ?? "").slice(0, 12000)}\n\`\`\`\n\nUser: ${String(message ?? "").slice(0, 4000)}` },
    ];
  } else if (type === "cross-domain") {
    const sources = code && typeof code === "object" && !Array.isArray(code)
      ? Object.entries(code as Record<string, unknown>)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([name, source]) => `## ${name}\n\`\`\`\n${source.slice(0, 12000)}\n\`\`\``)
        .join("\n\n")
      : `## ${String(domain ?? "Current domain")}\n\`\`\`\n${String(code ?? "").slice(0, 12000)}\n\`\`\``;
    userPrompt = `Review these DevSpace project domains:\n\n${sources}\n\nExplain integration mismatches, API-contract problems, and actionable improvements.`;
  } else {
    userPrompt = `Analyze this ${String(domain ?? "software")} code:\n\`\`\`\n${String(code).slice(0, 12000)}\n\`\`\`\n\nGive a quick status, specific issues with line references, and if needed complete fixed code in a code block.`;
  }

  try {
    let text: string;
    if (useOllamaCloud) {
      const response = await fetch("https://ollama.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ollamaApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            ...(type === "chat" ? messages : [{ role: "user" as const, content: userPrompt }]),
          ],
        }),
      });
      if (!response.ok) {
        console.error("Ollama Cloud request failed:", response.status, await response.text());
        return res.status(502).json({ error: "Ollama Cloud request failed. Check your OLLAMA_API_KEY." });
      }
      const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      text = result.choices?.[0]?.message?.content ?? "";
    } else if (useOpenAI) {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          messages: [
            { role: "system", content: system },
            ...(type === "chat" ? messages : [{ role: "user" as const, content: userPrompt }]),
          ],
        }),
      });
      if (!response.ok) {
        console.error("OpenAI request failed:", response.status, await response.text());
        return res.status(502).json({ error: "OpenAI request failed. Check your OPENAI_API_KEY and billing/credits." });
      }
      const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      text = result.choices?.[0]?.message?.content ?? "";
    } else if (useOllama) {
      const response = await fetch(`${ollamaUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [
            { role: "system", content: system },
            ...(type === "chat" ? messages : [{ role: "user" as const, content: userPrompt }]),
          ],
        }),
      });
      if (!response.ok) {
        return res.status(503).json({
          error: `Local Ollama model (${model}) is not reachable at ${ollamaUrl}. Start Ollama or set OPENROUTER_API_KEY / ANTHROPIC_API_KEY.`,
        });
      }
      const result = await response.json() as { message?: { content?: string } };
      text = result.message?.content ?? "";
    } else if (useOpenRouter) {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.APP_URL || "https://devspace.app",
          "X-Title": "DevSpace",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          messages: [
            { role: "system", content: system },
            ...(type === "chat" ? messages : [{ role: "user" as const, content: userPrompt }]),
          ],
        }),
      });
      if (!response.ok) {
        console.error("OpenRouter request failed:", response.status, await response.text());
        return res.status(502).json({ error: "AI provider request failed. Check the configured key, model, and provider credits." });
      }
      const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      text = result.choices?.[0]?.message?.content ?? "";
    } else {
      const anthropic = new Anthropic({ apiKey: key });
      const response = await anthropic.messages.create({
        model,
        max_tokens: 1500,
        system,
        messages: type === "chat" ? messages : [{ role: "user", content: userPrompt }],
      });
      text = getText(response);
    }

    const fixMatch = text.match(/```[\w-]*\n([\s\S]+?)```/);
    const fixedCode = fixMatch?.[1]?.trim();
    res.json({
      text: text.replace(/```[\w-]*\n[\s\S]+?```/g, "[Code snippet below ↓]"),
      fixedCode,
    });
  } catch (error) {
    console.error("AI request failed:", error);
    res.status(502).json({ error: "AI request failed. Check the server logs and provider configuration." });
  }
});

export default router;
