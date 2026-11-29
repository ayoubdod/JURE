import re

from rest_framework import serializers

from notifications.models import Notification

_CONSULTATION_ID = re.compile(r"/consultations/(?:requests/)?(\d+)(?:/|$)")
_CONSULTATION_CASE_ID = re.compile(r"/consultations/case-(\d+)(?:/|$)")


class NotificationSerializer(serializers.ModelSerializer):
    type = serializers.CharField(source="notification_type", read_only=True)
    related_case = serializers.SerializerMethodField()
    related_task = serializers.SerializerMethodField()
    related_appointment = serializers.SerializerMethodField()
    related_user = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = (
            "id",
            "type",
            "title",
            "message",
            "priority",
            "is_read",
            "read_at",
            "action_url",
            "related_case",
            "related_task",
            "related_appointment",
            "related_user",
            "created_at",
            "expires_at",
            "email_sent",
            "push_sent",
        )
        read_only_fields = (
            "id",
            "type",
            "title",
            "message",
            "priority",
            "is_read",
            "read_at",
            "action_url",
            "related_case",
            "related_task",
            "related_appointment",
            "related_user",
            "created_at",
            "expires_at",
            "email_sent",
            "push_sent",
        )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not str(getattr(instance, "notification_type", "") or "").startswith("CONSULTATION_"):
            return data
        subject = self._consultation_subject(instance)
        if not subject:
            return data
        title = (data.get("title") or "").strip()
        if subject.casefold() not in title.casefold():
            data["title"] = subject[:200]
        return data

    def _consultation_subject(self, instance) -> str:
        url = getattr(instance, "action_url", "") or ""
        by_request, by_case = self._consultation_subjects()
        request_match = _CONSULTATION_ID.search(url)
        if request_match:
            return by_request.get(int(request_match.group(1)), "")
        case_match = _CONSULTATION_CASE_ID.search(url)
        if case_match:
            return by_case.get(int(case_match.group(1)), "")
        return ""

    def _consultation_subjects(self) -> tuple[dict[int, str], dict[int, str]]:
        cache_owner = self.parent if isinstance(self.parent, serializers.ListSerializer) else self
        cached = getattr(cache_owner, "_consultation_subjects", None)
        if cached is not None:
            return cached

        source = getattr(cache_owner, "instance", None)
        if source is None:
            items = []
        elif isinstance(source, Notification):
            items = [source]
        else:
            items = list(source)

        request_ids: list[int] = []
        case_ids: list[int] = []
        for obj in items:
            if not str(getattr(obj, "notification_type", "") or "").startswith("CONSULTATION_"):
                continue
            url = getattr(obj, "action_url", "") or ""
            request_match = _CONSULTATION_ID.search(url)
            if request_match and "/consultations/case-" not in url:
                request_ids.append(int(request_match.group(1)))
                continue
            case_match = _CONSULTATION_CASE_ID.search(url)
            if case_match:
                case_ids.append(int(case_match.group(1)))

        by_request: dict[int, str] = {}
        by_case: dict[int, str] = {}
        if request_ids or case_ids:
            from django.db.models import Q

            from consultations.models import ConsultationRequest

            query = Q()
            if request_ids:
                query |= Q(id__in=set(request_ids))
            if case_ids:
                query |= Q(consultation_case_id__in=set(case_ids))
            rows = ConsultationRequest.objects.filter(query).only("id", "subject", "consultation_case_id")
            for row in rows:
                subject = (row.subject or "").strip()
                by_request[row.id] = subject
                if row.consultation_case_id:
                    by_case[row.consultation_case_id] = subject
        cached_pair = (by_request, by_case)
        cache_owner._consultation_subjects = cached_pair
        return cached_pair

    def get_related_case(self, obj):
        c = obj.related_case
        if not c:
            return None
        return {
            "id": c.id,
            "reference": c.reference,
            "title": c.title,
            "case_type": getattr(c, "case_type", None),
        }

    def get_related_task(self, obj):
        t = obj.related_task
        if not t:
            return None
        return {"id": t.id, "title": t.title}

    def get_related_appointment(self, obj):
        a = obj.related_appointment
        if not a:
            return None
        return {"id": a.id, "title": a.title}

    def get_related_user(self, obj):
        u = obj.related_user
        if not u:
            return None
        return {
            "id": u.id,
            "firstName": u.first_name or "",
            "lastName": u.last_name or "",
        }

