import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cases", "0016_caseattachmentpage_embedding"),
        ("consultations", "0002_alter_consultationattachment_file"),
    ]

    operations = [
        migrations.AddField(
            model_name="consultationrequest",
            name="consultation_case",
            field=models.OneToOneField(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="source_consultation_request",
                to="cases.case",
            ),
        ),
    ]
