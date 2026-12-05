from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('clients', '0001_finance_module'),
    ]

    operations = [
        migrations.AlterField(
            model_name='client',
            name='client_type',
            field=models.CharField(
                choices=[
                    ('INDIVIDUAL', 'INDIVIDUAL'),
                    ('COMPANY', 'COMPANY'),
                    ('NGO', 'NGO'),
                    ('ADMINISTRATION', 'ADMINISTRATION'),
                ],
                default='INDIVIDUAL',
                max_length=20,
            ),
        ),
    ]
