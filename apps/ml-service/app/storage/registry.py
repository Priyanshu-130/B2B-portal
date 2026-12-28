import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import joblib
import pandas as pd


class TenantModelRegistry:
    """
    Strictly tenant-isolated filesystem registry for distributor datasets,
    versioned XGBoost model artifacts, active champion pointers, and forecasts.
    """

    def __init__(self, storage_root: Path) -> None:
        self.root = storage_root
        self.root.mkdir(parents=True, exist_ok=True)

    def _tenant_dir(self, tenant_id: str) -> Path:
        base = (self.root / "tenants" / tenant_id).resolve()
        expected_parent = (self.root / "tenants").resolve()
        if expected_parent not in base.parents:
            raise ValueError("Invalid tenant storage path.")
        base.mkdir(parents=True, exist_ok=True)
        return base

    def dataset_path(self, tenant_id: str) -> Path:
        return self._tenant_dir(tenant_id) / "historical_sales.csv"

    def registry_path(self, tenant_id: str) -> Path:
        return self._tenant_dir(tenant_id) / "registry.json"

    def forecasts_path(self, tenant_id: str) -> Path:
        return self._tenant_dir(tenant_id) / "latest_forecasts.json"

    def save_dataset(self, tenant_id: str, df: pd.DataFrame) -> Path:
        path = self.dataset_path(tenant_id)
        df.to_csv(path, index=False)
        return path

    def load_dataset(self, tenant_id: str) -> pd.DataFrame | None:
        path = self.dataset_path(tenant_id)
        if not path.exists():
            return None
        return pd.read_csv(path)

    def load_registry(self, tenant_id: str) -> dict[str, Any]:
        path = self.registry_path(tenant_id)
        if not path.exists():
            return {"tenant_id": tenant_id, "active_version": None, "versions": []}
        return json.loads(path.read_text(encoding="utf-8"))

    def save_registry(self, tenant_id: str, data: dict[str, Any]) -> None:
        path = self.registry_path(tenant_id)
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")

    def save_model_artifact(
        self,
        tenant_id: str,
        model_version: str,
        bundle: dict[str, Any],
        metadata: dict[str, Any],
        promote: bool,
    ) -> str:
        version_dir = self._tenant_dir(tenant_id) / "models" / model_version
        version_dir.mkdir(parents=True, exist_ok=True)
        artifact_file = version_dir / "model.joblib"
        joblib.dump(bundle, artifact_file)
        (version_dir / "metadata.json").write_text(
            json.dumps(metadata, indent=2), encoding="utf-8"
        )

        reg = self.load_registry(tenant_id)
        if promote:
            for v in reg["versions"]:
                v["status"] = "ARCHIVED"
            reg["active_version"] = model_version

        reg["versions"].append(
            {
                "model_version": model_version,
                "algorithm": metadata["algorithm"],
                "status": "ACTIVE" if promote else "ARCHIVED",
                "trained_at": metadata["trained_at"],
                "training_months": metadata["training_months"],
                "metrics": metadata["metrics"],
                "artifact_path": str(artifact_file),
            }
        )
        self.save_registry(tenant_id, reg)
        return str(artifact_file)

    def get_active_model_entry(self, tenant_id: str) -> dict[str, Any] | None:
        reg = self.load_registry(tenant_id)
        active_ver = reg.get("active_version")
        if not active_ver:
            return None
        for v in reg.get("versions", []):
            if v["model_version"] == active_ver:
                return v
        return None

    def rollback_model(self, tenant_id: str, target_version: str) -> dict[str, Any] | None:
        reg = self.load_registry(tenant_id)
        found = None
        for v in reg.get("versions", []):
            if v["model_version"] == target_version:
                found = v
                break
        if not found:
            return None

        for v in reg["versions"]:
            v["status"] = "ACTIVE" if v["model_version"] == target_version else "ARCHIVED"
        reg["active_version"] = target_version
        reg["rolled_back_at"] = datetime.now(timezone.utc).isoformat()
        self.save_registry(tenant_id, reg)
        return found

    def save_forecasts(self, tenant_id: str, forecasts: list[dict[str, Any]]) -> None:
        self.forecasts_path(tenant_id).write_text(
            json.dumps(forecasts, indent=2), encoding="utf-8"
        )

    def load_forecasts(self, tenant_id: str) -> list[dict[str, Any]]:
        path = self.forecasts_path(tenant_id)
        if not path.exists():
            return []
        return json.loads(path.read_text(encoding="utf-8"))

    def list_all_tenant_ids(self) -> list[str]:
        tenants_dir = self.root / "tenants"
        if not tenants_dir.exists():
            return []
        return [p.name for p in tenants_dir.iterdir() if p.is_dir()]
