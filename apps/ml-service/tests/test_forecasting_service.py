import os
import tempfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

TENANT_A = "11111111-1111-4111-8111-111111111111"
TENANT_B = "22222222-2222-4222-8222-222222222222"
TEST_SECRET = "test-ml-internal-secret-at-least-32-chars"


def _build_monthly_records(sku_prefix: str, base_qty: float, months: int = 8):
    records = []
    for m in range(1, months + 1):
        year = 2026 if m <= 12 else 2027
        month_num = ((m - 1) % 12) + 1
        date_str = f"{year}-{month_num:02d}-15"
        for idx in range(1, 4):
            records.append(
                {
                    "product_id": f"{sku_prefix}-SKU-{idx}",
                    "product_name": f"{sku_prefix} Product {idx}",
                    "transaction_date": date_str,
                    "quantity_sold": base_qty + (m * 4 * idx),
                    "selling_price": 1000.0 + (idx * 250.0) + (m * 5.0),
                    "region": "WEST" if idx % 2 == 0 else "NORTH",
                    "dealer_id": f"{sku_prefix}-DLR-{idx}",
                    "available_stock": 10.0 if idx == 1 else 250.0,
                }
            )
    return records


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ML_INTERNAL_API_SECRET", TEST_SECRET)
    monkeypatch.setenv("ML_STORAGE_DIR", str(tmp_path))
    monkeypatch.setenv("MIN_TRAINING_MONTHS", "4")
    monkeypatch.setenv("MIN_TRAINING_ROWS", "12")
    monkeypatch.setenv("ENABLE_MONTHLY_SCHEDULER", "false")

    from app.main import create_app

    return TestClient(create_app())


def test_internal_service_auth_enforced(client: TestClient):
    resp = client.get(f"/internal/v1/tenants/{TENANT_A}/forecasts")
    assert resp.status_code == 401

    resp_bad = client.get(
        f"/internal/v1/tenants/{TENANT_A}/forecasts",
        headers={"X-Internal-Service-Token": "wrong-secret"},
    )
    assert resp_bad.status_code == 401


def test_insufficient_data_returns_honest_warning(client: TestClient):
    headers = {"X-Internal-Service-Token": TEST_SECRET}
    small_data = _build_monthly_records("NEW", base_qty=10.0, months=2)

    resp = client.post(
        f"/internal/v1/tenants/{TENANT_A}/train",
        headers=headers,
        json={"records": small_data},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "INSUFFICIENT_DATA"
    assert "Insufficient historical data" in body["warning"]
    assert body["forecasts"] == []


def test_independent_distributor_models_evaluation_forecasts_and_isolation(client: TestClient):
    headers = {"X-Internal-Service-Token": TEST_SECRET}

    # Train Distributor A independently
    res_a = client.post(
        f"/internal/v1/tenants/{TENANT_A}/train",
        headers=headers,
        json={"records": _build_monthly_records("ALPHA", base_qty=20.0, months=8)},
    )
    assert res_a.status_code == 200
    body_a = res_a.json()
    assert body_a["status"] == "TRAINED"
    assert body_a["promoted"] is True
    assert body_a["metrics"]["mae"] >= 0
    assert body_a["metrics"]["rmse"] >= 0
    assert body_a["metrics"]["wape"] >= 0
    assert body_a["metrics"]["baseline_wape"] >= 0
    assert len(body_a["forecasts"]) == 3

    # Verify low_stock_warning triggers for SKU-1 (available_stock=10 < expected_qty)
    sku1_fc = next(f for f in body_a["forecasts"] if f["product_id"] == "ALPHA-SKU-1")
    assert sku1_fc["low_stock_warning"] is True
    assert sku1_fc["suggested_reorder_qty"] > 0
    assert sku1_fc["demand_trend"] in ("GROWING", "STABLE", "DECLINING")

    # Train Distributor B independently
    res_b = client.post(
        f"/internal/v1/tenants/{TENANT_B}/train",
        headers=headers,
        json={"records": _build_monthly_records("BETA", base_qty=100.0, months=8)},
    )
    assert res_b.status_code == 200
    body_b = res_b.json()
    assert body_b["status"] == "TRAINED"
    assert body_b["model_version"] != body_a["model_version"]

    # Strict Tenant Isolation: A's forecasts contain ONLY ALPHA SKUs, B's ONLY BETA SKUs
    fc_a = client.get(f"/internal/v1/tenants/{TENANT_A}/forecasts", headers=headers).json()
    fc_b = client.get(f"/internal/v1/tenants/{TENANT_B}/forecasts", headers=headers).json()
    assert all(f["product_id"].startswith("ALPHA-") for f in fc_a["forecasts"])
    assert all(f["product_id"].startswith("BETA-") for f in fc_b["forecasts"])

    # Cross-tenant rollback attempt must fail with 404
    cross_rb = client.post(
        f"/internal/v1/tenants/{TENANT_A}/models/{body_b['model_version']}/rollback",
        headers=headers,
    )
    assert cross_rb.status_code == 404


def test_monthly_automatic_retraining_retains_versions_and_supports_rollback(client: TestClient):
    headers = {"X-Internal-Service-Token": TEST_SECRET}
    first = client.post(
        f"/internal/v1/tenants/{TENANT_A}/train",
        headers=headers,
        json={"records": _build_monthly_records("ALPHA", base_qty=30.0, months=8)},
    ).json()
    v1 = first["model_version"]

    # Trigger monthly scheduled retraining job
    retrain = client.post("/internal/v1/scheduler/run-monthly-retrain", headers=headers)
    assert retrain.status_code == 200
    assert retrain.json()["retrained_tenants"] == 1

    # Verify both versions are retained for rollback
    models = client.get(f"/internal/v1/tenants/{TENANT_A}/models", headers=headers).json()
    assert len(models) == 2

    # Rollback to v1
    rb = client.post(
        f"/internal/v1/tenants/{TENANT_A}/models/{v1}/rollback",
        headers=headers,
    )
    assert rb.status_code == 200
    assert rb.json()["active_model"]["model_version"] == v1
