from typing import Any
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from .config import get_settings
from .pipeline.forecasting import train_and_forecast_for_tenant
from .schemas import SalesRecordInput
from .storage.registry import TenantModelRegistry


def run_monthly_retraining_all_tenants(registry: TenantModelRegistry) -> list[dict[str, Any]]:
    """
    Monthly automatic retraining job: iterates each distributor independently,
    loads ONLY that distributor's persisted historical dataset, trains a challenger,
    evaluates chronologically, and promotes only if it passes champion-challenger criteria.
    """
    settings = get_settings()
    results: list[dict[str, Any]] = []

    for tenant_id in registry.list_all_tenant_ids():
        df = registry.load_dataset(tenant_id)
        if df is None or df.empty:
            continue

        records = [SalesRecordInput(**row) for row in df.to_dict(orient="records")]
        res = train_and_forecast_for_tenant(
            tenant_id=tenant_id,
            records=records,
            registry=registry,
            min_training_months=settings.min_training_months,
            min_training_rows=settings.min_training_rows,
        )
        results.append(
            {
                "tenant_id": tenant_id,
                "status": res.status,
                "model_version": res.model_version,
                "promoted": res.promoted,
                "promotion_reason": res.promotion_reason,
            }
        )

    return results


def start_monthly_scheduler(registry: TenantModelRegistry) -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone="UTC")
    # Runs once a month on the 1st at 02:00 UTC (never after every transaction)
    scheduler.add_job(
        func=lambda: run_monthly_retraining_all_tenants(registry),
        trigger=CronTrigger(day=1, hour=2, minute=0),
        id="monthly_per_tenant_retraining",
        replace_existing=True,
    )
    scheduler.start()
    return scheduler
