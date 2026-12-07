from sqlalchemy import case, func, text
from sqlalchemy.orm import Session

from app.config import settings
from app.ai_settings import get_ai_runtime_settings
from app.chat.llm import (
    FALLBACK_MODEL,
    MODEL_RATES_USD_PER_MILLION,
    ensure_usage_table,
)
from app.db_tables import (
    AIModelUsage,
    AdminConversationAccessLog,
    Conversation,
    Message,
    RedFlagDefinition,
    RedFlagEvent,
    TherapistPatientAssignment,
    User,
)


def get_admin_summary(
    db: Session,
) -> dict:
    active_patients = (
        db.query(func.count(User.id))
        .filter(
            User.role == "patient",
            User.is_active.is_(True),
        )
        .scalar()
        or 0
    )

    active_therapists = (
        db.query(func.count(User.id))
        .filter(
            User.role == "therapist",
            User.is_active.is_(True),
        )
        .scalar()
        or 0
    )

    assignments = (
        db.query(func.count(TherapistPatientAssignment.id))
        .scalar()
        or 0
    )

    unreviewed_flags = (
        db.query(func.count(RedFlagEvent.id))
        .filter(
            RedFlagEvent.status == "unreviewed",
        )
        .scalar()
        or 0
    )

    return {
        "active_patients": active_patients,
        "active_therapists": active_therapists,
        "assignments": assignments,
        "unreviewed_flags": unreviewed_flags,
    }


def get_admin_users(
    db: Session,
) -> list[dict]:
    users = (
        db.query(User)
        .order_by(
            User.role.asc(),
            User.last_name.asc(),
            User.first_name.asc(),
        )
        .all()
    )

    return [
        {
            "id": user.id,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "email": user.email,
            "role": user.role,
            "is_active": user.is_active,
            "created_at": user.created_at,
        }
        for user in users
    ]


def get_admin_assignments(
    db: Session,
) -> list[dict]:
    patients = (
        db.query(User)
        .filter(
            User.role == "patient",
            User.is_active.is_(True),
        )
        .order_by(
            User.last_name.asc(),
            User.first_name.asc(),
        )
        .all()
    )

    results = []

    for patient in patients:
        assignment = (
            db.query(TherapistPatientAssignment)
            .filter(
                TherapistPatientAssignment.patient_id
                == patient.id,
            )
            .first()
        )

        therapist = None

        if assignment is not None:
            therapist = (
                db.query(User)
                .filter(
                    User.id == assignment.therapist_id,
                    User.role == "therapist",
                )
                .first()
            )

        results.append(
            {
                "patient_id": patient.id,
                "patient_first_name": patient.first_name,
                "patient_last_name": patient.last_name,
                "patient_email": patient.email,
                "assignment_id": (
                    assignment.id
                    if assignment is not None
                    else None
                ),
                "therapist_id": (
                    therapist.id
                    if therapist is not None
                    else None
                ),
                "therapist_first_name": (
                    therapist.first_name
                    if therapist is not None
                    else None
                ),
                "therapist_last_name": (
                    therapist.last_name
                    if therapist is not None
                    else None
                ),
                "therapist_email": (
                    therapist.email
                    if therapist is not None
                    else None
                ),
            }
        )

    return results


def get_available_therapists(
    db: Session,
) -> list[dict]:
    therapists = (
        db.query(User)
        .filter(
            User.role == "therapist",
            User.is_active.is_(True),
        )
        .order_by(
            User.last_name.asc(),
            User.first_name.asc(),
        )
        .all()
    )

    return [
        {
            "id": therapist.id,
            "first_name": therapist.first_name,
            "last_name": therapist.last_name,
            "email": therapist.email,
        }
        for therapist in therapists
    ]


