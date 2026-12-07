from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException

from app.admin.service import (
    get_admin_conversation,
    remove_patient_assignment,
)


def test_unassignment_blocked_by_unreviewed_high_alert():
    db = Mock()

    alert_query = Mock()
    alert_query.filter.return_value = alert_query
    alert_query.first.return_value = SimpleNamespace(id=1)

    db.query.return_value = alert_query

    with pytest.raises(HTTPException) as exc:
        remove_patient_assignment(db, patient_id=10)

    assert exc.value.status_code == 409
    assert "high-risk safety alerts" in exc.value.detail
    db.delete.assert_not_called()
    db.commit.assert_not_called()


def test_unassignment_allowed_when_no_unreviewed_high_alerts():
    db = Mock()
    assignment = SimpleNamespace(id=1)

    alert_query = Mock()
    alert_query.filter.return_value = alert_query
    alert_query.first.return_value = None

    assignment_query = Mock()
    assignment_query.filter.return_value = assignment_query
    assignment_query.all.return_value = [assignment]

    db.query.side_effect = [alert_query, assignment_query]

    result = remove_patient_assignment(db, patient_id=10)

    assert result is True
    db.delete.assert_called_once_with(assignment)
    db.commit.assert_called_once()

def _admin_conversation_db_mocks():
    conversation = SimpleNamespace(
        id=42,
        patient_id=10,
        started_at="2026-12-01T10:00:00Z",
        ended_at=None,
    )
    patient = SimpleNamespace(
        first_name="Test",
        last_name="Patient",
        email="patient@example.com",
    )
    messages = [
        SimpleNamespace(
            id=1,
            sender_type="patient",
            content="I need help.",
            created_at="2026-12-01T10:00:00Z",
        ),
        SimpleNamespace(
            id=2,
            sender_type="assistant",
            content="I'm here to listen.",
            created_at="2026-12-01T10:01:00Z",
        ),
    ]

    conversation_query = Mock()
    conversation_query.join.return_value = conversation_query
    conversation_query.filter.return_value = conversation_query
    conversation_query.first.return_value = (
        conversation,
        patient.first_name,
        patient.last_name,
        patient.email,
    )

    message_query = Mock()
    message_query.filter.return_value = message_query
    message_query.order_by.return_value = message_query
    message_query.all.return_value = messages

    db = Mock()
    db.query.side_effect = [conversation_query, message_query]

    return db, conversation, messages


def test_admin_transcript_access_is_audited_before_return():
    db, conversation, messages = _admin_conversation_db_mocks()
    events = []

    def record_add(audit_record):
        events.append("audit_added")
        assert audit_record.admin_user_id == 99
        assert audit_record.conversation_id == conversation.id
        assert audit_record.action == "view_transcript"

    query_results = list(db.query.side_effect)
    query_count = 0

    def record_query(*args):
        nonlocal query_count
        result = query_results[query_count]
        query_count += 1

        if query_count == 2:
            events.append("messages_queried")

        return result

    db.query.side_effect = record_query
    db.add.side_effect = record_add

    def record_commit():
        assert events == ["audit_added"]
        events.append("audit_committed")

    db.commit.side_effect = record_commit

    result = get_admin_conversation(
        db,
        conversation_id=conversation.id,
        admin_user_id=99,
    )

    assert events == ["audit_added", "audit_committed", "messages_queried"]
    assert result["id"] == conversation.id
    assert len(result["messages"]) == 2
    assert result["messages"][0]["content"] == messages[0].content
    assert result["messages"][1]["content"] == messages[1].content
    db.commit.assert_called_once()
    db.rollback.assert_not_called()


def test_admin_transcript_is_not_returned_when_audit_commit_fails():
    db, conversation, _ = _admin_conversation_db_mocks()
    audit_record = []

    db.add.side_effect = lambda record: audit_record.append(record)
    db.commit.side_effect = RuntimeError("Audit database unavailable")

    with pytest.raises(RuntimeError, match="Audit database unavailable"):
        get_admin_conversation(
            db,
            conversation_id=conversation.id,
            admin_user_id=99,
        )

    assert len(audit_record) == 1
    assert audit_record[0].action == "view_transcript"
    db.commit.assert_called_once()
    db.rollback.assert_called_once()
    assert db.query.call_count == 1  # Only the conversation lookup ran.


def test_admin_transcript_missing_conversation_does_not_create_audit():
    db = Mock()
    conversation_query = Mock()
    conversation_query.join.return_value = conversation_query
    conversation_query.filter.return_value = conversation_query
    conversation_query.first.return_value = None
    db.query.return_value = conversation_query

    result = get_admin_conversation(
        db,
        conversation_id=999999,
        admin_user_id=99,
    )

    assert result is None
    db.add.assert_not_called()
    db.commit.assert_not_called()
