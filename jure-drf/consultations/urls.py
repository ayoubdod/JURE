from django.urls import include, path
from rest_framework.routers import DefaultRouter

from consultations.views import ConsultationRequestViewSet, ConsultationWorkspaceView

router = DefaultRouter()
router.register("", ConsultationRequestViewSet, basename="consultation-request")

# Must stay before the router: DefaultRouter detail would treat "workspace" as a pk.
urlpatterns = [
    path(
        "workspace/",
        ConsultationWorkspaceView.as_view(),
        name="consultation-request-workspace",
    ),
    path("", include(router.urls)),
]