def get_admin_safety_activity(
    db: Session,
) -> list[dict]:
    events = (
        db.query(RedFlagEvent)
        .order_by(
            RedFlagEvent.detected_at.desc(),
            RedFlagEvent.id.desc(),
        )
        .all()
    )

    results = []

    for event in events:
        definition = (
            db.query(RedFlagDefinition)
            .filter(RedFlagDefinition.id == event.red_flag_definition_id)
            .first()
        )
        patient = (
            db.query(User)
            .filter(
                User.id == event.patient_id,
                User.role == "patient",
            )
            .first()
        )

        assignment = (
            db.query(TherapistPatientAssignment)
            .filter(
                TherapistPatientAssignment.patient_id
                == event.patient_id,
            )
            .first()
        )

        therapist = None

        if assignment is not None:
            therapist = (
                db.query(User)
                .filter(
                    User.id == assignment.therapist_id,
                    User.role == "therapist",
                )
                .first()
            )

        results.append(
            {
                "id": event.id,
                "patient_id": event.patient_id,
                "patient_first_name": (
                    patient.first_name
                    if patient is not None
                    else None
                ),
                "patient_last_name": (
                    patient.last_name
                    if patient is not None
                    else None
                ),
                "severity": event.severity,
                "rule_name": definition.name if definition is not None else None,
                "status": event.status,
                "detected_at": event.detected_at,
                "therapist_id": (
                    therapist.id
                    if therapist is not None
                    else None
                ),
                "therapist_first_name": (
                    therapist.first_name
                    if therapist is not None
                    else None
                ),
                "therapist_last_name": (
                    therapist.last_name
                    if therapist is not None
                    else None
                ),
            }
        )

    return results


def get_admin_system_metadata(
    db: Session,
) -> dict:
    ai_settings = get_ai_runtime_settings(db)
    ensure_usage_table()
    fallback_rates = MODEL_RATES_USD_PER_MILLION[FALLBACK_MODEL]
    fallback_cost = (
        (
            AIModelUsage.input_tokens - AIModelUsage.cached_input_tokens
        ) * fallback_rates["input"]
        + AIModelUsage.cached_input_tokens * fallback_rates["cached_input"]
        + AIModelUsage.output_tokens * fallback_rates["output"]
    ) / 1_000_000
    usage_totals = db.query(
        func.coalesce(func.sum(AIModelUsage.input_tokens), 0),
        func.coalesce(func.sum(AIModelUsage.output_tokens), 0),
        func.coalesce(func.sum(case(
            (AIModelUsage.cost_usd.is_(None), fallback_cost),
            else_=AIModelUsage.cost_usd,
        )), 0),
        func.count(AIModelUsage.id),
    ).one()
    fallback_models = [
        model
        for (model,) in db.query(AIModelUsage.model).distinct().all()
        if model not in MODEL_RATES_USD_PER_MILLION
    ]
    chunk_count = (
        db.execute(
            text(
                """
                SELECT COUNT(*)
                FROM knowledge_chunks
                """
            )
        ).scalar()
        or 0
    )

    source_rows = db.execute(
        text(
            """
            SELECT DISTINCT source_document
            FROM knowledge_chunks
            WHERE source_document IS NOT NULL
            ORDER BY source_document
            """
        )
    ).fetchall()

    source_documents = [
        row[0]
        for row in source_rows
        if row[0]
    ]

    active_knowledge_items = (
        db.execute(
            text(
                """
                SELECT COUNT(*)
                FROM knowledge_items
                WHERE is_active = TRUE
                """
            )
        ).scalar()
        or 0
    )

    return {
        "knowledge_base": {
            "configured": chunk_count > 0,
            "source_document_count": len(source_documents),
            "chunk_count": chunk_count,
            "active_knowledge_items": active_knowledge_items,
            "source_documents": source_documents,
        },
        "system": {
            "authentication_enabled": True,
            "supported_roles": [
                "patient",
                "therapist",
                "admin",
            ],
            "assignment_enforcement_enabled": True,
            "safety_monitoring_enabled": True,
            "admin_transcript_access": "restricted",
            "jwt_algorithm": settings.jwt_algorithm,
            "access_token_expire_minutes": (
                settings.access_token_expire
            ),
            "ai_model": (
                ai_settings["model"]
            ),
            "ai_enabled": ai_settings["is_enabled"],
            "ai_usage": {
                "input_tokens": int(usage_totals[0] or 0),
                "output_tokens": int(usage_totals[1] or 0),
                "total_tokens": int(usage_totals[0] or 0)
                + int(usage_totals[1] or 0),
                "cost_usd": (
                    float(usage_totals[2])
                    if usage_totals[2] is not None
                    else 0.0
                ),
                "request_count": int(usage_totals[3] or 0),
                "cost_uses_fallback_rates": bool(fallback_models),
                "fallback_model": FALLBACK_MODEL if fallback_models else None,
            },
        },
    }


