import hmac
import re
from fastapi import Header, HTTPException, status
from .config import get_settings

UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE
)


def validate_tenant_id(tenant_id: str) -> str:
    if not UUID_RE.match(tenant_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid distributor tenant_id format (UUID required).",
        )
    return tenant_id.lower()


def verify_internal_service_token(
    x_internal_service_token: str | None = Header(default=None),
) -> None:
    settings = get_settings()
    if not x_internal_service_token or not hmac.compare_digest(
        x_internal_service_token, settings.internal_api_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized internal service request.",
        )
