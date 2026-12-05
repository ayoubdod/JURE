from rest_framework import serializers

from core.media_urls import user_image_url


class JuriaPublicUserSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    first_name = serializers.CharField()
    last_name = serializers.CharField()
    email = serializers.EmailField()
    image = serializers.SerializerMethodField()
    initials = serializers.SerializerMethodField()

    def get_image(self, obj) -> str | None:
        request = self.context.get("request") if self.context else None
        return user_image_url(request, obj)

    def get_initials(self, obj) -> str:
        first = (getattr(obj, "first_name", "") or "").strip()
        last = (getattr(obj, "last_name", "") or "").strip()
        if first and last:
            return f"{first[0]}{last[0]}".upper()
        if first:
            return first[:2].upper()
        email = getattr(obj, "email", "") or ""
        return email[:2].upper() if email else "?"
