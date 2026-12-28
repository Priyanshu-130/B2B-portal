from typing import Any, Literal
from pydantic import BaseModel, Field


class SalesRecordInput(BaseModel):
    product_id: str = Field(min_length=1, max_length=64)
    product_name: str = Field(default="", max_length=255)
    transaction_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    quantity_sold: float = Field(gt=0)
    selling_price: float = Field(ge=0)
    region: str = Field(default="DEFAULT", max_length=120)
    dealer_id: str = Field(default="UNKNOWN", max_length=120)
    available_stock: float = Field(default=0.0, ge=0)


class TrainRequest(BaseModel):
    records: list[SalesRecordInput] = Field(default_factory=list)


class ModelMetrics(BaseModel):
    mae: float
    rmse: float
    wape: float
    naive_last_month_wape: float
    rolling_avg_3m_wape: float
    baseline_wape: float


class ForecastItem(BaseModel):
    product_id: str
    forecast_period_start: str
    expected_qty: float
    confidence_lower: float
    confidence_upper: float
    uncertainty_pct: float
    demand_trend: Literal["GROWING", "STABLE", "DECLINING"]
    available_stock: float
    suggested_reorder_qty: int
    low_stock_warning: bool


class TrainResponse(BaseModel):
    tenant_id: str
    status: Literal["TRAINED", "INSUFFICIENT_DATA"]
    warning: str | None = None
    model_version: str | None = None
    algorithm: str | None = None
    artifact_path: str | None = None
    training_months: int = 0
    promoted: bool = False
    promotion_reason: str | None = None
    metrics: ModelMetrics | None = None
    forecasts: list[ForecastItem] = Field(default_factory=list)


class ModelVersionSummary(BaseModel):
    model_version: str
    algorithm: str
    status: Literal["ACTIVE", "ARCHIVED"]
    trained_at: str
    training_months: int
    metrics: dict[str, Any]
