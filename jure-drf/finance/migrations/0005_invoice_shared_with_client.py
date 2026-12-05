from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('finance', '0004_invoice_currency'),
    ]

    operations = [
        migrations.AddField(
            model_name='invoice',
            name='shared_with_client',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='invoice',
            name='sent_to_client_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
