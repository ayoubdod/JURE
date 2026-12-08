"""
URL configuration for core project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
import re
from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from rest_framework.permissions import IsAdminUser
from users.views import setup_password_by_token
from users.auth_views import SingleSessionLoginView, ThrottledPasswordResetView

from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from .views import root, health

urlpatterns = [
    path('', root, name='root'),
    path('i18n/', include('django.conf.urls.i18n')),
    path('admin/', admin.site.urls),
    # path('accounts/', include('allauth.urls')),
    # Optional trailing slash: reverse() and some clients omit it, and the
    # stock dj-rest-auth include uses login/?$ which would otherwise win.
    re_path(
        r"^api/v1/dj-rest-auth/login/?$",
        SingleSessionLoginView.as_view(),
        name="rest_login",
    ),
    re_path(
        r"^api/v1/dj-rest-auth/password/reset/?$",
        ThrottledPasswordResetView.as_view(),
        name="rest_password_reset",
    ),
    path('api/v1/dj-rest-auth/', include('dj_rest_auth.urls')),
    path('api/v1/dj-rest-auth/registration/', include('dj_rest_auth.registration.urls')),


    path('api/v1/dashboard/', include('dashboard.urls')),
    path('api/v1/commons/', include('commons.urls')),
    path('api/v1/cases/<int:case_id>/', include('finance.case_urls')),
    path('api/v1/cases/', include('cases.urls')),
    path('api/v1/court-tracking/', include('court_tracking.urls')),
    path('api/v1/consultations/', include('consultations.urls')),
    path('api/v1/portal/', include('consultations.portal_urls')),
    path('api/v1/finance/', include('finance.urls')),
    path('api/v1/notifications/', include('notifications.urls')),
    path('api/v1/clients/', include('clients.urls')),
    path('api/v1/cabinets/', include('cabinets.urls')),
    path('api/v1/jurisdictions/', include('jurisdictions.urls')),
    path('api/v1/announcements/', include('dashboard.announcement_urls')),
    path('api/v1/auth/setup-password/', setup_password_by_token, name='setup_password_by_token'),
    path('api/v1/library/', include('library.urls')),
    path('api/v1/tasks/', include('tasks.urls')),
    path('api/v1/calendar/', include('case_calendar.urls')),
    path('api/calendar/', include('case_calendar.urls')),
    path('api/v1/legal-deadlines/', include('legal_deadlines.urls')),
    path('api/v1/conflict-checks/', include('conflict_checks.urls')),
    path('api/v1/research-notes/', include('research_notes.urls')),
    path("api/v1/chat/", include("chat.urls")),
    path("api/v1/users/", include("users.urls")),
    path("api/users/", include("users.urls")),
    path("api/v1/search/", include("search.urls")),
    path("api/v1/juria/", include("juria.urls")),
    path("api/v1/subscriptions/", include("subscriptions.urls")),
    path("api/v1/privacy/", include("privacy.urls")),
    path("api/v1/cookie-consent/", include("cookie_consent.urls")),
    path("api/search/", include("search.urls")),
    path("api/v1/calls/", include("calls.urls")),
    path("api/calls/", include("calls.urls")),  # legacy alias
    path("health/", health, name="health"),

    # Schema / docs — staff only (not a public attack map)
    path(
        "api/schema/",
        SpectacularAPIView.as_view(permission_classes=[IsAdminUser]),
        name="schema",
    ),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[IsAdminUser]),
        name="swagger-ui",
    ),
    path(
        "api/redoc/",
        SpectacularRedocView.as_view(url_name="schema", permission_classes=[IsAdminUser]),
        name="redoc",
    ),
]

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
    try:
        import debug_toolbar
    except ImportError:
        debug_toolbar = None
    if debug_toolbar and "debug_toolbar" in settings.INSTALLED_APPS:
        urlpatterns += [
            path("__debug__/", include(debug_toolbar.urls)),
        ]
    # Local-only media for DEBUG; staging/production use authenticated download APIs.
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)