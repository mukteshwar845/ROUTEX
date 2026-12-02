import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ChatComposer } from "@/components/ChatComposer";
import { CodeBlock } from "@/components/CodeBlock";
import { MessageBubble } from "@/components/MessageBubble";
import { LoginPage } from "@/pages/AuthPages";
import { ChatPage } from "@/pages/ChatPage";
import { ExploreModelsPage } from "@/pages/ExploreModelsPage";
import { SettingsPage } from "@/pages/SettingsPage";

const renderWithProviders = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
};

describe("ROUTEX Frontend Components", () => {
  it("renders ChatGPT-style empty state, Chat Workspace header, and suggestion cards", () => {
    renderWithProviders(<ChatPage />);
    expect(screen.getByText("Chat Workspace")).toBeInTheDocument();
    expect(screen.getByLabelText("Search conversations")).toBeInTheDocument();
    expect(screen.getByLabelText("Routing and model controls")).toBeInTheDocument();
    expect(screen.getByText("Where should we start?")).toBeInTheDocument();
    expect(screen.getByText("Write Code")).toBeInTheDocument();
    expect(screen.getByText("Debug & Fix")).toBeInTheDocument();
    expect(screen.getByText("Learn Something")).toBeInTheDocument();
    expect(screen.getByText("Analyse Documents")).toBeInTheDocument();
  });

  it("populates composer when clicking a suggestion card and supports model preference change", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ChatPage />);

    await user.click(screen.getByText("Write Code"));
    const input = screen.getByLabelText("Message ROUTEX") as HTMLTextAreaElement;
    expect(input.value).toContain("Python async function");

    const selector = screen.getByLabelText("Model preference") as HTMLSelectElement;
    await user.selectOptions(selector, "local");
    expect(selector.value).toBe("local");
  });

  it("renders ChatComposer send and stop controls properly", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const onStop = vi.fn();
    const { rerender } = render(
      <ChatComposer
        value="Hello ROUTEX"
        onChange={() => {}}
        onSend={onSend}
        onStop={onStop}
        isStreaming={false}
        attachments={[]}
        onUploadFiles={async () => {}}
        onRemoveAttachment={() => {}}
        isUploading={false}
        modelPreference="auto"
        onChangeModelPreference={() => {}}
      />
    );

    await user.click(screen.getByLabelText("Send message"));
    expect(onSend).toHaveBeenCalledTimes(1);

    rerender(
      <ChatComposer
        value=""
        onChange={() => {}}
        onSend={onSend}
        onStop={onStop}
        isStreaming={true}
        attachments={[]}
        onUploadFiles={async () => {}}
        onRemoveAttachment={() => {}}
        isUploading={false}
        modelPreference="auto"
        onChangeModelPreference={() => {}}
      />
    );
    await user.click(screen.getByLabelText("Stop generation"));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("renders CodeBlock with language badge and line numbers", () => {
    render(<CodeBlock language="python" code={"def add(a, b):\n    return a + b"} />);
    expect(screen.getByText("python")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("renders Login form with email and password inputs", () => {
    renderWithProviders(<LoginPage />);
    expect(screen.getByText("Sign in to ROUTEX")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("you@company.com")).toBeInTheDocument();
  });

  it("renders expandable Routing Details panel with tokens, validation, escalation, and alternatives", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <MessageBubble
        showRoutingMetadata={true}
        availableModels={[]}
        onRetryWithModel={onRetry}
        message={{
          id: "m1",
          conversation_id: "c1",
          parent_id: null,
          role: "assistant",
          content: "Here is the summary.",
          attachments_json: [],
          is_partial: false,
          error_message: null,
          created_at: new Date().toISOString(),
          execution_metadata_json: {
            original_prompt: "Summarise this paragraph.",
            model_name: "Llama 3.2 3B (Local)",
            tier: "local",
            task_category: "summarization",
            complexity_score: 22,
            complexity_level: "low",
            routing_reason: "Sufficient capability at lower cost",
            input_tokens: 15,
            output_tokens: 10,
            estimated_cost_usd: 0,
            cost_usd: 0,
            cost_basis: "measured",
            baseline_model: "GPT-4o",
            baseline_estimated_cost_usd: 0.000138,
            latency_ms: 145,
            validation_status: "passed",
            quality_score: 1,
            evaluation_method: "task_specific_structural_validator",
            validation_checks: [{ name: "non_empty_substantive", passed: true, detail: "ok" }],
            alternative_models: [
              {
                model_id: "alt-1",
                display_name: "GPT-4o mini",
                tier: "balanced",
                provider_name: "openai",
                estimated_cost_usd: 0.000012,
              },
            ],
          },
        }}
      />
    );

    await user.click(screen.getByText(/Llama 3\.2 3B/i));
    expect(screen.getByText("Original Request")).toBeInTheDocument();
    expect(screen.getByText("Sufficient capability at lower cost")).toBeInTheDocument();
    expect(screen.getByText(/passed/i)).toBeInTheDocument();
    await user.click(screen.getByText(/GPT-4o mini/i));
    expect(onRetry).toHaveBeenCalledWith("m1", "alt-1");
  });

  it("renders redesigned ExploreModelsPage with clean provider statuses, onboarding, and filterable registry", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/providers")) {
        return new Response(
          JSON.stringify([
            {
              id: "p-oai",
              name: "openai",
              display_name: "OpenAI",
              provider_type: "openai",
              base_url: "https://api.openai.com/v1",
              api_key_env_var: "OPENAI_API_KEY",
              api_key_configured: false,
              is_enabled: true,
              status: "not_configured",
              last_checked_at: null,
              last_error: "Missing API key environment variable for openai",
            },
            {
              id: "p-ol",
              name: "ollama",
              display_name: "Ollama (Local)",
              provider_type: "ollama",
              base_url: "http://localhost:11434",
              api_key_env_var: null,
              api_key_configured: true,
              is_enabled: true,
              status: "unavailable",
              last_checked_at: null,
              last_error: "Connection refused",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/models")) {
        return new Response(
          JSON.stringify([
            {
              id: "m-oai",
              provider_id: "p-oai",
              provider_name: "openai",
              provider_display_name: "OpenAI",
              provider_status: "not_configured",
              model_identifier: "gpt-4o-mini",
              display_name: "GPT-4o mini",
              tier: "balanced",
              capabilities: ["chat", "code", "json_mode", "vision"],
              context_window: 128000,
              input_price_per_1m: 0.15,
              output_price_per_1m: 0.6,
              pricing_source: "configurable_default",
              avg_latency_ms: null,
              quality_score_prior: 0.85,
              is_available: false,
              is_enabled: true,
            },
            {
              id: "m-ol",
              provider_id: "p-ol",
              provider_name: "ollama",
              provider_display_name: "Ollama (Local)",
              provider_status: "unavailable",
              model_identifier: "llama3.2:3b",
              display_name: "Llama 3.2 3B (Local)",
              tier: "local",
              capabilities: ["chat", "extraction"],
              context_window: 128000,
              input_price_per_1m: 0,
              output_price_per_1m: 0,
              pricing_source: "local_zero_cost",
              avg_latency_ms: null,
              quality_score_prior: 0.72,
              is_available: false,
              is_enabled: true,
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderWithProviders(<ExploreModelsPage />);

    expect(await screen.findByText("No active AI providers available")).toBeInTheDocument();
    expect(screen.getByText("Standby")).toBeInTheDocument();
    expect(screen.getByText("Ollama Local Runtime")).toBeInTheDocument();
    // Should NOT leak raw backend env var messages, API key setup prompts, or internal URLs
    expect(screen.queryByText(/Missing API key environment variable/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Connect your API credentials/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Configure Endpoint/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Setup Required/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/http:\/\/localhost:11434/i)).not.toBeInTheDocument();

    // Filter registry by search
    const search = screen.getByPlaceholderText("Search models or identifiers...");
    await user.type(search, "GPT-4o");
    expect(screen.getAllByText("GPT-4o mini").length).toBeGreaterThan(0);
    expect(screen.queryByText("Llama 3.2 3B (Local)")).not.toBeInTheDocument();

    fetchSpy.mockRestore();
  });

  it("opens clean sidebar account & workspace menu with Settings, Help, and Sign out", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ChatPage />);

    const accountBtn = screen.getByLabelText("Account and workspace menu");
    await user.click(accountBtn);
    expect(screen.getByText("Workspaces")).toBeInTheDocument();
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByText("Help & Shortcuts")).toBeInTheDocument();
    expect(screen.getByText("Sign out")).toBeInTheDocument();
  });

  it("renders redesigned SettingsPage with Profile, AI & Routing, Appearance, Workspaces, and Security tabs", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);

    expect(screen.getByRole("heading", { name: /Settings & Profile/i })).toBeInTheDocument();
    expect(screen.getByText("Personal Information")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "AI & Routing" }));
    expect(screen.getByText("Default Routing Mode")).toBeInTheDocument();
    expect(screen.getByText("Custom System Instructions")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Security & Privacy" }));
    expect(screen.getByText("Change Password")).toBeInTheDocument();
    expect(screen.getByText("Active Session")).toBeInTheDocument();
  });
});

