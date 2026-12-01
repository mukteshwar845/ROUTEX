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

const renderWithProviders = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
};

describe("ROUTEX Frontend Components", () => {
  it("renders ChatGPT-style empty state and suggestion cards", () => {
    renderWithProviders(<ChatPage />);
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
});

