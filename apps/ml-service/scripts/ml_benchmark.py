import json
import tempfile
import time
import tracemalloc
from pathlib import Path

from app.pipeline.forecasting import train_and_forecast_for_tenant
from app.schemas import SalesRecordInput
from app.storage.registry import TenantModelRegistry


def build_tenant_dataset(prefix: str, skus: int = 25, months: int = 12) -> list[SalesRecordInput]:
    rows: list[SalesRecordInput] = []
    for m in range(1, months + 1):
        dt = f"2026-{m:02d}-15"
        for s in range(1, skus + 1):
            rows.append(
                SalesRecordInput(
                    product_id=f"{prefix}-SKU-{s:03d}",
                    product_name=f"{prefix} Product {s}",
                    transaction_date=dt,
                    quantity_sold=float(15 + (m * 3) + (s % 10) * 5),
                    selling_price=float(800 + s * 40),
                    region="WEST" if s % 2 == 0 else "NORTH",
                    dealer_id=f"{prefix}-DLR-{1 + (s % 8)}",
                    available_stock=float(20 + (s % 5) * 15),
                )
            )
    return rows


def main():
    tracemalloc.start()
    with tempfile.TemporaryDirectory() as tmp:
        registry = TenantModelRegistry(Path(tmp))
        tenant_ids = [f"11111111-1111-4111-8111-00000000000{i}" for i in range(1, 6)]

        per_tenant_results = []
        t_all = time.perf_counter()

        for idx, tid in enumerate(tenant_ids, start=1):
            dataset = build_tenant_dataset(f"DIST{idx}", skus=25, months=12)
            t0 = time.perf_counter()
            res = train_and_forecast_for_tenant(tid, dataset, registry)
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
            per_tenant_results.append(
                {
                    "tenant_id": tid,
                    "rows_trained": len(dataset),
                    "elapsed_ms": elapsed_ms,
                    "status": res.status,
                    "wape": res.metrics.wape if res.metrics else None,
                    "baseline_wape": res.metrics.baseline_wape if res.metrics else None,
                    "forecasts_generated": len(res.forecasts),
                }
            )

        total_ms = round((time.perf_counter() - t_all) * 1000, 2)
        _, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        print(
            json.dumps(
                {
                    "distributors_trained": len(tenant_ids),
                    "total_wall_ms": total_ms,
                    "avg_ms_per_distributor": round(total_ms / len(tenant_ids), 2),
                    "peak_python_heap_mb": round(peak_bytes / 1024 / 1024, 2),
                    "results": per_tenant_results,
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
