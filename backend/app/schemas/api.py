from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    is_active: bool
    is_verified: bool
    is_admin: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class WorkspaceUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class WorkspaceOut(BaseModel):
    id: str
    name: str
    slug: str
    owner_id: str
    created_at: datetime

    model_config = {"from_attributes": True}


class PreferencesUpdate(BaseModel):
    theme: Literal["dark", "light"] | None = None
    default_model_preference: Literal["auto", "local", "balanced", "premium"] | None = None
    default_workspace_id: str | None = None
    show_routing_metadata: bool | None = None
    stream_responses: bool | None = None
    privacy_opt_out_logs: bool | None = None
    custom_instructions: str | None = Field(default=None, max_length=4000)


class PreferencesOut(BaseModel):
    theme: str
    default_model_preference: str
    default_workspace_id: str | None
    show_routing_metadata: bool
    stream_responses: bool
    privacy_opt_out_logs: bool
    custom_instructions: str | None

    model_config = {"from_attributes": True}


class ConversationCreate(BaseModel):
    title: str = Field(default="New Chat", max_length=255)
    workspace_id: str | None = None
    model_preference: str = "auto"


class ConversationUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    is_archived: bool | None = None
    model_preference: str | None = None


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    parent_id: str | None
    role: str
    content: str
    attachments_json: list[dict[str, Any]]
    execution_metadata_json: dict[str, Any] | None
    is_partial: bool
    error_message: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ConversationOut(BaseModel):
    id: str
    workspace_id: str
    user_id: str
    title: str
    is_archived: bool
    model_preference: str
    share_token: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ConversationDetailOut(ConversationOut):
    messages: list[MessageOut] = Field(default_factory=list)


class ChatStreamRequest(BaseModel):
    conversation_id: str | None = None
    workspace_id: str | None = None
    message: str = Field(min_length=1, max_length=60000)
    model_preference: str = "auto"
    explicit_model_id: str | None = None
    attachment_ids: list[str] = Field(default_factory=list)
    regenerate_message_id: str | None = None
    edit_message_id: str | None = None


class MessageFeedbackRequest(BaseModel):
    rating: Literal["up", "down"]
    comment: str | None = Field(default=None, max_length=1000)


class ModelUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, max_length=200)
    tier: Literal["local", "balanced", "premium"] | None = None
    input_price_per_1m: float | None = Field(default=None, ge=0.0)
    output_price_per_1m: float | None = Field(default=None, ge=0.0)
    context_window: int | None = Field(default=None, ge=512)
    capabilities_json: list[str] | None = None
    is_enabled: bool | None = None
    quality_score_prior: float | None = Field(default=None, ge=0.0, le=1.0)


class ProviderCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=64, pattern="^[a-z0-9_-]+$")
    display_name: str = Field(min_length=2, max_length=120)
    provider_type: Literal["ollama", "openai", "anthropic", "gemini", "openrouter"]
    base_url: str = Field(min_length=5, max_length=500)
    api_key_env_var: str | None = None


class ProviderUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=120)
    base_url: str | None = Field(default=None, min_length=5, max_length=500)
    is_enabled: bool | None = None


class ProviderCredentialsRequest(BaseModel):
    api_key: str | None = Field(default=None, max_length=500)
    base_url: str | None = Field(default=None, min_length=5, max_length=500)


class ModelCreateRequest(BaseModel):
    provider_id: str
    model_identifier: str = Field(min_length=1, max_length=200)
    display_name: str = Field(min_length=1, max_length=200)
    tier: Literal["local", "balanced", "premium"]
    capabilities_json: list[str] = Field(default_factory=lambda: ["chat"])
    context_window: int = Field(default=32768, ge=512)
    input_price_per_1m: float = Field(default=0.0, ge=0.0)
    output_price_per_1m: float = Field(default=0.0, ge=0.0)


class RoutingPreviewRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=20000)
    workspace_id: str | None = None
    model_preference: str = "auto"


class RoutingRuleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    is_enabled: bool = True
    priority: int = Field(default=100, ge=1, le=1000)
    local_max_complexity: int = Field(default=34, ge=0, le=100)
    balanced_max_complexity: int = Field(default=69, ge=0, le=100)
    monthly_budget_usd: float | None = Field(default=None, ge=0.0)
    daily_budget_usd: float | None = Field(default=None, ge=0.0)
    max_escalations: int = Field(default=2, ge=0, le=5)
    min_quality_score: float = Field(default=0.65, ge=0.0, le=1.0)
    enable_task_splitting: bool = True
    force_tier: Literal["local", "balanced", "premium"] | None = None
    task_overrides_json: dict[str, str] = Field(default_factory=dict)
    model_overrides_json: dict[str, str] = Field(default_factory=dict)


class RoutingRuleUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    is_enabled: bool | None = None
    priority: int | None = Field(default=None, ge=1, le=1000)
    local_max_complexity: int | None = Field(default=None, ge=0, le=100)
    balanced_max_complexity: int | None = Field(default=None, ge=0, le=100)
    monthly_budget_usd: float | None = Field(default=None, ge=0.0)
    daily_budget_usd: float | None = Field(default=None, ge=0.0)
    max_escalations: int | None = Field(default=None, ge=0, le=5)
    min_quality_score: float | None = Field(default=None, ge=0.0, le=1.0)
    enable_task_splitting: bool | None = None
    force_tier: Literal["local", "balanced", "premium"] | None = None
    task_overrides_json: dict[str, str] | None = None
    model_overrides_json: dict[str, str] | None = None


class BenchmarkPromptItem(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    prompt: str = Field(min_length=1, max_length=4000)
    category: str = "general"
    expected_substrings: list[str] = Field(default_factory=list)


class BenchmarkCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    workspace_id: str | None = None
    baseline_model_id: str | None = None
    prompts: list[BenchmarkPromptItem] = Field(min_length=1, max_length=20)

