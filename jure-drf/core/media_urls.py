"""Authenticated image URLs for production.

Staging and production do not serve /media/. Profile photos and cabinet logos
must be downloaded through the API. The file name is included as ``v`` so a
replacement gets a new URL and clients drop the previous picture.
"""

from __future__ import annotations

from urllib.parse import quote

from core.downloads import absolute_api_url


def file_version(file_field) -> str:
    name = getattr(file_field, "name", "") or ""
    return name.rsplit("/", 1)[-1]


def versioned_api_url(request, path: str, file_field) -> str | None:
    if not file_field:
        return None
    url = absolute_api_url(request, path)
    version = file_version(file_field)
    if not version:
        return url
    sep = "&" if "?" in url else "?"
    return f"{url}{sep}v={quote(version)}"


def user_image_url(request, user) -> str | None:
    image = getattr(user, "image", None)
    if not image or not getattr(user, "pk", None):
        return None
    return versioned_api_url(request, f"/api/v1/users/{user.pk}/image/download/", image)


def cabinet_logo_url(request, cabinet) -> str | None:
    logo = getattr(cabinet, "logo", None)
    if not logo or not getattr(cabinet, "pk", None):
        return None
    return versioned_api_url(request, f"/api/v1/cabinets/{cabinet.pk}/logo/download/", logo)
