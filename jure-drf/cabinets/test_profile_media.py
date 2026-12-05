"""Profile photos and firm logos are served from authenticated download URLs."""

from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from core.testing import api_client_for, create_cabinet_member, create_cabinet_owner

PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05"
    b"\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)


class ProfileMediaUrlTests(APITestCase):
    def setUp(self):
        self.owner, self.cabinet = create_cabinet_owner(email="media-owner@test.com")
        self.lawyer = create_cabinet_member(self.cabinet, email="media-lawyer@test.com")
        self.owner.image.save("face.png", SimpleUploadedFile("face.png", PNG, content_type="image/png"), save=True)
        self.cabinet.logo.save("logo.png", SimpleUploadedFile("logo.png", PNG, content_type="image/png"), save=True)

    def test_member_list_and_colleague_can_download_photo(self):
        client = api_client_for(self.lawyer)
        listed = client.get(reverse("cabinet-members-list"))
        self.assertEqual(listed.status_code, status.HTTP_200_OK)
        row = next(item for item in listed.data if item["id"] == self.owner.id)
        self.assertIn("/image/download/", row["image"])
        self.assertIn("v=", row["image"])
        self.assertNotIn("/media/", row["image"])

        download = client.get(reverse("user-media-download", kwargs={"pk": self.owner.pk, "field": "image"}))
        self.assertEqual(download.status_code, status.HTTP_200_OK)

    def test_cabinet_logo_download_url(self):
        client = api_client_for(self.lawyer)
        detail = client.get(reverse("my-cabinet"))
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertIn("/logo/download/", detail.data["logo"])
        self.assertNotIn("/media/", detail.data["logo"])

        download = client.get(reverse("cabinet-logo-download", kwargs={"pk": self.cabinet.pk}))
        self.assertEqual(download.status_code, status.HTTP_200_OK)