def assign_patient_to_therapist(
    db: Session,
    patient_id: int,
    therapist_id: int,
) -> dict | None:
    patient = (
        db.query(User)
        .filter(
            User.id == patient_id,
            User.role == "patient",
            User.is_active.is_(True),
        )
        .first()
    )

    if patient is None:
        return None

    therapist = (
        db.query(User)
        .filter(
            User.id == therapist_id,
            User.role == "therapist",
            User.is_active.is_(True),
        )
        .first()
    )

    if therapist is None:
        return None

    existing_assignments = (
        db.query(TherapistPatientAssignment)
        .filter(
            TherapistPatientAssignment.patient_id == patient_id,
        )
        .all()
    )

    for assignment in existing_assignments:
        db.delete(assignment)

    new_assignment = TherapistPatientAssignment(
        therapist_id=therapist_id,
        patient_id=patient_id,
    )

    db.add(new_assignment)
    db.commit()
    db.refresh(new_assignment)

    return {
        "assignment_id": new_assignment.id,
        "patient_id": patient.id,
        "patient_first_name": patient.first_name,
        "patient_last_name": patient.last_name,
        "therapist_id": therapist.id,
        "therapist_first_name": therapist.first_name,
        "therapist_last_name": therapist.last_name,
    }


def remove_patient_assignment(
    db: Session,
    patient_id: int,
) -> bool:
    outstanding_alert = (
        db.query(RedFlagEvent)
        .filter(
            RedFlagEvent.patient_id == patient_id,
            RedFlagEvent.severity == "high",
            RedFlagEvent.status == "unreviewed",
        )
        .first()
    )

    if outstanding_alert:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=409,
            detail=(
                "Cannot unassign patient: "
                "outstanding high-risk safety alerts "
                "must be reviewed first."
            ),
        )

    assignments = (
        db.query(TherapistPatientAssignment)
        .filter(
            TherapistPatientAssignment.patient_id == patient_id,
        )
        .all()
    )

    if not assignments:
        return False

    for assignment in assignments:
        db.delete(assignment)

    db.commit()

    return True


def get_admin_conversations(
    db: Session,
) -> list[dict]:
    """Return platform-wide conversation metadata without message content."""

    rows = (
        db.query(
            Conversation.id,
            Conversation.patient_id,
            Conversation.started_at,
            Conversation.ended_at,
            User.first_name,
            User.last_name,
            User.email,
            func.count(Message.id).label("message_count"),
            func.max(Message.created_at).label("last_message_at"),
        )
        .join(User, User.id == Conversation.patient_id)
        .outerjoin(Message, Message.conversation_id == Conversation.id)
        .filter(User.role == "patient")
        .group_by(
            Conversation.id,
            Conversation.patient_id,
            Conversation.started_at,
            Conversation.ended_at,
            User.first_name,
            User.last_name,
            User.email,
        )
        .order_by(
            Conversation.started_at.desc(),
            Conversation.id.desc(),
        )
        .all()
    )

    return [
        {
            "id": row.id,
            "patient_id": row.patient_id,
            "patient_first_name": row.first_name,
            "patient_last_name": row.last_name,
            "patient_email": row.email,
            "started_at": row.started_at,
            "ended_at": row.ended_at,
            "message_count": int(row.message_count or 0),
            "last_message_at": row.last_message_at,
        }
        for row in rows
    ]


def get_admin_conversation(
    db: Session,
    conversation_id: int,
    admin_user_id: int,
) -> dict | None:
    """Return a transcript only after its admin access audit is committed."""

    conversation_row = (
        db.query(
            Conversation,
            User.first_name,
            User.last_name,
            User.email,
        )
        .join(User, User.id == Conversation.patient_id)
        .filter(
            Conversation.id == conversation_id,
            User.role == "patient",
        )
        .first()
    )

    if conversation_row is None:
        return None

    conversation, patient_first_name, patient_last_name, patient_email = (
        conversation_row
    )

    audit_record = AdminConversationAccessLog(
        admin_user_id=admin_user_id,
        conversation_id=conversation_id,
        action="view_transcript",
    )
    db.add(audit_record)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    # Retrieve message content only after the audit record is committed.
    messages = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc(), Message.id.asc())
        .all()
    )

    return {
        "id": conversation.id,
        "patient_id": conversation.patient_id,
        "patient_first_name": patient_first_name,
        "patient_last_name": patient_last_name,
        "patient_email": patient_email,
        "started_at": conversation.started_at,
        "ended_at": conversation.ended_at,
        "messages": [
            {
                "id": message.id,
                "sender": (
                    "patient"
                    if message.sender_type == "patient"
                    else "assistant"
                ),
                "content": message.content,
                "created_at": message.created_at,
            }
            for message in messages
        ],
    }
