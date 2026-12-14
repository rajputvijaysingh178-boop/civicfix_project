from uuid import UUID

from sqlalchemy.orm import Session

from models.audit_log import AuditLog


def record_audit(
    db: Session,
    *,
    user_id: UUID | None,
    action: str,
    entity: str,
    entity_id: str | int | None,
    ip_address: str | None = None,
) -> AuditLog:
    audit_entry = AuditLog(
        user_id=user_id,
        action=action,
        entity=entity,
        entity_id=str(entity_id) if entity_id is not None else None,
        ip_address=ip_address,
    )
    db.add(audit_entry)
    db.flush()
    return audit_entry