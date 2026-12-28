import math
import uuid
from datetime import datetime, timezone
from typing import Any
import numpy as np
import pandas as pd
from xgboost import XGBRegressor

from ..schemas import ForecastItem, ModelMetrics, SalesRecordInput, TrainResponse
from ..storage.registry import TenantModelRegistry

FEATURE_COLUMNS = [
    "product_code",
    "region_code",
    "dealer_count",
    "month",
    "season",
    "month_sin",
    "month_cos",
    "lag_1",
    "lag_2",
    "lag_3",
    "rolling_mean_3m",
    "rolling_std_3m",
    "rolling_mean_6m",
    "price_change_pct",
    "stock_availability_ratio",
]


def _compute_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> tuple[float, float, float]:
    y_pred_clipped = np.maximum(0.0, y_pred)
    abs_err = np.abs(y_true - y_pred_clipped)
    mae = float(np.mean(abs_err))
    rmse = float(np.sqrt(np.mean((y_true - y_pred_clipped) ** 2)))
    denom = float(np.sum(np.abs(y_true)))
    wape = float(np.sum(abs_err) / denom) if denom > 0 else 0.0
    return round(mae, 4), round(rmse, 4), round(wape, 4)


def _season_from_month(month: int) -> int:
    # Indian/general 4-quarter seasonal index
    return ((month - 1) // 3) + 1


def _prepare_monthly_panel(records: list[dict[str, Any]]) -> pd.DataFrame:
    raw = pd.DataFrame(records)
    raw["dt"] = pd.to_datetime(raw["transaction_date"], errors="coerce")
    raw = raw.dropna(subset=["dt"])
    raw["year_month"] = raw["dt"].dt.to_period("M")

    # Aggregate raw transactions to product x month
    monthly = (
        raw.groupby(["product_id", "year_month"], as_index=False)
        .agg(
            quantity_sold=("quantity_sold", "sum"),
            avg_price=("selling_price", "mean"),
            dealer_count=("dealer_id", "nunique"),
            region=("region", lambda s: s.mode().iloc[0] if not s.mode().empty else "DEFAULT"),
            available_stock=("available_stock", "max"),
        )
        .sort_values(["product_id", "year_month"])
    )

    # Complete calendar grid per product (fills zero-sale months without leaking future months)
    all_months = pd.period_range(
        monthly["year_month"].min(), monthly["year_month"].max(), freq="M"
    )
    products = monthly["product_id"].unique()
    full_idx = pd.MultiIndex.from_product(
        [products, all_months], names=["product_id", "year_month"]
    )
    panel = (
        monthly.set_index(["product_id", "year_month"])
        .reindex(full_idx)
        .reset_index()
        .sort_values(["product_id", "year_month"])
    )

    panel["quantity_sold"] = panel["quantity_sold"].fillna(0.0)
    panel["dealer_count"] = panel["dealer_count"].fillna(0.0)
    panel["avg_price"] = panel.groupby("product_id")["avg_price"].ffill().bfill().fillna(0.0)
    panel["region"] = panel.groupby("product_id")["region"].ffill().bfill().fillna("DEFAULT")
    panel["available_stock"] = (
        panel.groupby("product_id")["available_stock"].ffill().bfill().fillna(0.0)
    )
    return panel


def _engineer_features(
    panel: pd.DataFrame,
    product_mapping: dict[str, int],
    region_mapping: dict[str, int],
) -> pd.DataFrame:
    """
    Strictly causal feature engineering (all lags & rolling windows shifted by >= 1 month
    so target month demand NEVER leaks into features).
    """
    df = panel.copy().sort_values(["product_id", "year_month"])
    df["month"] = df["year_month"].dt.month.astype(int)
    df["season"] = df["month"].apply(_season_from_month).astype(int)
    df["month_sin"] = np.sin(2.0 * np.pi * df["month"] / 12.0)
    df["month_cos"] = np.cos(2.0 * np.pi * df["month"] / 12.0)

    df["product_code"] = df["product_id"].map(product_mapping).fillna(-1).astype(int)
    df["region_code"] = df["region"].map(region_mapping).fillna(-1).astype(int)

    grp = df.groupby("product_id")["quantity_sold"]
    df["lag_1"] = grp.shift(1).fillna(0.0)
    df["lag_2"] = grp.shift(2).fillna(0.0)
    df["lag_3"] = grp.shift(3).fillna(0.0)

    shifted = grp.shift(1)
    df["rolling_mean_3m"] = (
        shifted.groupby(df["product_id"])
        .transform(lambda s: s.rolling(3, min_periods=1).mean())
        .fillna(0.0)
    )
    df["rolling_std_3m"] = (
        shifted.groupby(df["product_id"])
        .transform(lambda s: s.rolling(3, min_periods=1).std())
        .fillna(0.0)
    )
    df["rolling_mean_6m"] = (
        shifted.groupby(df["product_id"])
        .transform(lambda s: s.rolling(6, min_periods=1).mean())
        .fillna(0.0)
    )

    price_grp = df.groupby("product_id")["avg_price"]
    prev_p = price_grp.shift(1)
    prev2_p = price_grp.shift(2)
    df["price_change_pct"] = (
        ((prev_p - prev2_p) / prev2_p.replace(0, np.nan)).replace([np.inf, -np.inf], 0.0).fillna(0.0)
    )

    df["stock_availability_ratio"] = df["available_stock"] / np.maximum(
        df["rolling_mean_3m"], 1.0
    )
    return df


def train_and_forecast_for_tenant(
    tenant_id: str,
    records: list[SalesRecordInput],
    registry: TenantModelRegistry,
    min_training_months: int = 4,
    min_training_rows: int = 12,
) -> TrainResponse:
    if not records:
        return TrainResponse(
            tenant_id=tenant_id,
            status="INSUFFICIENT_DATA",
            warning="No historical sales data available for this distributor. Upload Tally sales history first.",
            training_months=0,
        )

    raw_dicts = [r.model_dump() for r in records]
    # Persist updated tenant-only historical dataset for monthly automatic retraining
    registry.save_dataset(tenant_id, pd.DataFrame(raw_dicts))

    panel = _prepare_monthly_panel(raw_dicts)
    distinct_months = sorted(panel["year_month"].unique())
    num_months = len(distinct_months)
    total_rows = len(panel)

    # Data sufficiency check: never promise accurate forecasts without sufficient history
    if num_months < min_training_months or total_rows < min_training_rows:
        return TrainResponse(
            tenant_id=tenant_id,
            status="INSUFFICIENT_DATA",
            warning=(
                f"Insufficient historical data for reliable ML forecasting: found {num_months} month(s) "
                f"and {total_rows} product-month record(s). Minimum required: {min_training_months} distinct "
                f"months and {min_training_rows} records."
            ),
            training_months=num_months,
        )

    product_mapping = {p: idx for idx, p in enumerate(sorted(panel["product_id"].unique()))}
    region_mapping = {r: idx for idx, r in enumerate(sorted(panel["region"].unique()))}

    featured = _engineer_features(panel, product_mapping, region_mapping)

    # Strict chronological split: validate on the latest month, train only on earlier months (zero leakage)
    val_month = distinct_months[-1]
    first_month = distinct_months[0]

    # Exclude the very first month from training so lag_1 is always genuinely observed
    train_df = featured[(featured["year_month"] > first_month) & (featured["year_month"] < val_month)]
    val_df = featured[featured["year_month"] == val_month]

    if len(train_df) < 4 or len(val_df) == 0:
        return TrainResponse(
            tenant_id=tenant_id,
            status="INSUFFICIENT_DATA",
            warning="Not enough chronological observations after lag feature construction.",
            training_months=num_months,
        )

    X_train = train_df[FEATURE_COLUMNS]
    y_train = train_df["quantity_sold"].to_numpy(dtype=float)
    X_val = val_df[FEATURE_COLUMNS]
    y_val = val_df["quantity_sold"].to_numpy(dtype=float)

    model = XGBRegressor(
        n_estimators=100,
        max_depth=4,
        learning_rate=0.08,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_lambda=1.5,
        random_state=42,
        objective="reg:squarederror",
        n_jobs=1,
    )
    model.fit(X_train, y_train)

    val_preds = np.maximum(0.0, model.predict(X_val))
    mae, rmse, wape = _compute_metrics(y_val, val_preds)

    # Naive forecasting baselines on the exact same chronological holdout
    naive_last_preds = val_df["lag_1"].to_numpy(dtype=float)
    rolling_3m_preds = val_df["rolling_mean_3m"].to_numpy(dtype=float)
    _, _, naive_wape = _compute_metrics(y_val, naive_last_preds)
    _, _, rolling_wape = _compute_metrics(y_val, rolling_3m_preds)
    best_baseline_wape = min(naive_wape, rolling_wape)

    metrics = ModelMetrics(
        mae=mae,
        rmse=rmse,
        wape=wape,
        naive_last_month_wape=naive_wape,
        rolling_avg_3m_wape=rolling_wape,
        baseline_wape=best_baseline_wape,
    )

    # Champion-Challenger evaluation gate
    active_champion = registry.get_active_model_entry(tenant_id)
    if active_champion is None:
        promote = True
        promotion_reason = (
            f"Initial distributor model activated (WAPE={wape:.3f}, best naive baseline WAPE={best_baseline_wape:.3f})."
        )
    else:
        champ_wape = float(active_champion.get("metrics", {}).get("wape", 999.0))
        if wape <= champ_wape * 1.02:
            promote = True
            promotion_reason = (
                f"Challenger passed evaluation (WAPE={wape:.3f} <= champion WAPE={champ_wape:.3f}) and was promoted."
            )
        else:
            promote = False
            promotion_reason = (
                f"Challenger rejected (WAPE={wape:.3f} > champion WAPE={champ_wape:.3f}); active champion retained."
            )

    # Refit on all historical months (including val_month) ONLY for final next-month inference
    full_train_df = featured[featured["year_month"] > first_month]
    final_model = XGBRegressor(
        n_estimators=100,
        max_depth=4,
        learning_rate=0.08,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_lambda=1.5,
        random_state=42,
        objective="reg:squarederror",
        n_jobs=1,
    )
    final_model.fit(full_train_df[FEATURE_COLUMNS], full_train_df["quantity_sold"].to_numpy(dtype=float))

    # Build next-month feature rows per product
    next_month_period = val_month + 1
    next_month_start = next_month_period.to_timestamp().strftime("%Y-%m-%d")

    future_rows: list[dict[str, Any]] = []
    for prod_id, prod_hist in panel.groupby("product_id"):
        prod_hist = prod_hist.sort_values("year_month")
        latest = prod_hist.iloc[-1]
        future_rows.append(
            {
                "product_id": prod_id,
                "year_month": next_month_period,
                "quantity_sold": 0.0,
                "avg_price": float(latest["avg_price"]),
                "dealer_count": float(latest["dealer_count"]),
                "region": str(latest["region"]),
                "available_stock": float(latest["available_stock"]),
            }
        )

    extended = pd.concat([panel, pd.DataFrame(future_rows)], ignore_index=True)
    extended_feat = _engineer_features(extended, product_mapping, region_mapping)
    next_feat = extended_feat[extended_feat["year_month"] == next_month_period].copy()

    next_preds = np.maximum(0.0, final_model.predict(next_feat[FEATURE_COLUMNS]))

    # Uncertainty estimate derived from chronological holdout WAPE/RMSE
    uncertainty_factor = max(0.10, min(0.60, wape if wape > 0 else 0.15))

    forecasts: list[ForecastItem] = []
    for (_, row), pred_val in zip(next_feat.iterrows(), next_preds):
        expected = round(float(pred_val), 2)
        lower = round(max(0.0, expected * (1.0 - uncertainty_factor)), 2)
        upper = round(expected * (1.0 + uncertainty_factor), 2)
        rolling_ref = float(row["rolling_mean_3m"])
        if rolling_ref > 0 and expected > rolling_ref * 1.10:
            trend = "GROWING"
        elif rolling_ref > 0 and expected < rolling_ref * 0.90:
            trend = "DECLINING"
        else:
            trend = "STABLE"

        avail = float(row["available_stock"])
        suggested_reorder = max(0, int(math.ceil(upper - avail)))
        low_stock_warn = avail < expected

        forecasts.append(
            ForecastItem(
                product_id=str(row["product_id"]),
                forecast_period_start=next_month_start,
                expected_qty=expected,
                confidence_lower=lower,
                confidence_upper=upper,
                uncertainty_pct=round(uncertainty_factor * 100.0, 2),
                demand_trend=trend,
                available_stock=avail,
                suggested_reorder_qty=suggested_reorder,
                low_stock_warning=low_stock_warn,
            )
        )

    model_version = f"v{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6]}"
    trained_at = datetime.now(timezone.utc).isoformat()
    artifact_path = registry.save_model_artifact(
        tenant_id=tenant_id,
        model_version=model_version,
        bundle={
            "model": final_model,
            "product_mapping": product_mapping,
            "region_mapping": region_mapping,
            "feature_columns": FEATURE_COLUMNS,
        },
        metadata={
            "tenant_id": tenant_id,
            "model_version": model_version,
            "algorithm": "XGBOOST_DEMAND_V1",
            "trained_at": trained_at,
            "training_months": num_months,
            "metrics": metrics.model_dump(),
            "promotion_reason": promotion_reason,
        },
        promote=promote,
    )

    if promote:
        registry.save_forecasts(tenant_id, [f.model_dump() for f in forecasts])

    return TrainResponse(
        tenant_id=tenant_id,
        status="TRAINED",
        model_version=model_version,
        algorithm="XGBOOST_DEMAND_V1",
        artifact_path=artifact_path,
        training_months=num_months,
        promoted=promote,
        promotion_reason=promotion_reason,
        metrics=metrics,
        forecasts=forecasts,
    )
