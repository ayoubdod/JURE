from rest_framework.permissions import BasePermission

from cabinets.permissions import has_permission


class CourtTrackingAccess(BasePermission):
    """Read with cases.view. Every write, including sync and decisions, needs cases.edit."""

    def has_permission(self, request, view):
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return False
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return has_permission(user, "cases.view")
        return has_permission(user, "cases.edit")
