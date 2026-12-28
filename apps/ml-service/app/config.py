import os
from pathlib import Path


class Settings:
    def __init__(self) -> None:
        secret = os.getenv("ML_INTERNAL_API_SECRET", "").strip()
        if len(secret) < 16:
            raise RuntimeError(
                "ML_INTERNAL_API_SECRET environment variable must be set (min 16 characters)."
            )
        self.internal_api_secret: str = secret
        self.storage_dir: Path = Path(
            os.getenv("ML_STORAGE_DIR", str(Path(__file__).resolve().parent.parent / "storage"))
        )
        self.min_training_months: int = int(os.getenv("MIN_TRAINING_MONTHS", "4"))
        self.min_training_rows: int = int(os.getenv("MIN_TRAINING_ROWS", "12"))
        self.enable_scheduler: bool = os.getenv("ENABLE_MONTHLY_SCHEDULER", "false").lower() == "true"


def get_settings() -> Settings:
    return Settings()
