from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException, status

from .config import get_settings
from .pipeline.forecasting import train_and_forecast_for_tenant
from .scheduler import run_monthly_retraining_all_tenants, start_monthly_scheduler
from .schemas import ModelVersionSummary, TrainRequest, TrainResponse
from .security import validate_tenant_id, verify_internal_service_token
from .storage.registry import TenantModelRegistry


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        settings = get_settings()
        registry = TenantModelRegistry(settings.storage_dir)
        scheduler = start_monthly_scheduler(registry) if settings.enable_scheduler else None
        try:
            yield
        finally:
            if scheduler:
                scheduler.shutdown(wait=False)

    app = FastAPI(
        title="B2B Distributor-Specific Demand Forecasting ML Service",
        version="1.0.0",
        lifespan=lifespan,
    )

    def get_registry() -> TenantModelRegistry:
        return TenantModelRegistry(get_settings().storage_dir)

    @app.get("/health")
    def health():
        return {"status": "ok", "service": "ml-forecasting"}

    @app.post(
        "/internal/v1/tenants/{tenant_id}/train",
        response_model=TrainResponse,
        dependencies=[Depends(verify_internal_service_token)],
    )
    def train_tenant_model(tenant_id: str, payload: TrainRequest):
        safe_tid = validate_tenant_id(tenant_id)
        settings = get_settings()
        registry = get_registry()
        return train_and_forecast_for_tenant(
            tenant_id=safe_tid,
            records=payload.records,
            registry=registry,
            min_training_months=settings.min_training_months,
            min_training_rows=settings.min_training_rows,
        )

    @app.get(
        "/internal/v1/tenants/{tenant_id}/forecasts",
        dependencies=[Depends(verify_internal_service_token)],
    )
    def get_tenant_forecasts(tenant_id: str):
        safe_tid = validate_tenant_id(tenant_id)
        registry = get_registry()
        active = registry.get_active_model_entry(safe_tid)
        forecasts = registry.load_forecasts(safe_tid)
        return {
            "tenant_id": safe_tid,
            "active_model": active,
            "forecasts": forecasts,
        }

    @app.get(
        "/internal/v1/tenants/{tenant_id}/models",
        response_model=list[ModelVersionSummary],
        dependencies=[Depends(verify_internal_service_token)],
    )
    def list_tenant_models(tenant_id: str):
        safe_tid = validate_tenant_id(tenant_id)
        registry = get_registry()
        reg = registry.load_registry(safe_tid)
        return [
            ModelVersionSummary(
                model_version=v["model_version"],
                algorithm=v["algorithm"],
                status=v["status"],
                trained_at=v["trained_at"],
                training_months=v["training_months"],
                metrics=v["metrics"],
            )
            for v in reg.get("versions", [])
        ]

    @app.post(
        "/internal/v1/tenants/{tenant_id}/models/{model_version}/rollback",
        dependencies=[Depends(verify_internal_service_token)],
    )
    def rollback_tenant_model(tenant_id: str, model_version: str):
        safe_tid = validate_tenant_id(tenant_id)
        registry = get_registry()
        restored = registry.rollback_model(safe_tid, model_version)
        if not restored:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Model version not found for this distributor.",
            )
        return {"tenant_id": safe_tid, "active_model": restored}

    @app.post(
        "/internal/v1/scheduler/run-monthly-retrain",
        dependencies=[Depends(verify_internal_service_token)],
    )
    def trigger_monthly_retrain():
        registry = get_registry()
        results = run_monthly_retraining_all_tenants(registry)
        return {"retrained_tenants": len(results), "results": results}

    return app


app = create_app()
